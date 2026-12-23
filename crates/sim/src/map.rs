use crate::physics::{INPUT_RIGHT, RoundState, STAR_LEDGE_HALF_W_PX, step};
use crate::rng::Rng;
use crate::world::World;

pub const STAR_COUNT: usize = 20;
/// The real constellation has 6 to 8 edges.
pub const MIN_REAL: usize = 6;
pub const MAX_REAL: usize = 8;

/// Size of [`StarMap::to_bytes`].
pub const MAP_BYTES: usize = 4 * STAR_COUNT + 3 + 2 * MAX_REAL;

const COLUMNS: usize = 6;
/// First star index of each column, plus the end sentinel. Columns hold 3 or 4 stars.
const COL_START: [u8; COLUMNS + 1] = [0, 3, 7, 10, 14, 17, 20];
const COL_X0: i32 = 90;
const COL_STEP: i32 = 220;
const ROW_STEP: i32 = 150;
const JITTER_X: i32 = 16;
const JITTER_Y: i32 = 24;

/// Steepest bridge allowed, as `|dy| * 4 <= gap * SLOPE_NUM` (1.25 is about 51 degrees).
const SLOPE_NUM: i32 = 5;
const MAX_ATTEMPTS: u32 = 64;
/// How long the "hold one direction" check runs. Long enough to cross the whole sky.
const HOLD_CHECK_TICKS: u32 = 900;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Star {
    pub x: i32,
    pub y: i32,
}

/// One round's sky: star positions, start, exit and the real constellation.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct StarMap {
    pub stars: [Star; STAR_COUNT],
    pub start: u8,
    pub exit: u8,
    /// Real edges as `(left star, right star)`, sorted, with unused slots left as `(0, 0)`.
    pub real: [(u8, u8); MAX_REAL],
    pub real_count: u8,
}

pub fn column_of(star: u8) -> usize {
    let mut col = 0;
    while star >= COL_START[col + 1] {
        col += 1;
    }
    col
}

impl StarMap {
    /// Derives a round's map from a seed.
    ///
    /// The layout makes two guarantees by construction (both are also property-tested):
    /// ledges are too far apart to gain height by jumping, and the exit is never lower than the
    /// start, so the exit cannot be reached without bridges. Constellations that a runner could
    /// finish by holding one direction are rerolled.
    pub fn generate(seed: &[u8; 32]) -> Self {
        let mut rng = Rng::from_seed(seed);
        let mut map = Self::roll(&mut rng);
        for _ in 1..MAX_ATTEMPTS {
            if map.real_count as usize >= MIN_REAL && !map.holding_right_wins() {
                break;
            }
            map = Self::roll(&mut rng);
        }
        map
    }

    /// Compact form for contract storage, so replays do not pay to generate the map again.
    pub fn to_bytes(&self) -> [u8; MAP_BYTES] {
        let mut out = [0; MAP_BYTES];
        for (star, chunk) in self.stars.iter().zip(out.as_chunks_mut::<4>().0) {
            chunk[..2].copy_from_slice(&(star.x as u16).to_le_bytes());
            chunk[2..].copy_from_slice(&(star.y as u16).to_le_bytes());
        }
        let rest = &mut out[4 * STAR_COUNT..];
        rest[..3].copy_from_slice(&[self.start, self.exit, self.real_count]);
        for (edge, chunk) in self.real.iter().zip(rest[3..].as_chunks_mut::<2>().0) {
            *chunk = [edge.0, edge.1];
        }
        out
    }

    /// Reads a map written by [`Self::to_bytes`]. The bytes are trusted: only our own storage
    /// ever holds them.
    pub fn from_bytes(bytes: &[u8; MAP_BYTES]) -> Self {
        let mut map = Self {
            stars: [Star::default(); STAR_COUNT],
            start: bytes[4 * STAR_COUNT],
            exit: bytes[4 * STAR_COUNT + 1],
            real: [(0, 0); MAX_REAL],
            real_count: bytes[4 * STAR_COUNT + 2],
        };
        for (star, chunk) in map.stars.iter_mut().zip(bytes.as_chunks::<4>().0) {
            star.x = u16::from_le_bytes([chunk[0], chunk[1]]) as i32;
            star.y = u16::from_le_bytes([chunk[2], chunk[3]]) as i32;
        }
        let edges = bytes[4 * STAR_COUNT + 3..].as_chunks::<2>().0;
        for (edge, chunk) in map.real.iter_mut().zip(edges) {
            *edge = (chunk[0], chunk[1]);
        }
        map
    }

