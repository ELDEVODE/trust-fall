use std::cell::RefCell;

use serde::Serialize;
use sim::{
    FP, RUNNER_HALF_W_PX, RUNNER_HEIGHT_PX, RoundState, STAR_LEDGE_HALF_W_PX, TICK_RATE,
    WORLD_HEIGHT_PX, WORLD_WIDTH_PX, World, hardcoded_world, hash_to_hex_bytes, replay,
    step as sim_step,
};
use wasm_bindgen::prelude::*;

struct ActiveRound {
    world: World,
    state: RoundState,
}

impl ActiveRound {
    fn new() -> Self {
        let world = hardcoded_world();
        let state = RoundState::new(&world);
        Self { world, state }
    }
}

thread_local! {
    static ACTIVE_ROUND: RefCell<ActiveRound> = RefCell::new(ActiveRound::new());
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StateSnapshot {
    tick: u32,
    max_ticks: u32,
    tick_rate: u32,
    fp_scale: i32,
    x_fp: i32,
    y_fp: i32,
    vx_fp: i32,
    vy_fp: i32,
    on_ground: bool,
    facing: i8,
    broken_bridges: Vec<u8>,
    just_broken_bridges: Vec<u8>,
    fakes_triggered: u16,
    respawn_count: u16,
    exited: bool,
    exit_tick: u32,
    timed_out: bool,
    state_hash: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StarDto {
    x: i32,
    y: i32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BridgeDto {
    index: u8,
    from: u8,
    to: u8,
    x1_fp: i32,
    y1_fp: i32,
    x2_fp: i32,
    y2_fp: i32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WorldSnapshot {
    width_px: i32,
    height_px: i32,
    fp_scale: i32,
    tick_rate: u32,
    max_ticks: u32,
    star_ledge_half_w_px: i32,
    runner_half_w_px: i32,
    runner_height_px: i32,
    start_star: u8,
    exit_star: u8,
    stars: Vec<StarDto>,
    bridges: Vec<BridgeDto>,
}

fn mask_to_indices(mask: u64, count: u8) -> Vec<u8> {
    let mut out = Vec::new();
    for idx in 0..count {
        if (mask & (1u64 << idx)) != 0 {
            out.push(idx);
        }
    }
    out
}

fn snapshot_state(world: &World, state: &RoundState) -> StateSnapshot {
    let hex_bytes = hash_to_hex_bytes(state.hash());
    let state_hash = String::from_utf8_lossy(&hex_bytes).into_owned();
    StateSnapshot {
        tick: state.tick,
        max_ticks: world.max_ticks,
        tick_rate: TICK_RATE,
        fp_scale: FP,
        x_fp: state.x,
        y_fp: state.y,
        vx_fp: state.vx,
        vy_fp: state.vy,
        on_ground: state.on_ground,
        facing: state.facing,
        broken_bridges: mask_to_indices(state.broken_bridges, world.bridge_count),
        just_broken_bridges: mask_to_indices(state.just_broken_bridges, world.bridge_count),
        fakes_triggered: state.fakes_triggered,
        respawn_count: state.respawn_count,
        exited: state.exited,
        exit_tick: state.exit_tick,
        timed_out: state.timed_out,
        state_hash,
    }
}

fn snapshot_world(world: &World) -> WorldSnapshot {
    let stars = world
        .stars()
        .iter()
        .map(|s| StarDto { x: s.x, y: s.y })
        .collect();

    let bridges = world
        .bridges()
        .iter()
        .enumerate()
        .map(|(i, b)| {
            let idx = i as u8;
            let (x1_fp, y1_fp, x2_fp, y2_fp) = world.bridge_segment_fp(idx);
            BridgeDto {
                index: idx,
                from: b.from,
                to: b.to,
                x1_fp,
                y1_fp,
                x2_fp,
                y2_fp,
            }
        })
        .collect();

    WorldSnapshot {
        width_px: WORLD_WIDTH_PX,
        height_px: WORLD_HEIGHT_PX,
        fp_scale: FP,
        tick_rate: TICK_RATE,
        max_ticks: world.max_ticks,
        star_ledge_half_w_px: STAR_LEDGE_HALF_W_PX,
        runner_half_w_px: RUNNER_HALF_W_PX,
        runner_height_px: RUNNER_HEIGHT_PX,
        start_star: world.start_star,
        exit_star: world.exit_star,
        stars,
        bridges,
    }
}

/// Initializes a new round with the hardcoded constellation and returns the initial state.
#[wasm_bindgen]
pub fn new_round() -> Result<JsValue, JsValue> {
    ACTIVE_ROUND.with(|cell| {
        let mut round = cell.borrow_mut();
        *round = ActiveRound::new();
        serde_wasm_bindgen::to_value(&snapshot_state(&round.world, &round.state))
            .map_err(|e| JsValue::from_str(&e.to_string()))
    })
}

/// Advances the active round by one tick using `input` bitflags and returns the new state.
#[wasm_bindgen]
pub fn step(input: u8) -> Result<JsValue, JsValue> {
    ACTIVE_ROUND.with(|cell| {
        let mut round = cell.borrow_mut();
        round.state = sim_step(&round.world, &round.state, input);
        serde_wasm_bindgen::to_value(&snapshot_state(&round.world, &round.state))
            .map_err(|e| JsValue::from_str(&e.to_string()))
    })
}

/// Returns the current round state snapshot.
#[wasm_bindgen]
pub fn get_state() -> Result<JsValue, JsValue> {
    ACTIVE_ROUND.with(|cell| {
        let round = cell.borrow();
        serde_wasm_bindgen::to_value(&snapshot_state(&round.world, &round.state))
            .map_err(|e| JsValue::from_str(&e.to_string()))
    })
}

/// Returns the static geometry of the active world for rendering.
#[wasm_bindgen]
pub fn get_world() -> Result<JsValue, JsValue> {
    ACTIVE_ROUND.with(|cell| {
        let round = cell.borrow();
        serde_wasm_bindgen::to_value(&snapshot_world(&round.world))
            .map_err(|e| JsValue::from_str(&e.to_string()))
    })
}

/// Replays a recorded per-tick input log from tick 0 on the active world and returns the final state.
#[wasm_bindgen]
pub fn replay_log(inputs: &[u8]) -> Result<JsValue, JsValue> {
    ACTIVE_ROUND.with(|cell| {
        let round = cell.borrow();
        let final_state = replay(&round.world, inputs);
        serde_wasm_bindgen::to_value(&snapshot_state(&round.world, &final_state))
            .map_err(|e| JsValue::from_str(&e.to_string()))
    })
}
