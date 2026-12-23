//! The clock and message rules of a match.
//!
//! A [`Room`] is a plain state machine: messages and the current time go in, snapshots come out.
//! The server drives one per lobby over WebSockets, and the browser drives the same code for a
//! solo match, so both play identically. A room relays play and keeps time; it never decides
//! scores, which come from replaying the logs.

mod protocol;
mod seal;

pub use protocol::{ClientMsg, Hex, Phase, PlayedRound, Relay, SeatView, Snapshot};
pub use seal::seal_hash;

use serde::Serialize;
use sim::{MAX_PLAYERS, ROUND_TICKS, pack};

pub const FLASH_MS: u64 = 5_200;
pub const BUILD_MS: u64 = 30_000;
/// Drawings sealed at the last second still have to arrive.
const BUILD_GRACE_MS: u64 = 1_500;
/// How long to wait for reveals before a seat forfeits.
const REVEAL_MS: u64 = 8_000;
pub const SHUFFLE_MS: u64 = 3_000;
pub const COUNTDOWN_MS: u64 = 3_000;
const RUN_MS: u64 = COUNTDOWN_MS + ROUND_TICKS as u64 * 1_000 / 60 + 1_500;
/// A moment to see the last runner arrive.
const FINISH_MS: u64 = 1_200;
pub const RESULTS_MS: u64 = 25_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Refusal {
    Full,
    AlreadyStarted,
    NotHost,
    NotYourSeat,
    WrongPhase,
    SealMismatch,
    BadMessage,
}

#[derive(Clone, Debug, Default)]
struct Seat {
    name: String,
    /// Secret that lets a dropped player take this seat back. Empty for bots.
    token: String,
    bot: bool,
    connected: bool,
    chain_seat: Option<u32>,
    ready: bool,
    seal: Option<Hex>,
    drawing: Option<Hex>,
    /// Raw inputs relayed so far, one byte per tick.
    inputs: Vec<u8>,
    /// Packed log handed in at the end of the run.
    log: Option<Hex>,
}

#[derive(Clone, Debug)]
pub struct Room {
    code: String,
    seats: Vec<Seat>,
    phase: Phase,
    ends_at: Option<u64>,
    round: u32,
    rounds: u32,
    match_id: Option<u32>,
    /// Set when the chain could not keep up and the match carried on without it.
    offline: bool,
    seed: Option<Hex>,
    next_seed: Option<Hex>,
    history: Vec<PlayedRound>,
}

impl Room {
    pub fn new(code: String, rounds: u32) -> Self {
        Self {
            code,
            seats: Vec::new(),
            phase: Phase::Lobby,
            ends_at: None,
            round: 0,
            rounds,
            match_id: None,
            offline: false,
            seed: None,
            next_seed: None,
            history: Vec::new(),
        }
    }

    /// Seats a new player. Bots give way when the table is full.
    pub fn join(&mut self, name: &str, token: String) -> Result<usize, Refusal> {
        if self.phase != Phase::Lobby {
            return Err(Refusal::AlreadyStarted);
        }
        if self.seats.len() == MAX_PLAYERS {
            let bot = self
                .seats
                .iter()
                .rposition(|s| s.bot)
                .ok_or(Refusal::Full)?;
            self.seats.remove(bot);
        }
        // Humans sit before bots, as they do in the contract.
        let seat = self.humans();
        let name = clean_name(name, seat);
        let player = Seat {
            name,
            token,
            connected: true,
            ..Default::default()
        };
        self.seats.insert(seat, player);
        Ok(seat)
    }

    /// Gives a returning player their seat back.
    pub fn rejoin(&mut self, token: &str) -> Option<usize> {
        let seat = self.seats.iter().position(|s| !s.bot && s.token == token)?;
        self.seats[seat].connected = true;
        Some(seat)
    }

    pub fn seat_of(&self, token: &str) -> Option<usize> {
        self.seats.iter().position(|s| !s.bot && s.token == token)
    }

    /// Marks a player as gone. In the lobby their seat is freed at once.
    pub fn leave(&mut self, seat: usize, now: u64) {
        if self.phase == Phase::Lobby {
            let gone = self.seats.remove(seat);
            if gone.chain_seat.is_some() {
                // The contract cannot free a seat, so everyone signs up for a fresh match.
                self.match_id = None;
                self.seats.iter_mut().for_each(|s| s.chain_seat = None);
            }
        } else {
            self.seats[seat].connected = false;
            self.advance(now);
        }
    }

    pub fn is_empty(&self) -> bool {
        self.seats.iter().all(|s| s.bot || !s.connected)
    }

    /// The first connected human runs the bots and the shared chain steps.
    pub fn host(&self) -> usize {
        self.seats
            .iter()
            .position(|s| !s.bot && s.connected)
            .unwrap_or(0)
    }

