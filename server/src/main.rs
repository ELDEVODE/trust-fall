use std::path::PathBuf;

use server::{Lobbies, app};
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let port = std::env::var("PORT").unwrap_or_else(|_| "8080".into());
    let web = std::env::var_os("WEB_DIR").map(PathBuf::from);
    let listener = TcpListener::bind(format!("0.0.0.0:{port}")).await?;
    println!("listening on {}", listener.local_addr()?);
    axum::serve(listener, app(Lobbies::default(), web.as_deref()))
        .with_graceful_shutdown(asked_to_stop())
        .await
}

/// Ctrl-C in a terminal, or SIGTERM from Docker.
async fn asked_to_stop() {
    let mut terminate = signal(SignalKind::terminate()).expect("signals are available");
    tokio::select! {
        _ = tokio::signal::ctrl_c() => {}
        _ = terminate.recv() => {}
    }
}
