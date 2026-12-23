//! Real sockets against a real server on a random port.

use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use server::{Lobbies, app};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

struct Player {
    socket: WebSocketStream<MaybeTlsStream<TcpStream>>,
}

impl Player {
    async fn visit(server: &str, query: &str) -> Self {
        let (socket, _) = connect_async(format!("ws://{server}/ws?{query}"))
            .await
            .unwrap();
        Self { socket }
    }

    async fn send(&mut self, message: Value) {
        let text = message.to_string();
        self.socket.send(Message::text(text)).await.unwrap();
    }

    /// The next message that matches, skipping others.
    async fn until(&mut self, wanted: impl Fn(&Value) -> bool) -> Value {
        timeout(Duration::from_secs(10), async {
            loop {
                let message = self.socket.next().await.expect("still open").unwrap();
                let Message::Text(text) = message else {
                    continue;
                };
                let value: Value = serde_json::from_str(&text).unwrap();
                if wanted(&value) {
                    return value;
                }
            }
        })
        .await
        .expect("the message should have come")
    }

    async fn of_type(&mut self, kind: &str) -> Value {
        self.until(|m| m["type"] == kind).await
    }

    async fn phase(&mut self, phase: &str) -> Value {
        self.until(|m| m["state"]["phase"] == phase).await
    }
}

async fn start_server() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap().to_string();
    tokio::spawn(async move { axum::serve(listener, app(Lobbies::default(), None)).await });
    address
}

/// Two players in one lobby: the host, their guest and the lobby code.
async fn table(server: &str) -> (Player, Player, String) {
    let mut host = Player::visit(server, "name=Ada").await;
    let code = host.of_type("welcome").await["code"]
        .as_str()
        .unwrap()
        .to_string();
    let mut guest = Player::visit(server, &format!("name=Ben&code={code}")).await;
    assert_eq!(guest.of_type("welcome").await["seat"], 1);
    host.until(|m| m["state"]["seats"][1]["name"] == "Ben")
        .await;
    (host, guest, code)
}

async fn start_match(host: &mut Player) {
    host.send(json!({ "type": "start" })).await;
    host.send(json!({ "type": "sky", "round": 1, "seed": "07".repeat(32) }))
        .await;
}

#[tokio::test]
async fn unknown_codes_are_turned_away() {
    let server = start_server().await;
    let mut lost = Player::visit(&server, "name=Ada&code=ZZZZ").await;
    assert_eq!(lost.of_type("closed").await["reason"], "notFound");
}

#[tokio::test]
async fn a_started_match_takes_nobody_new() {
    let server = start_server().await;
    let (mut host, _guest, code) = table(&server).await;
    start_match(&mut host).await;
    host.phase("flash").await;
    let mut late = Player::visit(&server, &format!("name=Cy&code={code}")).await;
    assert_eq!(late.of_type("closed").await["reason"], "alreadyStarted");
}

#[tokio::test]
async fn everyone_sees_the_same_sky_but_no_unrevealed_drawing() {
    let server = start_server().await;
    let (mut host, mut guest, _) = table(&server).await;
    start_match(&mut host).await;
    let (a, b) = (host.phase("flash").await, guest.phase("flash").await);
    assert_eq!(a["state"]["seed"], b["state"]["seed"]);

    host.phase("build").await;
    host.send(json!({ "type": "seal", "seat": 0, "hash": "ab".repeat(32) }))
        .await;
    let seen = guest
        .until(|m| m["state"]["seats"][0]["sealed"] == true)
        .await;
    assert_eq!(seen["state"]["seats"][0]["drawing"], Value::Null);
}

#[tokio::test]
async fn only_the_host_can_start() {
    let server = start_server().await;
    let (_host, mut guest, _) = table(&server).await;
    guest.send(json!({ "type": "start" })).await;
    assert_eq!(guest.of_type("refused").await["reason"], "notHost");
}

#[tokio::test]
async fn a_token_brings_a_player_back_to_their_seat() {
    let server = start_server().await;
    let mut host = Player::visit(&server, "name=Ada").await;
    let code = host.of_type("welcome").await["code"].clone();
    let code = code.as_str().unwrap();
    let mut guest = Player::visit(&server, &format!("name=Ben&code={code}")).await;
    let token = guest.of_type("welcome").await["token"].clone();
    host.until(|m| m["state"]["seats"][1]["name"] == "Ben")
        .await;
    start_match(&mut host).await;
    guest.phase("flash").await;

    drop(guest);
    host.until(|m| m["state"]["seats"][1]["connected"] == false)
        .await;
    let query = format!("code={code}&token={}", token.as_str().unwrap());
    let mut back = Player::visit(&server, &query).await;
    assert_eq!(back.of_type("welcome").await["seat"], 1);
    host.until(|m| m["state"]["seats"][1]["connected"] == true)
        .await;
}
