//! One event per step, so the Verify page can rebuild a match from the chain alone.

use soroban_sdk::{Address, BytesN, Vec, contractevent};

#[contractevent]
pub struct MatchCreated {
    #[topic]
    pub match_id: u32,
    pub host: Address,
    pub rounds: u32,
}

#[contractevent]
pub struct PlayerJoined {
    #[topic]
    pub match_id: u32,
    pub seat: u32,
    pub player: Address,
}

#[contractevent]
pub struct MatchStarted {
    #[topic]
    pub match_id: u32,
    pub seats: u32,
    pub bots: u32,
}

#[contractevent]
pub struct Sealed {
    #[topic]
    pub match_id: u32,
    #[topic]
    pub round: u32,
    pub seat: u32,
    pub hash: BytesN<32>,
}

#[contractevent]
pub struct Revealed {
    #[topic]
    pub match_id: u32,
    #[topic]
    pub round: u32,
    pub seat: u32,
}

/// The player sealed nothing, or did not reveal in time.
#[contractevent]
pub struct Forfeited {
    #[topic]
    pub match_id: u32,
    #[topic]
    pub round: u32,
    pub seat: u32,
}

#[contractevent]
pub struct SkyDrawn {
    #[topic]
    pub match_id: u32,
    #[topic]
    pub round: u32,
    pub seed: BytesN<32>,
    pub ledger: u32,
}

#[contractevent]
pub struct RunVerified {
    #[topic]
    pub match_id: u32,
    #[topic]
    pub round: u32,
    pub seat: u32,
    /// 0 when the runner never reached the exit.
    pub exit_tick: u32,
    pub ticks: u32,
    pub state_hash: u64,
}

#[contractevent]
pub struct RoundScored {
    #[topic]
    pub match_id: u32,
    #[topic]
    pub round: u32,
    pub points: Vec<u32>,
}

#[contractevent]
pub struct MatchSettled {
    #[topic]
    pub match_id: u32,
    pub winners: Vec<Address>,
    pub totals: Vec<u32>,
}
