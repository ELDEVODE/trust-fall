//! Browser bindings for the sim and the bots. No game rules live here.

use bots::{Beliefs, Personality};
use room::{ClientMsg, Room};
use serde::Serialize;
use sim::map::MAP_BYTES;
use sim::{
    Drawing, FP, Rng, RoundState, RunResult, StarMap, Surface, World, hash_to_hex_bytes, pack,
    replay_packed, score_round, selected_bridge, step,
};
use wasm_bindgen::prelude::*;

type Result<T> = std::result::Result<T, JsError>;

fn error(message: impl std::fmt::Debug) -> JsError {
    JsError::new(&format!("{message:?}"))
}

fn to_js(value: &impl Serialize) -> Result<JsValue> {
    serde_wasm_bindgen::to_value(value).map_err(|e| JsError::new(&e.to_string()))
}

fn read_map(bytes: &[u8]) -> Result<StarMap> {
    let bytes: &[u8; MAP_BYTES] = bytes.try_into().map_err(error)?;
    Ok(StarMap::from_bytes(bytes))
}

fn write_drawing(drawing: &Drawing) -> Vec<u8> {
    let mut bytes = [0; 2 * sim::MAX_DRAWN];
    let len = drawing.write_bytes(&mut bytes);
    bytes[..len].to_vec()
}

#[derive(Serialize)]
struct StarDto {
    x: i32,
    y: i32,
}

#[derive(Serialize)]
struct MapDto {
    stars: Vec<StarDto>,
    start: u8,
    exit: u8,
    real: Vec<(u8, u8)>,
    legal: Vec<(u8, u8)>,
}

/// Derives a round's map from its seed, exactly as the contract does.
#[wasm_bindgen]
pub fn generate_map(seed: &[u8]) -> Result<Vec<u8>> {
    let seed: &[u8; 32] = seed.try_into().map_err(error)?;
    Ok(StarMap::generate(seed).to_bytes().to_vec())
}

#[wasm_bindgen]
pub fn describe_map(map: &[u8]) -> Result<JsValue> {
    let map = read_map(map)?;
    to_js(&MapDto {
        stars: map
            .stars
            .iter()
            .map(|s| StarDto { x: s.x, y: s.y })
            .collect(),
        start: map.start,
        exit: map.exit,
        real: map.real().to_vec(),
        legal: bots::legal_edges(&map).collect(),
    })
}

/// Turns a flat `[a, b, a, b, ...]` list into the canonical bytes that get sealed.
#[wasm_bindgen]
pub fn encode_drawing(map: &[u8], edges: &[u8]) -> Result<Vec<u8>> {
    let map = read_map(map)?;
    let edges: Vec<_> = edges.chunks(2).map(|e| (e[0], e[e.len() - 1])).collect();
    Drawing::from_edges(&map, &edges)
        .map(|d| write_drawing(&d))
        .map_err(error)
}

/// A bot's drawing for one round, plus what it remembers when it runs.
#[wasm_bindgen]
pub struct BotPlan {
    drawing: Drawing,
    beliefs: Beliefs,
}

#[wasm_bindgen]
impl BotPlan {
    #[wasm_bindgen(constructor)]
    pub fn new(map: &[u8], memory: u32, mischief: u32, seed: u32) -> Result<Self> {
        let map = read_map(map)?;
        let personality = Personality { memory, mischief };
        let (drawing, beliefs) = bots::draw(&map, personality, &mut Rng::new(seed as u64));
        Ok(Self { drawing, beliefs })
    }

    pub fn drawing(&self) -> Vec<u8> {
        write_drawing(&self.drawing)
    }

    /// Plays the whole round and returns one input byte per tick.
    pub fn run(&self, sky: &Sky, seed: u32) -> Vec<u8> {
        bots::run(&sky.world, &self.beliefs, &mut Rng::new(seed as u64))
    }
}

#[derive(Serialize)]
struct BridgeDto {
    a: u8,
    b: u8,
    x1: f64,
    y1: f64,
    x2: f64,
    y2: f64,
}

#[derive(Serialize)]
struct TruthDto {
    real: bool,
    owners: u8,
}

#[derive(Serialize)]
struct ScoreDto {
    exit: u32,
    speed: u32,
    memory: u32,
    exact: u32,
    bluff: u32,
    total: u32,
}

/// The overlaid sky everyone runs on. `drawings` has one entry per seat, empty for a forfeit.
#[wasm_bindgen]
pub struct Sky {
    map: StarMap,
    drawings: Vec<Option<Drawing>>,
    world: World,
}

#[wasm_bindgen]
impl Sky {
    #[wasm_bindgen(constructor)]
    pub fn new(map: &[u8], drawings: Vec<js_sys::Uint8Array>) -> Result<Self> {
        let map = read_map(map)?;
        let drawings: Vec<_> = drawings
            .iter()
            .map(|bytes| Drawing::from_bytes(&map, &bytes.to_vec()).ok())
            .collect();
        let world = World::new(&map, &drawings);
        Ok(Self {
            map,
            drawings,
            world,
        })
    }

