use soroban_sdk::{Address, Bytes, BytesN, Vec, contracterror, contracttype};

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    NoSuchMatch = 1,
    /// The match already started, so nobody can join or start it again.
    AlreadyStarted = 2,
    SeatsFull = 3,
    BadRoundCount = 4,
    /// The session key does not control this seat.
    NotYourSeat = 5,
    /// This step belongs to an earlier or later part of the round.
    WrongPhase = 6,
    AlreadyDone = 7,
    /// The drawing and salt do not match the sealed hash.
    SealMismatch = 8,
    BadDrawing = 9,
    BadLog = 10,
    /// The sky must be drawn in a later ledger than the last reveal.
    TooEarly = 11,
    AlreadyJoined = 12,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Seat {
    /// Who gets the credit. Signs once, when joining.
    pub player: Address,
    /// Key that signs everything else in this match, and nothing outside it.
    pub session: Address,
    pub bot: bool,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Match {
    pub seats: Vec<Seat>,
    pub rounds: u32,
    /// The round being played. Round 0 only collects salts for the first sky.
    pub round: u32,
    pub started: bool,
    /// Set by `settle`: total points per seat, then every winning seat.
    pub totals: Vec<u32>,
    pub winners: Vec<u32>,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Round {
    /// Hash of every salt from the previous round plus that later ledger's randomness.
    pub seed: BytesN<32>,
    /// `sim::StarMap` bytes derived from `seed`; empty in round 0.
    pub sky: Bytes,
    pub commits: Vec<Option<BytesN<32>>>,
    pub salts: Vec<Option<BytesN<32>>>,
    pub drawings: Vec<Option<Bytes>>,
    pub commit_until: u64,
    pub reveal_until: u64,
    pub run_until: u64,
    /// Ledger of the latest reveal.
    pub revealed_at: u32,
}

/// A run the contract has replayed itself.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Run {
    pub exit_tick: u32,
    pub broken: u64,
    pub ticks: u32,
    pub state_hash: u64,
    /// The packed input log, kept so anyone can watch the run again.
    pub log: Bytes,
}

/// What an account has done across every settled match.
#[contracttype]
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Record {
    pub matches: u32,
    pub wins: u32,
    pub points: u32,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Key {
    NextId,
    Match(u32),
    Round(u32, u32),
    /// Match, round, seat.
    Run(u32, u32, u32),
    Record(Address),
}
