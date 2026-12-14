use crate::hash::StateHasher;

/// Fixed-point subpixels per world pixel (Q24.8).
pub const FP: i32 = 256;

/// Simulation tick rate (ticks per second).
pub const TICK_RATE: u32 = 60;

/// Default round duration in ticks (25 seconds = 1,500 ticks at 60 ticks/s,
/// keeping a full round replay within the Soroban transaction budget).
pub const DEFAULT_MAX_TICKS: u32 = 25 * TICK_RATE;

/// World dimensions in integer world pixels.
pub const WORLD_WIDTH_PX: i32 = 1280;
pub const WORLD_HEIGHT_PX: i32 = 720;

/// World dimensions in fixed-point subpixels.
pub const WORLD_WIDTH: i32 = WORLD_WIDTH_PX * FP;
pub const WORLD_HEIGHT: i32 = WORLD_HEIGHT_PX * FP;

/// Y threshold (subpixels) below which a falling runner respawns at the start star.
pub const KILL_Y: i32 = 760 * FP;

/// Half-width of a star's silver landing ledge (world pixels / subpixels).
pub const STAR_LEDGE_HALF_W_PX: i32 = 46;
pub const STAR_LEDGE_HALF_W: i32 = STAR_LEDGE_HALF_W_PX * FP;

/// Runner hitbox dimensions (world pixels / subpixels).
pub const RUNNER_HALF_W_PX: i32 = 14;
pub const RUNNER_HALF_W: i32 = RUNNER_HALF_W_PX * FP;
pub const RUNNER_HEIGHT_PX: i32 = 36;
pub const RUNNER_HEIGHT: i32 = RUNNER_HEIGHT_PX * FP;

/// Exit portal hitbox bounds relative to the exit star ledge center.
pub const EXIT_HALF_W: i32 = 34 * FP;
pub const EXIT_HEIGHT_ABOVE: i32 = 76 * FP;
pub const EXIT_DEPTH_BELOW: i32 = 12 * FP;

/// Horizontal movement tuning (subpixels/tick and subpixels/tick^2).
pub const MAX_RUN_SPEED: i32 = 5 * FP; // 5.0 px/tick = 300 px/s
pub const GROUND_ACCEL: i32 = FP; // 1.0 px/tick^2
pub const GROUND_FRICTION: i32 = FP; // 1.0 px/tick^2
pub const AIR_ACCEL: i32 = 192; // 0.75 px/tick^2
pub const AIR_DRAG: i32 = 32; // 0.125 px/tick^2

/// Vertical physics tuning (Y increases downward).
pub const GRAVITY: i32 = 154; // ~0.60 px/tick^2
pub const MAX_FALL_SPEED: i32 = 14 * FP; // 14.0 px/tick
pub const JUMP_VEL: i32 = -12 * FP; // -12.0 px/tick (~120 px jump height)

/// Responsiveness helpers (integer tick counters).
pub const COYOTE_TICKS: u8 = 5;
pub const JUMP_BUFFER_TICKS: u8 = 5;

/// Surface landing / slope transition tolerances (subpixels).
const LAND_EPS: i32 = 4 * FP;
const CONNECT_EPS: i32 = 12 * FP;
const STEP_TOLERANCE: i32 = 20 * FP;
const MAX_SLOPE_STEP: i32 = 28 * FP;

/// Input bitflags for a single simulation tick.
pub const INPUT_LEFT: u8 = 1 << 0;
pub const INPUT_RIGHT: u8 = 1 << 1;
pub const INPUT_JUMP: u8 = 1 << 2;

/// Fixed capacities for allocation-free `no_std` simulation.
pub const MAX_STARS: usize = 32;
pub const MAX_BRIDGES: usize = 64;

/// A star platform in integer world pixel coordinates.
/// The silver ledge spans `[x - STAR_LEDGE_HALF_W_PX, x + STAR_LEDGE_HALF_W_PX]` at top `y`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Star {
    pub x: i32,
    pub y: i32,
}

