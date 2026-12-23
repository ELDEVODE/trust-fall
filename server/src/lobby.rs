use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rand::Rng;
use room::{ClientMsg, Hex, Refusal, Room, Snapshot};
use serde::Serialize;
use tokio::sync::mpsc;
use tokio::time::{Instant, MissedTickBehavior, interval};

const ROUNDS: u32 = 5;
const MAX_LOBBIES: usize = 1_000;
/// No letters that look alike when read out from a friend's screen.
const CODE_LETTERS: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ";
const TICK: Duration = Duration::from_millis(50);
/// Long enough to reload a page or walk through a tunnel.
const EMPTY_FOR: Duration = Duration::from_secs(60);
/// A stuck lobby cannot live forever.
const MAX_AGE: Duration = Duration::from_secs(2 * 60 * 60);
/// Messages that may wait for a slow player before the connection is dropped.
pub const OUTBOX: usize = 256;

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ServerMsg {
    Welcome {
        code: String,
        seat: usize,
        token: String,
    },
    State {
        seat: usize,
        state: Arc<Snapshot>,
    },
    Inputs {
        seat: usize,
        tick: u32,
        data: Hex,
    },
    Refused {
        reason: Refusal,
    },
    Closed {
        reason: &'static str,
    },
}

pub type Outbox = mpsc::Sender<ServerMsg>;

pub enum Event {
    Enter {
        name: String,
        /// From an earlier visit, to get the same seat back.
        token: String,
        /// Tells apart two connections with the same token.
        connection: u64,
        outbox: Outbox,
    },
    Message {
        token: String,
        message: ClientMsg,
    },
    Leave {
        token: String,
        connection: u64,
    },
}

/// Every open lobby, by code.
#[derive(Clone, Default)]
pub struct Lobbies(Arc<Mutex<HashMap<String, mpsc::Sender<Event>>>>);

impl Lobbies {
    pub fn find(&self, code: &str) -> Option<mpsc::Sender<Event>> {
        self.0.lock().unwrap().get(code).cloned()
    }

    /// Opens a lobby in its own task, or returns `None` when the server is full.
    pub fn open(&self) -> Option<mpsc::Sender<Event>> {
        let mut lobbies = self.0.lock().unwrap();
        if lobbies.len() >= MAX_LOBBIES {
            return None;
        }
        let code = loop {
            let code = random_code();
            if !lobbies.contains_key(&code) {
                break code;
            }
        };
        let (sender, events) = mpsc::channel(256);
        lobbies.insert(code.clone(), sender.clone());
        let directory = self.clone();
        tokio::spawn(async move {
            Lobby::new(code.clone()).run(events).await;
            directory.0.lock().unwrap().remove(&code);
        });
        Some(sender)
    }
}

/// One lobby's task: the only place that touches its room, so there is nothing to lock.
struct Lobby {
    code: String,
    room: Room,
    /// Connected players by token. Dropping an entry closes that player's socket.
    players: HashMap<String, (u64, Outbox)>,
    opened: Instant,
}

impl Lobby {
    fn new(code: String) -> Self {
        Self {
            room: Room::new(code.clone(), ROUNDS),
            code,
            players: HashMap::new(),
            opened: Instant::now(),
        }
    }

    async fn run(mut self, mut events: mpsc::Receiver<Event>) {
        let mut clock = interval(TICK);
        clock.set_missed_tick_behavior(MissedTickBehavior::Delay);
        let mut last_seen = Instant::now();
        loop {
            tokio::select! {
                event = events.recv() => match event {
                    Some(event) => self.apply(event),
                    None => return,
                },
                _ = clock.tick() => {
                    if self.room.tick(self.now()) {
                        self.broadcast_state();
                    }
                }
            }
            if !self.players.is_empty() {
                last_seen = Instant::now();
            }
            if last_seen.elapsed() > EMPTY_FOR || self.opened.elapsed() > MAX_AGE {
                return;
            }
        }
    }

    fn now(&self) -> u64 {
        self.opened.elapsed().as_millis() as u64
    }

    fn apply(&mut self, event: Event) {
        match event {
            Event::Enter {
                name,
                token,
                connection,
                outbox,
            } => self.enter(&name, token, connection, outbox),
            Event::Message { token, message } => self.message(&token, message),
            Event::Leave { token, connection } => {
                // A reload can connect the new page before the old one is noticed as gone.
                if self
                    .players
                    .get(&token)
                    .is_some_and(|(id, _)| *id == connection)
                {
                    self.drop_player(&token);
                    self.broadcast_state();
                }
            }
        }
    }

    fn enter(&mut self, name: &str, token: String, connection: u64, outbox: Outbox) {
        let returning = self.room.rejoin(&token).map(|seat| (seat, token));
        let seated = returning.map_or_else(
            || {
                let token = random_token();
                let seat = self.room.join(name, token.clone())?;
                Ok((seat, token))
            },
            Ok,
        );
        match seated {
            Ok((seat, token)) => {
                let welcome = ServerMsg::Welcome {
                    code: self.code.clone(),
                    seat,
                    token: token.clone(),
                };
                let _ = outbox.try_send(welcome);
                self.players.insert(token, (connection, outbox));
                self.broadcast_state();
            }
            Err(refusal) => {
                let reason = match refusal {
                    Refusal::Full => "full",
                    _ => "alreadyStarted",
                };
                let _ = outbox.try_send(ServerMsg::Closed { reason });
            }
        }
    }

    fn message(&mut self, token: &str, message: ClientMsg) {
        let Some(seat) = self.room.seat_of(token) else {
            return;
        };
        match self.room.handle(seat, message, self.now()) {
            Ok(None) => self.broadcast_state(),
            Ok(Some(relay)) => self.send_to_all(|other| {
                (other != seat).then(|| ServerMsg::Inputs {
                    seat: relay.seat,
                    tick: relay.tick,
                    data: relay.data.clone(),
                })
            }),
            Err(reason) => {
                if let Some((_, outbox)) = self.players.get(token) {
                    let _ = outbox.try_send(ServerMsg::Refused { reason });
                }
            }
        }
    }

    fn drop_player(&mut self, token: &str) {
        self.players.remove(token);
        if let Some(seat) = self.room.seat_of(token) {
            self.room.leave(seat, self.now());
        }
    }

    fn broadcast_state(&mut self) {
        let state = Arc::new(self.room.snapshot(self.now()));
        self.send_to_all(|seat| {
            Some(ServerMsg::State {
                seat,
                state: state.clone(),
            })
        });
    }

    /// Sends each player their own message. Whoever cannot keep up is disconnected and can come
    /// back with a fresh snapshot.
    fn send_to_all(&mut self, message: impl Fn(usize) -> Option<ServerMsg>) {
        let mut lost = Vec::new();
        for (token, (_, outbox)) in &self.players {
            let Some(message) = self.room.seat_of(token).and_then(&message) else {
                continue;
            };
            if outbox.try_send(message).is_err() {
                lost.push(token.clone());
            }
        }
        for token in lost {
            self.drop_player(&token);
        }
    }
}

fn random_code() -> String {
    let mut rng = rand::rng();
    (0..4)
        .map(|_| CODE_LETTERS[rng.random_range(0..CODE_LETTERS.len())] as char)
        .collect()
}

fn random_token() -> String {
    format!("{:032x}", rand::rng().random::<u128>())
}
