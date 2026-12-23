use crate::hash::StateHasher;
use crate::world::World;

/// Fixed-point subpixels per world pixel (Q24.8).
pub const FP: i32 = 256;
pub const TICK_RATE: u32 = 60;
/// Longest run: 20 s. A clean run takes about 8 s, so there is time for one or two falls.
pub const ROUND_TICKS: u32 = 20 * TICK_RATE;

pub const WORLD_WIDTH_PX: i32 = 1280;
pub const WORLD_HEIGHT_PX: i32 = 720;
const WORLD_WIDTH: i32 = WORLD_WIDTH_PX * FP;
/// A runner below this height has fallen out of the sky.
const KILL_Y: i32 = 780 * FP;

pub const STAR_LEDGE_HALF_W_PX: i32 = 42;
pub const STAR_LEDGE_HALF_W: i32 = STAR_LEDGE_HALF_W_PX * FP;
const RUNNER_HALF_W: i32 = 14 * FP;
const RUNNER_HEIGHT: i32 = 36 * FP;

const EXIT_HALF_W: i32 = 26 * FP;
const EXIT_HEIGHT_ABOVE: i32 = 76 * FP;
const EXIT_DEPTH_BELOW: i32 = 12 * FP;

/// 3.5 px/tick (210 px/s): slow enough to read forks, fast enough to feel like a race.
pub const MAX_RUN_SPEED: i32 = 896;
const GROUND_ACCEL: i32 = 192;
const GROUND_FRICTION: i32 = 256;
const AIR_ACCEL: i32 = 144;
const AIR_DRAG: i32 = 32;

const GRAVITY: i32 = 154;
const MAX_FALL_SPEED: i32 = 14 * FP;
/// About 41 px high and 82 px long: a hop, never enough to skip a bridge.
const JUMP_VEL: i32 = -7 * FP;

const COYOTE_TICKS: u8 = 5;
const JUMP_BUFFER_TICKS: u8 = 5;
/// A fake holds this long after first contact, so the runner drops from mid-bridge.
pub const CRUMBLE_TICKS: u8 = 14;
const LAND_EPS: i32 = 4 * FP;

pub const INPUT_LEFT: u8 = 1 << 0;
pub const INPUT_RIGHT: u8 = 1 << 1;
pub const INPUT_JUMP: u8 = 1 << 2;
pub const INPUT_UP: u8 = 1 << 3;
pub const INPUT_DOWN: u8 = 1 << 4;

const NO_BRIDGE: u8 = u8::MAX;
/// At most four stars sit in the next column, so a ledge side never has more bridges than that.
const MAX_FORK: usize = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Surface {
    Air,
    Star(u8),
    Bridge(u8),
}

/// Complete state of one runner. Runners are ghosts, so nobody else's run affects it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RoundState {
    pub tick: u32,
    /// Feet position in subpixels; `y` grows downward.
    pub x: i32,
    pub y: i32,
    pub vx: i32,
    pub vy: i32,
    pub surface: Surface,
    /// `-1` left, `1` right.
    pub facing: i8,
    /// Fork choice relative to the flattest bridge ahead: negative is higher.
    pub aim: i8,
    pub coyote: u8,
    pub jump_buffer: u8,
    pub prev_input: u8,
    /// The fake that is crumbling right now, if any, and the ticks it has left.
    crumbling: u8,
    crumble_ticks: u8,
    /// Bitmask of the fakes this runner has broken.
    pub broken: u64,
    pub respawns: u16,
    pub exited: bool,
    pub exit_tick: u32,
    pub timed_out: bool,
}

impl RoundState {
    pub fn new(world: &World) -> Self {
        let mut state = Self {
            tick: 0,
            x: 0,
            y: 0,
            vx: 0,
            vy: 0,
            surface: Surface::Air,
            facing: 1,
            aim: 0,
            coyote: 0,
            jump_buffer: 0,
            prev_input: 0,
            crumbling: NO_BRIDGE,
            crumble_ticks: 0,
            broken: 0,
            respawns: 0,
            exited: false,
            exit_tick: 0,
            timed_out: false,
        };
        state.place_at_start(world);
        state
    }

    pub fn is_over(&self) -> bool {
        self.exited || self.timed_out
    }

