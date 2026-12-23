//! Input logs as they travel on-chain: run-length pairs of `(input, ticks)`.
//!
//! People hold keys for many ticks, so a 20-second run shrinks from 1,200 bytes to about 100.

use crate::physics::{ROUND_TICKS, RoundState, step};
use crate::world::World;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LogError {
    /// Odd length, or a pair that lasts zero ticks.
    Malformed,
    /// Longer than a round.
    TooLong,
}

/// Replays a packed log. This is what the contract runs to verify a player.
pub fn replay_packed(
    world: &World,
    pairs: impl Iterator<Item = u8>,
) -> Result<RoundState, LogError> {
    let mut state = RoundState::new(world);
    let mut pairs = pairs;
    let mut total = 0;
    while let Some(input) = pairs.next() {
        let ticks = pairs.next().ok_or(LogError::Malformed)?;
        if ticks == 0 {
            return Err(LogError::Malformed);
        }
        total += ticks as u32;
        if total > ROUND_TICKS {
            return Err(LogError::TooLong);
        }
        for _ in 0..ticks {
            step(world, &mut state, input);
        }
    }
    Ok(state)
}

/// Packs raw per-tick inputs, handing each pair to `push`.
pub fn pack(inputs: &[u8], mut push: impl FnMut(u8, u8)) {
    for run in inputs.chunk_by(|a, b| a == b) {
        for part in run.chunks(u8::MAX as usize) {
            push(part[0], part.len() as u8);
        }
    }
}