    fn roll(rng: &mut Rng) -> Self {
        let mut map = Self {
            stars: roll_stars(rng),
            start: 0,
            exit: 0,
            real: [(0, 0); MAX_REAL],
            real_count: 0,
        };

        // The start sits in the lower two rows, so at least one exit row is always above it.
        map.start = 1 + rng.below(2) as u8;
        let start_y = map.stars[map.start as usize].y;
        let mut exits = [0u8; 4];
        let mut exit_count = 0;
        for star in COL_START[COLUMNS - 1]..COL_START[COLUMNS] {
            if map.stars[star as usize].y <= start_y {
                exits[exit_count] = star;
                exit_count += 1;
            }
        }
        if exit_count == 0 {
            return map;
        }
        map.exit = exits[rng.below(exit_count as u32) as usize];

        // A five-edge route runs straight across; a seven-edge route doubles back once.
        let route_edges = if rng.chance(35) { 5 } else { 7 };
        let mut route = [0u8; MAX_REAL + 1];
        route[0] = map.start;
        if !map.extend_route(rng, &mut route, 1, route_edges) {
            map.real_count = 0;
            return map;
        }

        // Real dead ends: they hold you up, but lead nowhere.
        let target = (route_edges + 1).max(MIN_REAL + rng.below(3) as usize);
        for _ in 0..24 {
            if map.real_count as usize >= target.min(MAX_REAL) {
                break;
            }
            let from = route[1 + rng.below(route_edges as u32 - 1) as usize];
            let to = rng.below(STAR_COUNT as u32) as u8;
            let touched = route[..=route_edges].contains(&to) || map.touches(to);
            if !touched && map.is_legal_edge(from, to) && !map.crosses_real(from, to) {
                map.push_real(from, to);
            }
        }
        map.sort_real();
        map
    }

    /// Depth-first search for a non-crossing route of exactly `len` edges ending at the exit.
    fn extend_route(&mut self, rng: &mut Rng, route: &mut [u8], depth: usize, len: usize) -> bool {
        let here = route[depth - 1];
        if depth == len + 1 {
            return here == self.exit;
        }
        let offset = rng.below(STAR_COUNT as u32);
        for i in 0..STAR_COUNT as u32 {
            let next = ((offset + i) % STAR_COUNT as u32) as u8;
            let columns_left = COLUMNS - 1 - column_of(next);
            let edges_left = len - depth;
            if columns_left > edges_left
                || (next == self.exit) != (edges_left == 0)
                || route[..depth].contains(&next)
                || !self.is_legal_edge(here, next)
                || self.crosses_real(here, next)
            {
                continue;
            }
            route[depth] = next;
            self.push_real(here, next);
            if self.extend_route(rng, route, depth + 1, len) {
                return true;
            }
            self.real_count -= 1;
            self.real[self.real_count as usize] = (0, 0);
        }
        false
    }

    pub fn real(&self) -> &[(u8, u8)] {
        &self.real[..self.real_count as usize]
    }

    pub fn is_real(&self, a: u8, b: u8) -> bool {
        self.real().contains(&(a.min(b), a.max(b)))
    }

    /// Whether a bridge may join two stars: neighbouring columns only, and not too steep to run.
    pub fn is_legal_edge(&self, a: u8, b: u8) -> bool {
        let (a, b) = (a.min(b), a.max(b));
        if b as usize >= STAR_COUNT || column_of(b) != column_of(a) + 1 {
            return false;
        }
        let (left, right) = (self.stars[a as usize], self.stars[b as usize]);
        let gap = right.x - left.x - 2 * STAR_LEDGE_HALF_W_PX;
        (right.y - left.y).abs() * 4 <= gap * SLOPE_NUM
    }

    fn touches(&self, star: u8) -> bool {
        self.real().iter().any(|&(a, b)| a == star || b == star)
    }

    fn crosses_real(&self, a: u8, b: u8) -> bool {
        let (a, b) = (a.min(b), a.max(b));
        self.real()
            .iter()
            .any(|&(c, d)| column_of(a) == column_of(c) && ((a < c && b > d) || (a > c && b < d)))
    }

    fn push_real(&mut self, a: u8, b: u8) {
        self.real[self.real_count as usize] = (a.min(b), a.max(b));
        self.real_count += 1;
    }

    fn sort_real(&mut self) {
        let count = self.real_count as usize;
        self.real[..count].sort_unstable();
    }

    /// Holding Left just runs off the first column, so only Right needs checking.
    fn holding_right_wins(&self) -> bool {
        // Most bad maps fail this cheap test, which matters because the contract pays for it.
        if self.default_way_right() == self.exit {
            return true;
        }
        // The runner may still fall onto a lower ledge and carry on, so try it for real.
        let world = World::new(self, &[]);
        let mut state = RoundState::new(&world);
        while state.tick < HOLD_CHECK_TICKS && state.respawns == 0 && !state.exited {
            step(&world, &mut state, INPUT_RIGHT);
        }
        state.exited
    }

    /// Where the bridges lead someone who never picks one: at a fork the flattest is chosen.
    fn default_way_right(&self) -> u8 {
        let mut here = self.start;
        let steepness = |&(a, b): &(u8, u8)| {
            let (left, right) = (self.stars[a as usize], self.stars[b as usize]);
            (right.y - left.y).abs() * 256 / (right.x - left.x - 2 * STAR_LEDGE_HALF_W_PX)
        };
        while let Some(&(_, next)) = self
            .real()
            .iter()
            .filter(|edge| edge.0 == here)
            .min_by_key(|edge| steepness(edge))
        {
            here = next;
        }
        here
    }
}

fn roll_stars(rng: &mut Rng) -> [Star; STAR_COUNT] {
    let mut stars = [Star::default(); STAR_COUNT];
    for col in 0..COLUMNS {
        let rows = COL_START[col + 1] - COL_START[col];
        let top = if rows == 4 { 160 } else { 235 };
        for row in 0..rows {
            stars[(COL_START[col] + row) as usize] = Star {
                x: COL_X0 + COL_STEP * col as i32 + rng.jitter(JITTER_X),
                y: top + ROW_STEP * row as i32 + rng.jitter(JITTER_Y),
            };
        }
    }
    stars
}