impl Star {
    pub const ZERO: Self = Self { x: 0, y: 0 };

    pub const fn new(x: i32, y: i32) -> Self {
        Self { x, y }
    }
}

/// A bridge joining two stars by index. Real bridges support runners; fake bridges break on contact.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Bridge {
    pub from: u8,
    pub to: u8,
    pub is_real: bool,
}

impl Bridge {
    pub const ZERO: Self = Self {
        from: 0,
        to: 0,
        is_real: false,
    };

    pub const fn new(from: u8, to: u8, is_real: bool) -> Self {
        Self { from, to, is_real }
    }
}

/// Immutable round world definition.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct World {
    pub stars: [Star; MAX_STARS],
    pub star_count: u8,
    pub bridges: [Bridge; MAX_BRIDGES],
    pub bridge_count: u8,
    pub start_star: u8,
    pub exit_star: u8,
    pub max_ticks: u32,
}

impl World {
    pub fn new(
        stars: &[Star],
        bridges: &[Bridge],
        start_star: u8,
        exit_star: u8,
        max_ticks: u32,
    ) -> Self {
        assert!(stars.len() <= MAX_STARS, "too many stars");
        assert!(bridges.len() <= MAX_BRIDGES, "too many bridges");
        assert!((start_star as usize) < stars.len(), "invalid start_star");
        assert!((exit_star as usize) < stars.len(), "invalid exit_star");

        let mut star_arr = [Star::ZERO; MAX_STARS];
        let mut i = 0;
        while i < stars.len() {
            star_arr[i] = stars[i];
            i += 1;
        }

        let mut bridge_arr = [Bridge::ZERO; MAX_BRIDGES];
        let mut j = 0;
        while j < bridges.len() {
            let b = bridges[j];
            assert!((b.from as usize) < stars.len(), "invalid bridge.from");
            assert!((b.to as usize) < stars.len(), "invalid bridge.to");
            assert!(b.from != b.to, "self-loop bridge");
            bridge_arr[j] = b;
            j += 1;
        }

        Self {
            stars: star_arr,
            star_count: stars.len() as u8,
            bridges: bridge_arr,
            bridge_count: bridges.len() as u8,
            start_star,
            exit_star,
            max_ticks,
        }
    }

    #[inline]
    pub fn stars(&self) -> &[Star] {
        &self.stars[..self.star_count as usize]
    }

    #[inline]
    pub fn bridges(&self) -> &[Bridge] {
        &self.bridges[..self.bridge_count as usize]
    }

    /// Returns bridge endpoints `(x1, y1, x2, y2)` in subpixels ordered with `x1 <= x2`.
    /// When stars are far enough apart horizontally, the bridge attaches flush to the facing
    /// edges of their silver star ledges; otherwise it connects star centers directly.
    #[inline]
    pub fn bridge_segment_fp(&self, bridge_idx: u8) -> (i32, i32, i32, i32) {
        let b = self.bridges[bridge_idx as usize];
        let sa = self.stars[b.from as usize];
        let sb = self.stars[b.to as usize];

        let (left, right) = if sa.x < sb.x || (sa.x == sb.x && sa.y <= sb.y) {
            (sa, sb)
        } else {
            (sb, sa)
        };

        let lx = left.x * FP;
        let ly = left.y * FP;
        let rx = right.x * FP;
        let ry = right.y * FP;

        if rx - lx > 2 * STAR_LEDGE_HALF_W {
            (lx + STAR_LEDGE_HALF_W, ly, rx - STAR_LEDGE_HALF_W, ry)
        } else {
            (lx, ly, rx, ry)
        }
    }