    pub fn is_broken(&self, bridge: u8) -> bool {
        self.broken & (1 << bridge) != 0
    }

    pub fn crumbling_bridge(&self) -> Option<u8> {
        (self.crumbling != NO_BRIDGE).then_some(self.crumbling)
    }

    pub fn hash(&self) -> u64 {
        let mut h = StateHasher::new();
        h.write_u32(self.tick);
        h.write_i32(self.x);
        h.write_i32(self.y);
        h.write_i32(self.vx);
        h.write_i32(self.vy);
        let (kind, index) = match self.surface {
            Surface::Air => (0, 0),
            Surface::Star(s) => (1, s),
            Surface::Bridge(b) => (2, b),
        };
        h.write_u8(kind);
        h.write_u8(index);
        h.write_i8(self.facing);
        h.write_i8(self.aim);
        h.write_u8(self.coyote);
        h.write_u8(self.jump_buffer);
        h.write_u8(self.prev_input);
        h.write_u8(self.crumbling);
        h.write_u8(self.crumble_ticks);
        h.write_u64(self.broken);
        h.write_u32(self.respawns as u32);
        h.write_bool(self.exited);
        h.write_u32(self.exit_tick);
        h.write_bool(self.timed_out);
        h.finish()
    }

    fn place_at_start(&mut self, world: &World) {
        let start = world.stars[world.start as usize];
        self.x = start.x * FP;
        self.y = start.y * FP;
        self.vx = 0;
        self.vy = 0;
        self.surface = Surface::Star(world.start);
        self.facing = 1;
        self.aim = 0;
        self.coyote = COYOTE_TICKS;
        self.jump_buffer = 0;
    }

    fn fall(&mut self) {
        self.surface = Surface::Air;
        self.aim = 0;
    }

    fn land(&mut self, surface: Surface, y: i32) {
        self.surface = surface;
        self.y = y;
        self.vy = 0;
    }

    fn step_onto_bridge(&mut self, world: &World, index: u8, y: i32) {
        self.land(Surface::Bridge(index), y);
        self.aim = 0;
        if world.bridges()[index as usize].real || self.crumbling == index {
            return;
        }
        // Only one fake crumbles at a time; an earlier one gives way at once.
        self.shatter();
        self.crumbling = index;
        self.crumble_ticks = CRUMBLE_TICKS;
    }

    fn shatter(&mut self) {
        if self.crumbling == NO_BRIDGE {
            return;
        }
        self.broken |= 1 << self.crumbling;
        if self.surface == Surface::Bridge(self.crumbling) {
            self.fall();
            self.coyote = 0;
        }
        self.crumbling = NO_BRIDGE;
    }
}

/// The unbroken bridges leaving one side of a ledge, ordered from highest to lowest.
struct Fork {
    bridges: [u8; MAX_FORK],
    count: usize,
    flattest: usize,
}

impl Fork {
    fn at(world: &World, state: &RoundState, star: u8, side: i8) -> Self {
        let mut fork = Self {
            bridges: [0; MAX_FORK],
            count: 0,
            flattest: 0,
        };
        for (index, bridge) in world.bridges().iter().enumerate() {
            let near = if side > 0 { bridge.a } else { bridge.b };
            if near != star || state.is_broken(index as u8) || fork.count == MAX_FORK {
                continue;
            }
            // All bridges on one side share a start point, so a smaller rise means a higher one.
            let mut slot = fork.count;
            while slot > 0
                && climb(world, fork.bridges[slot - 1], side) > climb(world, index as u8, side)
            {
                fork.bridges[slot] = fork.bridges[slot - 1];
                slot -= 1;
            }
            fork.bridges[slot] = index as u8;
            fork.count += 1;
        }
        for i in 1..fork.count {
            let best = climb(world, fork.bridges[fork.flattest], side).abs();
            if climb(world, fork.bridges[i], side).abs() < best {
                fork.flattest = i;
            }
        }
        fork
    }

    fn selected(&self, aim: i8) -> usize {
        (self.flattest as i32 + aim as i32).clamp(0, self.count as i32 - 1) as usize
    }
}

