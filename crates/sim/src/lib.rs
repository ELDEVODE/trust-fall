//! Trust Fall's rules: maps, drawings, physics and scoring.
//!
//! The same code runs natively (tests, bots, server), in the browser (WASM) and inside the
//! Soroban contract, so it must stay `no_std`, integer-only and free of unordered iteration.
#![no_std]

pub mod drawing;
pub mod hash;
pub mod log;
pub mod map;
pub mod physics;
pub mod rng;
pub mod score;
pub mod world;

pub use drawing::{Drawing, DrawingError, MAX_DRAWN};
pub use hash::{StateHasher, hash_to_hex_bytes};
pub use log::{LogError, pack, replay_packed};
pub use map::{MAX_REAL, STAR_COUNT, Star, StarMap};
pub use physics::*;
pub use rng::Rng;
pub use score::{MAX_PLAYERS, RoundScore, RunResult, score_round};
pub use world::{Bridge, MAX_BRIDGES, World};