    /// Checks whether a path of real bridges exists from `start_star` to `exit_star`.
    pub fn has_real_path(&self) -> bool {
        let n = self.star_count as usize;
        if n == 0 {
            return false;
        }
        let mut visited = [false; MAX_STARS];
        let mut queue = [0u8; MAX_STARS];
        let mut head = 0usize;
        let mut tail = 0usize;

        visited[self.start_star as usize] = true;
        queue[tail] = self.start_star;
        tail += 1;

        while head < tail {
            let cur = queue[head];
            head += 1;
            if cur == self.exit_star {
                return true;
            }
            let mut i = 0;
            while i < self.bridge_count as usize {
                let b = self.bridges[i];
                if b.is_real {
                    let next = if b.from == cur {
                        Some(b.to)
                    } else if b.to == cur {
                        Some(b.from)
                    } else {
                        None
                    };
                    if let Some(nxt) = next
                        && !visited[nxt as usize]
                    {
                        visited[nxt as usize] = true;
                        queue[tail] = nxt;
                        tail += 1;
                    }
                }
                i += 1;
            }
        }
        false
    }
}

/// Which surface the runner is currently standing on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GroundSurface {
    None,
    Star(u8),
    Bridge(u8),
}

/// Complete deterministic state for a single-player round.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RoundState {
    pub tick: u32,
    /// Runner foot-center X in fixed-point subpixels.
    pub x: i32,
    /// Runner feet Y in fixed-point subpixels (increases downward).
    pub y: i32,
    /// Horizontal velocity in subpixels/tick.
    pub vx: i32,
    /// Vertical velocity in subpixels/tick.
    pub vy: i32,
    pub on_ground: bool,
    pub ground_surface: GroundSurface,
    /// Facing direction: `-1` (left) or `1` (right).
    pub facing: i8,
    pub coyote_ticks: u8,
    pub jump_buffer: u8,
    pub prev_jump: bool,
    /// Bitmask of fake bridges broken so far (bit `i` = bridge `i`).
    pub broken_bridges: u64,
    /// Bitmask of bridges broken on this exact tick (for visual shard bursts).
    pub just_broken_bridges: u64,
    pub fakes_triggered: u16,
    pub respawn_count: u16,
    pub exited: bool,
    pub exit_tick: u32,
    pub timed_out: bool,
}

impl RoundState {
    /// Creates the initial state for a round, spawning the runner on `world.start_star`.
    pub fn new(world: &World) -> Self {
        let start = world.stars[world.start_star as usize];
        Self {
            tick: 0,
            x: start.x * FP,
            y: start.y * FP,
            vx: 0,
            vy: 0,
            on_ground: true,
            ground_surface: GroundSurface::Star(world.start_star),
            facing: 1,
            coyote_ticks: COYOTE_TICKS,
            jump_buffer: 0,
            prev_jump: false,
            broken_bridges: 0,
            just_broken_bridges: 0,
            fakes_triggered: 0,
            respawn_count: 0,
            exited: false,
            exit_tick: 0,
            timed_out: false,
        }
    }

    #[inline]
    pub fn is_bridge_broken(&self, bridge_idx: u8) -> bool {
        (self.broken_bridges & (1u64 << bridge_idx)) != 0
    }

    /// Computes a deterministic 64-bit hash over the complete simulation state.
    pub fn hash(&self) -> u64 {
        state_hash(self)
    }
}

/// Computes a deterministic 64-bit hash of `state`.
pub fn state_hash(state: &RoundState) -> u64 {
    let mut h = StateHasher::new();
    h.write_u32(state.tick);
    h.write_i32(state.x);
    h.write_i32(state.y);
    h.write_i32(state.vx);
    h.write_i32(state.vy);
    h.write_bool(state.on_ground);
    match state.ground_surface {
        GroundSurface::None => {
            h.write_u8(0);
            h.write_u8(0);
        }
        GroundSurface::Star(s) => {
            h.write_u8(1);
            h.write_u8(s);
        }
        GroundSurface::Bridge(b) => {
            h.write_u8(2);
            h.write_u8(b);
        }
    }
    h.write_i8(state.facing);
    h.write_u8(state.coyote_ticks);
    h.write_u8(state.jump_buffer);
    h.write_bool(state.prev_jump);
    h.write_u64(state.broken_bridges);
    h.write_u64(state.just_broken_bridges);
    h.write_u32(state.fakes_triggered as u32);
    h.write_u32(state.respawn_count as u32);
    h.write_bool(state.exited);
    h.write_u32(state.exit_tick);
    h.write_bool(state.timed_out);
    h.finish()
}