/// Slope when leaving the ledge toward `side`, scaled by `FP`; negative goes up.
fn climb(world: &World, bridge: u8, side: i8) -> i32 {
    let b = &world.bridges()[bridge as usize];
    let rise = (b.y2 - b.y1) * FP / ((b.x2 - b.x1) / FP);
    rise * side as i32
}

/// The ledge whose fork the runner is choosing at: the one underfoot, or the next one ahead.
fn fork_ahead(world: &World, state: &RoundState) -> Option<Fork> {
    let star = match state.surface {
        Surface::Air => return None,
        Surface::Star(star) => star,
        Surface::Bridge(index) => {
            let bridge = &world.bridges()[index as usize];
            if state.facing > 0 { bridge.b } else { bridge.a }
        }
    };
    Some(Fork::at(world, state, star, state.facing)).filter(|fork| fork.count > 0)
}

/// The bridge the runner will take at the next ledge edge if nothing changes.
pub fn selected_bridge(world: &World, state: &RoundState) -> Option<u8> {
    fork_ahead(world, state).map(|fork| fork.bridges[fork.selected(state.aim)])
}

/// Advances one runner by one tick (1/60 s).
pub fn step(world: &World, state: &mut RoundState, input: u8) {
    if state.is_over() {
        return;
    }
    let pressed = input & !state.prev_input;
    state.prev_input = input;
    let direction = (input & INPUT_RIGHT != 0) as i32 - (input & INPUT_LEFT != 0) as i32;

    choose_bridge(world, state, direction, pressed);
    jump(state, pressed);
    accelerate(state, direction);
    move_runner(world, state);

    if state.crumbling != NO_BRIDGE {
        state.crumble_ticks -= 1;
        if state.crumble_ticks == 0 {
            state.shatter();
        }
    }
    if state.y > KILL_Y {
        state.place_at_start(world);
        state.respawns = state.respawns.saturating_add(1);
    }

    state.tick += 1;
    if at_exit(world, state) {
        state.exited = true;
        state.exit_tick = state.tick;
    } else if state.tick >= world.max_ticks {
        state.timed_out = true;
    }
}

fn choose_bridge(world: &World, state: &mut RoundState, direction: i32, pressed: u8) {
    if direction != 0 && direction as i8 != state.facing {
        state.facing = direction as i8;
        state.aim = 0;
    }
    let nudge = (pressed & INPUT_DOWN != 0) as i32 - (pressed & INPUT_UP != 0) as i32;
    if nudge != 0
        && let Some(fork) = fork_ahead(world, state)
    {
        let next = (fork.selected(state.aim) as i32 + nudge).clamp(0, fork.count as i32 - 1);
        state.aim = (next - fork.flattest as i32) as i8;
    }
}

fn jump(state: &mut RoundState, pressed: u8) {
    state.jump_buffer = if pressed & INPUT_JUMP != 0 {
        JUMP_BUFFER_TICKS
    } else {
        state.jump_buffer.saturating_sub(1)
    };
    state.coyote = if state.surface == Surface::Air {
        state.coyote.saturating_sub(1)
    } else {
        COYOTE_TICKS
    };
    // There is nothing solid to push off from once a fake starts to crumble.
    let crumbling = state.surface == Surface::Bridge(state.crumbling);
    if state.jump_buffer > 0 && state.coyote > 0 && !crumbling {
        state.fall();
        state.vy = JUMP_VEL;
        state.coyote = 0;
        state.jump_buffer = 0;
    }
}

fn accelerate(state: &mut RoundState, direction: i32) {
    let (accel, drag) = if state.surface == Surface::Air {
        (AIR_ACCEL, AIR_DRAG)
    } else {
        (GROUND_ACCEL, GROUND_FRICTION)
    };
    if direction != 0 {
        let turning = state.vx.signum() == -direction && state.surface != Surface::Air;
        let push = if turning { accel * 2 } else { accel };
        state.vx = (state.vx + direction * push).clamp(-MAX_RUN_SPEED, MAX_RUN_SPEED);
    } else {
        state.vx -= state.vx.clamp(-drag, drag);
    }
}

