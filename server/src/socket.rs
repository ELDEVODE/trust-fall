use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::response::Response;
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use tokio::sync::mpsc;

use crate::lobby::{Event, Lobbies, OUTBOX, ServerMsg};

/// Room for the longest possible run, sent as hex inside JSON.
const MAX_MESSAGE_BYTES: usize = 16 * 1024;

#[derive(Deserialize)]
pub struct Visit {
    #[serde(default)]
    name: String,
    /// Empty to open a new lobby.
    #[serde(default)]
    code: String,
    /// Given out in `welcome`; brings a returning player back to their seat.
    #[serde(default)]
    token: String,
}

pub async fn connect(
    upgrade: WebSocketUpgrade,
    Query(visit): Query<Visit>,
    State(lobbies): State<Lobbies>,
) -> Response {
    upgrade
        .max_message_size(MAX_MESSAGE_BYTES)
        .on_upgrade(move |socket| serve(socket, visit, lobbies))
}

async fn serve(socket: WebSocket, visit: Visit, lobbies: Lobbies) {
    let (mut sink, mut stream) = socket.split();
    let lobby = if visit.code.is_empty() {
        lobbies.open().ok_or("busy")
    } else {
        lobbies.find(&visit.code.to_uppercase()).ok_or("notFound")
    };
    let lobby = match lobby {
        Ok(lobby) => lobby,
        Err(reason) => {
            let _ = sink.send(encode(&ServerMsg::Closed { reason })).await;
            return;
        }
    };

    let (outbox, mut inbox) = mpsc::channel(OUTBOX);
    let connection = rand::random();
    let entering = Event::Enter {
        name: visit.name,
        token: visit.token,
        connection,
        outbox,
    };
    if lobby.send(entering).await.is_err() {
        return;
    }
    let token = match inbox.recv().await {
        Some(ServerMsg::Welcome { code, seat, token }) => {
            let welcome = ServerMsg::Welcome {
                code,
                seat,
                token: token.clone(),
            };
            if sink.send(encode(&welcome)).await.is_err() {
                let _ = lobby.send(Event::Leave { token, connection }).await;
                return;
            }
            token
        }
        refused => {
            if let Some(message) = refused {
                let _ = sink.send(encode(&message)).await;
            }
            return;
        }
    };

    loop {
        tokio::select! {
            message = inbox.recv() => {
                // The lobby drops its end when this player falls too far behind.
                let Some(message) = message else { break };
                if sink.send(encode(&message)).await.is_err() {
                    break;
                }
            }
            incoming = stream.next() => match incoming {
                Some(Ok(Message::Text(text))) => {
                    let Ok(message) = serde_json::from_str(&text) else { break };
                    let event = Event::Message { token: token.clone(), message };
                    if lobby.send(event).await.is_err() {
                        break;
                    }
                }
                Some(Ok(Message::Ping(_) | Message::Pong(_))) => {}
                _ => break,
            }
        }
    }
    let _ = lobby.send(Event::Leave { token, connection }).await;
}

fn encode(message: &ServerMsg) -> Message {
    let text = serde_json::to_string(message).expect("messages are plain data");
    Message::Text(text.into())
}
