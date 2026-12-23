use serde::{Deserialize, Deserializer, Serialize, Serializer, de};

/// Bytes that travel as a hex string in JSON.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Hex(pub Vec<u8>);

impl Serialize for Hex {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut text = String::with_capacity(2 * self.0.len());
        for byte in &self.0 {
            text.extend([byte >> 4, byte & 15].map(|n| char::from_digit(n as u32, 16).unwrap()));
        }
        serializer.serialize_str(&text)
    }
}

impl<'de> Deserialize<'de> for Hex {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let text = String::deserialize(deserializer)?;
        let digit = |c: u8| (c as char).to_digit(16).map(|d| d as u8);
        let bytes = text.as_bytes().chunks(2).map(|pair| match pair {
            [high, low] => Some(digit(*high)? << 4 | digit(*low)?),
            _ => None,
        });
        bytes
            .collect::<Option<_>>()
            .map(Self)
            .ok_or_else(|| de::Error::custom("bad hex"))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    Lobby,
    /// Between rounds, until the next sky's seed arrives.
    Waiting,
    Flash,
    Build,
    /// Drawings are being revealed.
    Shuffle,
    /// The overlay flies in, the countdown runs, then everyone does.
    Run,
    Results,
    Final,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ClientMsg {
    /// Host: how many bots to seat.
    Bots {
        count: u32,
    },
    /// Host: the lobby now has a match on Stellar.
    Chain {
        match_id: u32,
    },
    /// This player joined that match and got this seat in it.
    ChainSeat {
        match_id: u32,
        seat: u32,
    },
    Start,
    /// Host: Stellar is unreachable, so the match continues unverified.
    Offline,
    /// Host: the seed of the next round's sky.
    Sky {
        round: u32,
        seed: Hex,
    },
    Seal {
        seat: usize,
        hash: Hex,
    },
    Reveal {
        seat: usize,
        drawing: Hex,
        salt: Hex,
    },
    /// Live inputs, one byte per tick, continuing where the last message stopped.
    Inputs {
        seat: usize,
        data: Hex,
    },
    /// The complete packed log of a finished run.
    Finish {
        seat: usize,
        log: Hex,
    },
    /// Done with the results screen.
    Ready,
}

/// Live inputs passed on to everyone else.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Relay {
    pub seat: usize,
    /// Tick of the first input in `data`.
    pub tick: u32,
    pub data: Hex,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeatView {
    pub name: String,
    pub bot: bool,
    pub connected: bool,
    pub chain_seat: Option<u32>,
    pub sealed: bool,
    pub ready: bool,
    pub drawing: Option<Hex>,
    pub inputs: Option<Hex>,
}

/// A finished round: enough for anyone to replay and score it.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayedRound {
    pub seed: Hex,
    pub drawings: Vec<Option<Hex>>,
    pub logs: Vec<Hex>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub code: String,
    pub host: usize,
    pub phase: Phase,
    /// Milliseconds left in this phase.
    pub ends_in: Option<u64>,
    pub round: u32,
    pub rounds: u32,
    pub match_id: Option<u32>,
    pub offline: bool,
    pub seed: Option<Hex>,
    pub seats: Vec<SeatView>,
    pub history: Vec<PlayedRound>,
}