    fn humans(&self) -> usize {
        self.seats.iter().filter(|s| !s.bot).count()
    }

    /// Applies a message from `from`. Live inputs come back as a [`Relay`] for the other players;
    /// everything else shows up in the next snapshot.
    pub fn handle(
        &mut self,
        from: usize,
        msg: ClientMsg,
        now: u64,
    ) -> Result<Option<Relay>, Refusal> {
        match msg {
            ClientMsg::Bots { count } => {
                self.require_host(from)?;
                self.require_phase(Phase::Lobby)?;
                self.set_bots(count as usize);
            }
            ClientMsg::Chain { match_id } => {
                self.require_host(from)?;
                self.require_phase(Phase::Lobby)?;
                self.match_id = Some(match_id);
                self.seats.iter_mut().for_each(|s| s.chain_seat = None);
                self.seats[from].chain_seat = Some(0);
            }
            ClientMsg::ChainSeat { match_id, seat } => {
                if self.match_id == Some(match_id) {
                    self.seats[from].chain_seat = Some(seat);
                }
            }
            ClientMsg::Start => {
                self.require_host(from)?;
                self.require_phase(Phase::Lobby)?;
                if self.seats.len() < 2 {
                    return Err(Refusal::BadMessage);
                }
                self.start(now);
            }
            ClientMsg::Offline => {
                self.require_host(from)?;
                self.offline = true;
            }
            ClientMsg::Sky { round, seed } => {
                self.require_host(from)?;
                if self.phase == Phase::Lobby || round != self.round + 1 || seed.0.len() != 32 {
                    return Err(Refusal::WrongPhase);
                }
                self.next_seed = Some(seed);
            }
            ClientMsg::Seal { seat, hash } => {
                self.require_control(from, seat)?;
                self.require_phase(Phase::Build)?;
                self.seats[seat].seal.get_or_insert(hash);
            }
            ClientMsg::Reveal {
                seat,
                drawing,
                salt,
            } => {
                self.require_control(from, seat)?;
                self.require_phase(Phase::Shuffle)?;
                let player = &mut self.seats[seat];
                let (id, number) = match (self.match_id, player.chain_seat) {
                    (Some(id), Some(chain_seat)) => (id, chain_seat),
                    _ => (0, seat as u32),
                };
                let hash = seal_hash(id, self.round, number, &drawing.0, &salt.0);
                if player.seal.as_ref().is_none_or(|seal| seal.0 != hash) {
                    return Err(Refusal::SealMismatch);
                }
                player.drawing = Some(drawing);
            }
            ClientMsg::Inputs { seat, data } => {
                self.require_control(from, seat)?;
                self.require_phase(Phase::Run)?;
                let inputs = &mut self.seats[seat].inputs;
                if inputs.len() + data.0.len() > ROUND_TICKS as usize {
                    return Err(Refusal::BadMessage);
                }
                let tick = inputs.len() as u32;
                inputs.extend_from_slice(&data.0);
                return Ok(Some(Relay { seat, tick, data }));
            }
            ClientMsg::Finish { seat, log } => {
                self.require_control(from, seat)?;
                self.require_phase(Phase::Run)?;
                if log.0.len() > 2 * ROUND_TICKS as usize {
                    return Err(Refusal::BadMessage);
                }
                self.seats[seat].log.get_or_insert(log);
            }
            ClientMsg::Ready => {
                self.require_phase(Phase::Results)?;
                self.seats[from].ready = true;
            }
        }
        self.advance(now);
        Ok(None)
    }

    /// Lets time pass. Returns whether anything changed.
    pub fn tick(&mut self, now: u64) -> bool {
        let before = (self.phase, self.round, self.ends_at);
        self.advance(now);
        before != (self.phase, self.round, self.ends_at)
    }

    fn require_host(&self, seat: usize) -> Result<(), Refusal> {
        if seat == self.host() {
            Ok(())
        } else {
            Err(Refusal::NotHost)
        }
    }

    fn require_phase(&self, phase: Phase) -> Result<(), Refusal> {
        if self.phase == phase {
            Ok(())
        } else {
            Err(Refusal::WrongPhase)
        }
    }

    fn require_control(&self, from: usize, seat: usize) -> Result<(), Refusal> {
        let target = self.seats.get(seat).ok_or(Refusal::BadMessage)?;
        let allowed = from == seat || (target.bot && from == self.host());
        if allowed {
            Ok(())
        } else {
            Err(Refusal::NotYourSeat)
        }
    }

    fn set_bots(&mut self, count: usize) {
        const NAMES: [&str; 5] = ["Pebble", "Moss", "Flint", "Gravel", "Cobble"];
        self.seats.retain(|s| !s.bot);
        let count = count.min(MAX_PLAYERS - self.seats.len());
        for name in NAMES.iter().take(count) {
            self.seats.push(Seat {
                name: name.to_string(),
                bot: true,
                connected: true,
                ..Default::default()
            });
        }
    }

