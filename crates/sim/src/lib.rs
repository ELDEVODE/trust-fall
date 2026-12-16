#![no_std]

pub mod hash;
pub mod level;
pub mod physics;

pub use hash::{StateHasher, hash_to_hex_bytes};
pub use level::hardcoded_world;
pub use physics::{
    AIR_ACCEL, AIR_DRAG, Bridge, COYOTE_TICKS, DEFAULT_MAX_TICKS, EXIT_DEPTH_BELOW, EXIT_HALF_W,
    EXIT_HEIGHT_ABOVE, FP, GRAVITY, GROUND_ACCEL, GROUND_FRICTION, GroundSurface, INPUT_JUMP,
    INPUT_LEFT, INPUT_RIGHT, JUMP_BUFFER_TICKS, JUMP_VEL, KILL_Y, MAX_BRIDGES, MAX_FALL_SPEED,
    MAX_RUN_SPEED, MAX_STARS, RUNNER_HALF_W, RUNNER_HALF_W_PX, RUNNER_HEIGHT, RUNNER_HEIGHT_PX,
    RoundState, STAR_LEDGE_HALF_W, STAR_LEDGE_HALF_W_PX, Star, TICK_RATE, WORLD_HEIGHT,
    WORLD_HEIGHT_PX, WORLD_WIDTH, WORLD_WIDTH_PX, World, isqrt_u64, replay, state_hash, step,
};