/// Integer square root (`floor(sqrt(n))`), exact and float-free.
#[inline]
pub const fn isqrt_u64(n: u64) -> u64 {
    if n < 2 {
        return n;
    }
    // Bit-by-bit restoring algorithm (deterministic, constant upper bound of 32 iterations).
    let mut bit: u64 = 1u64 << 62;
    while bit > n {
        bit >>= 2;
    }
    let mut rem = n;
    let mut res = 0u64;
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

/// Linearly interpolates bridge Y at `x` in subpixels (requires `x1 < x2`).
#[inline]
const fn bridge_y_at(x1: i32, y1: i32, x2: i32, y2: i32, x: i32) -> i32 {
    if x2 == x1 {
        return if y1 < y2 { y1 } else { y2 };
    }
    let dy = (y2 - y1) as i64;
    let dx = (x2 - x1) as i64;
    let offset = (x - x1) as i64;
    y1 + ((dy * offset) / dx) as i32
}

/// Candidate surface during collision/support resolution.
#[derive(Clone, Copy)]
struct SurfaceCandidate {
    surface: GroundSurface,
    y: i32,
    /// Used when grounded to pick the smoothest transition (smallest `|y - prev_y|`).
    dist: i32,
}

/// Advances the simulation by a single tick (`1/60 s`) given `input` bitflags.
pub fn step(world: &World, state: &RoundState, input: u8) -> RoundState {
    if state.exited || state.timed_out {
        let mut frozen = *state;
        frozen.just_broken_bridges = 0;
        return frozen;
    }

    let mut next = *state;
    next.just_broken_bridges = 0;

    if world.max_ticks > 0 && next.tick >= world.max_ticks {
        next.timed_out = true;
        return next;
    }

    // 1. Decode input flags.
    let left = (input & INPUT_LEFT) != 0;
    let right = (input & INPUT_RIGHT) != 0;
    let jump = (input & INPUT_JUMP) != 0;
    let jump_just_pressed = jump && !next.prev_jump;
    next.prev_jump = jump;

    let move_dir: i32 = (right as i32) - (left as i32);
    if move_dir != 0 {
        next.facing = move_dir as i8;
    }

    // 2. Jump buffer and coyote timers.
    if jump_just_pressed {
        next.jump_buffer = JUMP_BUFFER_TICKS;
    } else {
        next.jump_buffer = next.jump_buffer.saturating_sub(1);
    }

    if next.on_ground {
        next.coyote_ticks = COYOTE_TICKS;
    } else {
        next.coyote_ticks = next.coyote_ticks.saturating_sub(1);
    }

    // 3. Execute jump if buffered and eligible.
    if next.jump_buffer > 0 && next.coyote_ticks > 0 {
        next.vy = JUMP_VEL;
        next.on_ground = false;
        next.ground_surface = GroundSurface::None;
        next.coyote_ticks = 0;
        next.jump_buffer = 0;
    }

    // 4. Horizontal acceleration / friction.
    let accel = if next.on_ground {
        GROUND_ACCEL
    } else {
        AIR_ACCEL
    };
    let decel = if next.on_ground {
        GROUND_FRICTION
    } else {
        AIR_DRAG
    };

    if move_dir < 0 {
        let step_a = if next.on_ground && next.vx > 0 {
            accel * 2
        } else {
            accel
        };
        next.vx = (next.vx - step_a).max(-MAX_RUN_SPEED);
    } else if move_dir > 0 {
        let step_a = if next.on_ground && next.vx < 0 {
            accel * 2
        } else {
            accel
        };
        next.vx = (next.vx + step_a).min(MAX_RUN_SPEED);
    } else if next.vx > 0 {
        next.vx = (next.vx - decel).max(0);
    } else if next.vx < 0 {
        next.vx = (next.vx + decel).min(0);
    }

    // 5. Horizontal movement (projected along bridge slope if walking on an angled bridge).
    let prev_x = next.x;
    let prev_y = next.y;
    let was_on_ground = next.on_ground;
    let prev_surface = next.ground_surface;

    let dx_move = if was_on_ground {
        match prev_surface {
            GroundSurface::Bridge(b_idx) => {
                let (x1, y1, x2, y2) = world.bridge_segment_fp(b_idx);
                let bdx = (x2 - x1) as i64;
                let bdy = (y2 - y1) as i64;
                let len = isqrt_u64((bdx * bdx + bdy * bdy) as u64) as i64;
                if len > 0 && bdx > 0 {
                    let scaled = ((next.vx as i64) * bdx) / len;
                    if next.vx != 0 && scaled == 0 {
                        next.vx.signum()
                    } else {
                        scaled as i32
                    }
                } else {
                    next.vx
                }
            }
            _ => next.vx,
        }
    } else {
        next.vx
    };

    let unclamped_x = prev_x + dx_move;
    let next_x = unclamped_x.clamp(RUNNER_HALF_W, WORLD_WIDTH - RUNNER_HALF_W);
    if next_x != unclamped_x {
        next.vx = 0;
    }
    next.x = next_x;

    // 6. Vertical motion and surface support/landing resolution.
    if was_on_ground {
        resolve_grounded_step(world, &mut next, prev_x, prev_y, prev_surface);
    } else {
        next.vy = (next.vy + GRAVITY).min(MAX_FALL_SPEED);
        let next_y = prev_y + next.vy;
        resolve_airborne_step(world, &mut next, prev_x, prev_y, next_y);
    }

    // 7. Fall / respawn check.
    if next.y > KILL_Y {
        let start = world.stars[world.start_star as usize];
        next.x = start.x * FP;
        next.y = start.y * FP;
        next.vx = 0;
        next.vy = 0;
        next.on_ground = true;
        next.ground_surface = GroundSurface::Star(world.start_star);
        next.facing = 1;
        next.coyote_ticks = COYOTE_TICKS;
        next.jump_buffer = 0;
        next.respawn_count = next.respawn_count.saturating_add(1);
    }

    // 8. Advance tick and check exit / timeout.
    next.tick += 1;

    let exit_star = world.stars[world.exit_star as usize];
    let ex = exit_star.x * FP;
    let ey = exit_star.y * FP;
    let runner_cy = next.y - RUNNER_HEIGHT / 2;
    if (next.x - ex).abs() <= EXIT_HALF_W
        && runner_cy >= ey - EXIT_HEIGHT_ABOVE
        && runner_cy <= ey + EXIT_DEPTH_BELOW
    {
        next.exited = true;
        next.exit_tick = next.tick;
    } else if world.max_ticks > 0 && next.tick >= world.max_ticks {
        next.timed_out = true;
    }

    next
}

fn resolve_grounded_step(
    world: &World,
    next: &mut RoundState,
    prev_x: i32,
    prev_y: i32,
    prev_surface: GroundSurface,
) {
    let nx = next.x;

    // Case 1: Stay on the same star ledge if still horizontally within it.
    if let GroundSurface::Star(s_idx) = prev_surface {
        let s = world.stars[s_idx as usize];
        let sx = s.x * FP;
        let sy = s.y * FP;
        if nx >= sx - STAR_LEDGE_HALF_W && nx <= sx + STAR_LEDGE_HALF_W {
            next.y = sy;
            next.vy = 0;
            next.on_ground = true;
            next.ground_surface = GroundSurface::Star(s_idx);
            return;
        }
    }

    // Case 2: Continue along the same unbroken bridge if still within its X span.
    if let GroundSurface::Bridge(b_idx) = prev_surface
        && !next.is_bridge_broken(b_idx)
    {
        let (x1, y1, x2, y2) = world.bridge_segment_fp(b_idx);
        if x2 > x1 && nx >= x1 && nx <= x2 {
            let target_y = bridge_y_at(x1, y1, x2, y2, nx);
            apply_bridge_contact(world, next, b_idx, target_y, prev_y);
            return;
        }
    }

    // Case 3: Transitioned past the edge of `prev_surface`. Look for a connected star or bridge.
    let mut best: Option<SurfaceCandidate> = None;

    // Check star ledges first.
    let mut s_idx = 0u8;
    while (s_idx as usize) < world.star_count as usize {
        let s = world.stars[s_idx as usize];
        let sx = s.x * FP;
        let sy = s.y * FP;
        if nx >= sx - STAR_LEDGE_HALF_W && nx <= sx + STAR_LEDGE_HALF_W {
            let dist = (sy - prev_y).abs();
            if dist <= STEP_TOLERANCE {
                let cand = SurfaceCandidate {
                    surface: GroundSurface::Star(s_idx),
                    y: sy,
                    dist,
                };
                if is_better_grounded_candidate(cand, best) {
                    best = Some(cand);
                }
            }
        }
        s_idx += 1;
    }

    // Check unbroken bridges.
    let mut b_idx = 0u8;
    while (b_idx as usize) < world.bridge_count as usize {
        if !next.is_bridge_broken(b_idx) {
            let (x1, y1, x2, y2) = world.bridge_segment_fp(b_idx);
            if x2 > x1 && nx >= x1 && nx <= x2 {
                let clamped_prev = prev_x.clamp(x1, x2);
                let y_at_prev = bridge_y_at(x1, y1, x2, y2, clamped_prev);
                let y_at_next = bridge_y_at(x1, y1, x2, y2, nx);
                if (y_at_prev - prev_y).abs() <= CONNECT_EPS
                    && (y_at_next - prev_y).abs() <= MAX_SLOPE_STEP
                {
                    let cand = SurfaceCandidate {
                        surface: GroundSurface::Bridge(b_idx),
                        y: y_at_next,
                        dist: (y_at_next - prev_y).abs(),
                    };
                    if is_better_grounded_candidate(cand, best) {
                        best = Some(cand);
                    }
                }
            }
        }
        b_idx += 1;
    }

    match best {
        Some(cand) => match cand.surface {
            GroundSurface::Star(s_idx) => {
                next.y = cand.y;
                next.vy = 0;
                next.on_ground = true;
                next.ground_surface = GroundSurface::Star(s_idx);
            }
            GroundSurface::Bridge(b_idx) => {
                apply_bridge_contact(world, next, b_idx, cand.y, prev_y);
            }
            GroundSurface::None => unreachable!(),
        },
        None => {
            // Walked off the edge into open air.
            next.on_ground = false;
            next.ground_surface = GroundSurface::None;
            next.vy = GRAVITY;
            next.y = prev_y + next.vy;
        }
    }
}

fn resolve_airborne_step(
    world: &World,
    next: &mut RoundState,
    prev_x: i32,
    prev_y: i32,
    next_y: i32,
) {
    // One-way platforms: never collide while moving upward.
    if next.vy < 0 {
        next.y = next_y;
        next.on_ground = false;
        next.ground_surface = GroundSurface::None;
        return;
    }

    let nx = next.x;
    let mut best: Option<SurfaceCandidate> = None;

    // Check star ledges.
    let mut s_idx = 0u8;
    while (s_idx as usize) < world.star_count as usize {
        let s = world.stars[s_idx as usize];
        let sx = s.x * FP;
        let sy = s.y * FP;
        if nx >= sx - STAR_LEDGE_HALF_W
            && nx <= sx + STAR_LEDGE_HALF_W
            && prev_y <= sy + LAND_EPS
            && next_y >= sy
        {
            let cand = SurfaceCandidate {
                surface: GroundSurface::Star(s_idx),
                y: sy,
                dist: 0,
            };
            if is_better_air_candidate(cand, best) {
                best = Some(cand);
            }
        }
        s_idx += 1;
    }

    // Check unbroken bridges.
    let mut b_idx = 0u8;
    while (b_idx as usize) < world.bridge_count as usize {
        if !next.is_bridge_broken(b_idx) {
            let (x1, y1, x2, y2) = world.bridge_segment_fp(b_idx);
            if x2 > x1 && nx >= x1 && nx <= x2 {
                let y_prev = bridge_y_at(x1, y1, x2, y2, prev_x.clamp(x1, x2));
                let y_next = bridge_y_at(x1, y1, x2, y2, nx);
                if prev_y <= y_prev + LAND_EPS && next_y >= y_next {
                    let cand = SurfaceCandidate {
                        surface: GroundSurface::Bridge(b_idx),
                        y: y_next,
                        dist: 0,
                    };
                    if is_better_air_candidate(cand, best) {
                        best = Some(cand);
                    }
                }
            }
        }
        b_idx += 1;
    }

    match best {
        Some(cand) => match cand.surface {
            GroundSurface::Star(s_idx) => {
                next.y = cand.y;
                next.vy = 0;
                next.on_ground = true;
                next.ground_surface = GroundSurface::Star(s_idx);
            }
            GroundSurface::Bridge(b_idx) => {
                if world.bridges[b_idx as usize].is_real {
                    next.y = cand.y;
                    next.vy = 0;
                    next.on_ground = true;
                    next.ground_surface = GroundSurface::Bridge(b_idx);
                } else {
                    break_fake_bridge(next, b_idx);
                    next.y = next_y;
                }
            }
            GroundSurface::None => unreachable!(),
        },
        None => {
            next.y = next_y;
            next.on_ground = false;
            next.ground_surface = GroundSurface::None;
        }
    }
}

#[inline]
fn apply_bridge_contact(
    world: &World,
    next: &mut RoundState,
    b_idx: u8,
    surface_y: i32,
    prev_y: i32,
) {
    if world.bridges[b_idx as usize].is_real {
        next.y = surface_y;
        next.vy = 0;
        next.on_ground = true;
        next.ground_surface = GroundSurface::Bridge(b_idx);
    } else {
        break_fake_bridge(next, b_idx);
        next.vy = GRAVITY;
        next.y = prev_y + next.vy;
    }
}

#[inline]
fn break_fake_bridge(next: &mut RoundState, b_idx: u8) {
    let bit = 1u64 << b_idx;
    next.broken_bridges |= bit;
    next.just_broken_bridges |= bit;
    next.fakes_triggered = next.fakes_triggered.saturating_add(1);
    next.on_ground = false;
    next.ground_surface = GroundSurface::None;
    // Prevent jumping off a fake bridge the tick after it shatters.
    next.coyote_ticks = 0;
}

/// Prefer closest height to `prev_y`; tie-break by Star before Bridge, then higher surface (smaller `y`).
#[inline]
fn is_better_grounded_candidate(cand: SurfaceCandidate, current: Option<SurfaceCandidate>) -> bool {
    let Some(cur) = current else {
        return true;
    };
    if cand.dist != cur.dist {
        return cand.dist < cur.dist;
    }
    let cand_is_star = matches!(cand.surface, GroundSurface::Star(_));
    let cur_is_star = matches!(cur.surface, GroundSurface::Star(_));
    if cand_is_star != cur_is_star {
        return cand_is_star;
    }
    cand.y < cur.y
}

/// When falling, land on the highest surface (smallest `y`); tie-break Star before Bridge.
#[inline]
fn is_better_air_candidate(cand: SurfaceCandidate, current: Option<SurfaceCandidate>) -> bool {
    let Some(cur) = current else {
        return true;
    };
    if cand.y != cur.y {
        return cand.y < cur.y;
    }
    let cand_is_star = matches!(cand.surface, GroundSurface::Star(_));
    let cur_is_star = matches!(cur.surface, GroundSurface::Star(_));
    cand_is_star && !cur_is_star
}

/// Replays a complete slice of per-tick inputs from the initial state of `world`.
pub fn replay(world: &World, inputs: &[u8]) -> RoundState {
    let mut state = RoundState::new(world);
    let mut i = 0;
    while i < inputs.len() {
        state = step(world, &state, inputs[i]);
        i += 1;
    }
    state
}