    /// Geometry only: which bridges are real stays out of the render path until the round ends.
    pub fn bridges(&self) -> Result<JsValue> {
        let px = |v: i32| v as f64 / FP as f64;
        let bridges: Vec<_> = self
            .world
            .bridges()
            .iter()
            .map(|b| BridgeDto {
                a: b.a,
                b: b.b,
                x1: px(b.x1),
                y1: px(b.y1),
                x2: px(b.x2),
                y2: px(b.y2),
            })
            .collect();
        to_js(&bridges)
    }

    /// For the results screen: which bridges held, and who drew each one (bit per seat).
    pub fn truth(&self) -> Result<JsValue> {
        let truth: Vec<_> = self
            .world
            .bridges()
            .iter()
            .map(|b| TruthDto {
                real: b.real,
                owners: b.owners,
            })
            .collect();
        to_js(&truth)
    }

    /// Scores the round from each seat's packed input log.
    pub fn score(&self, logs: Vec<js_sys::Uint8Array>) -> Result<JsValue> {
        let runs = logs
            .iter()
            .map(|log| {
                replay_packed(&self.world, log.to_vec().into_iter())
                    .map(|end| RunResult::from(&end))
                    .map_err(error)
            })
            .collect::<Result<Vec<_>>>()?;
        let scores = score_round(&self.map, &self.world, &self.drawings, &runs);
        let scores: Vec<_> = scores[..self.drawings.len()]
            .iter()
            .map(|s| ScoreDto {
                exit: s.exit,
                speed: s.speed,
                memory: s.memory,
                exact: s.exact,
                bluff: s.bluff,
                total: s.total(),
            })
            .collect();
        to_js(&scores)
    }
}

/// One runner on a [`Sky`]. The browser owns one per player and steps them independently.
#[wasm_bindgen]
pub struct Runner {
    world: World,
    state: RoundState,
}

#[wasm_bindgen]
impl Runner {
    #[wasm_bindgen(constructor)]
    pub fn new(sky: &Sky) -> Self {
        Self {
            world: sky.world.clone(),
            state: RoundState::new(&sky.world),
        }
    }

    pub fn step(&mut self, input: u8) {
        step(&self.world, &mut self.state, input);
    }

    /// `[tick, x, y, vx, vy, surface, facing, selected, crumbling, broken low, broken high,
    /// respawns, exit tick, over]`. A flat array because this is read for every runner, every tick.
    /// `surface` is 0 in the air, 1 on a star, 2 on a bridge; missing bridges are -1.
    pub fn state(&self) -> Vec<i32> {
        let s = &self.state;
        let bridge = |index: Option<u8>| index.map_or(-1, i32::from);
        let surface = match s.surface {
            Surface::Air => 0,
            Surface::Star(_) => 1,
            Surface::Bridge(_) => 2,
        };
        vec![
            s.tick as i32,
            s.x,
            s.y,
            s.vx,
            s.vy,
            surface,
            s.facing as i32,
            bridge(selected_bridge(&self.world, s)),
            bridge(s.crumbling_bridge()),
            s.broken as u32 as i32,
            (s.broken >> 32) as u32 as i32,
            s.respawns as i32,
            s.exit_tick as i32,
            s.is_over() as i32,
        ]
    }

    pub fn hash(&self) -> String {
        String::from_utf8_lossy(&hash_to_hex_bytes(self.state.hash())).into_owned()
    }
}

/// Packs one-byte-per-tick inputs into the run-length form the contract replays.
#[wasm_bindgen]
pub fn pack_log(inputs: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    pack(inputs, |input, ticks| out.extend([input, ticks]));
    out
}

/// A match against bots, run entirely in this browser by the same state machine the server uses.
#[wasm_bindgen]
pub struct LocalRoom {
    room: Room,
}

#[wasm_bindgen]
impl LocalRoom {
    #[wasm_bindgen(constructor)]
    pub fn new(name: &str, rounds: u32) -> Self {
        let mut room = Room::new(String::new(), rounds);
        room.join(name, "local".into())
            .expect("an empty room has a free seat");
        Self { room }
    }

    /// Applies one JSON message from the only human here. Returns why it was refused, if it was.
    pub fn handle(&mut self, message: &str, now: f64) -> Option<String> {
        let message: ClientMsg = match serde_json::from_str(message) {
            Ok(message) => message,
            Err(e) => return Some(e.to_string()),
        };
        self.room
            .handle(0, message, now as u64)
            .err()
            .map(|refusal| format!("{refusal:?}"))
    }

    pub fn tick(&mut self, now: f64) -> bool {
        self.room.tick(now as u64)
    }

    pub fn snapshot(&self, now: f64) -> String {
        serde_json::to_string(&self.room.snapshot(now as u64)).expect("snapshots always serialize")
    }
}

/// The hash that seals a drawing, byte for byte the contract's `seal_hash`.
#[wasm_bindgen]
pub fn seal_hash(match_id: u32, round: u32, seat: u32, drawing: &[u8], salt: &[u8]) -> Vec<u8> {
    room::seal_hash(match_id, round, seat, drawing, salt)
}