    fn start(&mut self, now: u64) {
        // Only a match every human has joined on-chain can be verified there.
        if self.seats.iter().any(|s| !s.bot && s.chain_seat.is_none()) {
            self.match_id = None;
        }
        if self.match_id.is_some() {
            let humans = self.humans() as u32;
            let bots = self.seats.iter_mut().filter(|s| s.bot);
            for (i, bot) in bots.enumerate() {
                bot.chain_seat = Some(humans + i as u32);
            }
        }
        self.enter(Phase::Waiting, None);
        self.advance(now);
    }

    fn enter(&mut self, phase: Phase, ends_at: Option<u64>) {
        self.phase = phase;
        self.ends_at = ends_at;
    }

    /// Moves through every phase that is already over.
    fn advance(&mut self, now: u64) {
        let expired = self.ends_at.is_some_and(|at| now >= at);
        let present = |s: &&Seat| s.connected;
        match self.phase {
            Phase::Lobby | Phase::Final => {}
            Phase::Waiting => {
                if let Some(seed) = self.next_seed.take() {
                    self.round += 1;
                    self.seed = Some(seed);
                    for seat in &mut self.seats {
                        seat.seal = None;
                        seat.drawing = None;
                        seat.log = None;
                        seat.ready = false;
                        seat.inputs.clear();
                    }
                    self.enter(Phase::Flash, Some(now + FLASH_MS));
                }
            }
            Phase::Flash => {
                if expired {
                    self.enter(Phase::Build, Some(now + BUILD_MS + BUILD_GRACE_MS));
                }
            }
            Phase::Build => {
                if expired || self.seats.iter().filter(present).all(|s| s.seal.is_some()) {
                    self.enter(Phase::Shuffle, Some(now + REVEAL_MS));
                    self.advance(now);
                }
            }
            Phase::Shuffle => {
                let waiting = |s: &Seat| s.seal.is_some() && s.drawing.is_none() && s.connected;
                if expired || !self.seats.iter().any(waiting) {
                    self.enter(Phase::Run, Some(now + SHUFFLE_MS + RUN_MS));
                }
            }
            Phase::Run => {
                let all_in = self.seats.iter().filter(present).all(|s| s.log.is_some());
                if all_in && self.ends_at.is_some_and(|at| at > now + FINISH_MS) {
                    self.ends_at = Some(now + FINISH_MS);
                } else if expired {
                    self.close_round();
                    self.enter(Phase::Results, Some(now + RESULTS_MS));
                }
            }
            Phase::Results => {
                let humans = |s: &&Seat| s.connected && !s.bot;
                if expired || self.seats.iter().filter(humans).all(|s| s.ready) {
                    if self.round == self.rounds {
                        self.enter(Phase::Final, None);
                    } else {
                        self.enter(Phase::Waiting, None);
                        self.advance(now);
                    }
                }
            }
        }
    }

    fn close_round(&mut self) {
        let logs = self.seats.iter().map(|seat| {
            seat.log.clone().unwrap_or_else(|| {
                // A player who dropped out still has a run up to that point.
                let mut packed = Vec::new();
                pack(&seat.inputs, |input, ticks| packed.extend([input, ticks]));
                Hex(packed)
            })
        });
        self.history.push(PlayedRound {
            seed: self.seed.clone().unwrap_or_default(),
            logs: logs.collect(),
            drawings: self.seats.iter().map(|s| s.drawing.clone()).collect(),
        });
    }

    /// Everything a client needs to draw the match, including after a reload.
    pub fn snapshot(&self, now: u64) -> Snapshot {
        let revealed = matches!(self.phase, Phase::Run | Phase::Results);
        let in_round = !matches!(self.phase, Phase::Lobby | Phase::Waiting | Phase::Final);
        Snapshot {
            code: self.code.clone(),
            host: self.host(),
            phase: self.phase,
            ends_in: self.ends_at.map(|at| at.saturating_sub(now)),
            round: self.round,
            rounds: self.rounds,
            match_id: self.match_id,
            offline: self.offline,
            seed: self.seed.clone().filter(|_| in_round),
            seats: self
                .seats
                .iter()
                .map(|s| SeatView {
                    name: s.name.clone(),
                    bot: s.bot,
                    connected: s.connected,
                    chain_seat: s.chain_seat,
                    sealed: s.seal.is_some(),
                    ready: s.ready,
                    drawing: s.drawing.clone().filter(|_| revealed),
                    inputs: (self.phase == Phase::Run).then(|| Hex(s.inputs.clone())),
                })
                .collect(),
            history: self.history.clone(),
        }
    }
}

fn clean_name(name: &str, seat: usize) -> String {
    let name: String = name
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(12)
        .collect();
    if name.is_empty() {
        format!("Player {}", seat + 1)
    } else {
        name
    }
}