fn move_runner(world: &World, state: &mut RoundState) {
    let dx = match state.surface {
        Surface::Bridge(index) => state.vx * world.bridges()[index as usize].cos / FP,
        _ => state.vx,
    };
    let prev_x = state.x;
    state.x = (prev_x + dx).clamp(RUNNER_HALF_W, WORLD_WIDTH - RUNNER_HALF_W);
    if state.x != prev_x + dx {
        state.vx = 0;
    }

    match state.surface {
        Surface::Star(star) => walk_on_star(world, state, star),
        Surface::Bridge(index) => walk_on_bridge(world, state, index),
        Surface::Air => fly(world, state, prev_x),
    }
}

fn walk_on_star(world: &World, state: &mut RoundState, star: u8) {
    let offset = state.x - world.stars[star as usize].x * FP;
    if offset.abs() <= STAR_LEDGE_HALF_W {
        return;
    }
    let side = offset.signum() as i8;
    let fork = Fork::at(world, state, star, side);
    if fork.count == 0 {
        state.fall();
        return;
    }
    // The aim only counts for the side the runner is facing.
    let aim = if side == state.facing { state.aim } else { 0 };
    let index = fork.bridges[fork.selected(aim)];
    let y = world.bridges()[index as usize].y_at(state.x);
    state.step_onto_bridge(world, index, y);
}

fn walk_on_bridge(world: &World, state: &mut RoundState, index: u8) {
    let bridge = &world.bridges()[index as usize];
    if state.x < bridge.x1 {
        state.land(Surface::Star(bridge.a), bridge.y1);
    } else if state.x > bridge.x2 {
        state.land(Surface::Star(bridge.b), bridge.y2);
    } else {
        state.y = bridge.y_at(state.x);
    }
}

fn fly(world: &World, state: &mut RoundState, prev_x: i32) {
    state.vy = (state.vy + GRAVITY).min(MAX_FALL_SPEED);
    let prev_y = state.y;
    let next_y = prev_y + state.vy;
    state.y = next_y;
    // Ledges and bridges are one-way: they only catch a falling runner.
    if state.vy < 0 {
        return;
    }

    let mut best: Option<(Surface, i32)> = None;
    for (index, star) in world.stars.iter().enumerate() {
        let y = star.y * FP;
        if y >= prev_y - LAND_EPS
            && y <= next_y
            && (state.x - star.x * FP).abs() <= STAR_LEDGE_HALF_W
            && best.is_none_or(|(_, top)| y < top)
        {
            best = Some((Surface::Star(index as u8), y));
        }
    }
    for (index, bridge) in world.bridges().iter().enumerate() {
        if state.x < bridge.x1 || state.x > bridge.x2 || state.is_broken(index as u8) {
            continue;
        }
        let y = bridge.y_at(state.x);
        if y <= next_y
            && prev_y <= bridge.y_at(prev_x.clamp(bridge.x1, bridge.x2)) + LAND_EPS
            && best.is_none_or(|(_, top)| y < top)
        {
            best = Some((Surface::Bridge(index as u8), y));
        }
    }
    match best {
        Some((Surface::Bridge(index), y)) => state.step_onto_bridge(world, index, y),
        Some((surface, y)) => state.land(surface, y),
        None => {}
    }
}

fn at_exit(world: &World, state: &RoundState) -> bool {
    let exit = world.stars[world.exit as usize];
    let below = state.y - RUNNER_HEIGHT / 2 - exit.y * FP;
    (state.x - exit.x * FP).abs() <= EXIT_HALF_W
        && (-EXIT_HEIGHT_ABOVE..=EXIT_DEPTH_BELOW).contains(&below)
}

/// Replays an input log from the start of the round.
pub fn replay(world: &World, inputs: &[u8]) -> RoundState {
    let mut state = RoundState::new(world);
    for &input in inputs {
        step(world, &mut state, input);
    }
    state
}

/// Exact `floor(sqrt(n))` without floats.
pub const fn isqrt_u64(n: u64) -> u64 {
    if n < 2 {
        return n;
    }
    let mut bit: u64 = 1 << 62;
    while bit > n {
        bit >>= 2;
    }
    let (mut rem, mut res) = (n, 0);
    while bit != 0 {
        if rem >= res + bit {
            rem -= res + bit;
            res = (res >> 1) + bit;
        } else {
            res >>= 1;
        }
        bit >>= 2;
    }
    res
}
