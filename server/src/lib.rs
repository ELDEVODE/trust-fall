//! The game server: a directory of lobbies and one task per lobby.
//!
//! It passes play between browsers and keeps the clock. It holds no keys, decides no scores and
//! stores nothing: every result can be recomputed from the contract's own record.

mod lobby;
mod socket;

use std::path::Path;

use axum::Router;
use axum::routing::{any, get};
use tower_http::compression::CompressionLayer;
use tower_http::services::{ServeDir, ServeFile};

pub use lobby::Lobbies;

/// The HTTP app. With `web`, it also serves the built client from that folder.
pub fn app(lobbies: Lobbies, web: Option<&Path>) -> Router {
    let app = Router::new()
        .route("/ws", any(socket::connect))
        .route("/healthz", get(|| async { "ok" }))
        .with_state(lobbies);
    match web {
        Some(dir) => {
            let index = ServeFile::new(dir.join("index.html"));
            app.fallback_service(ServeDir::new(dir).fallback(index))
                .layer(CompressionLayer::new())
        }
        None => app,
    }
}
