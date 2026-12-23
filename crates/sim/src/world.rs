use crate::drawing::{Drawing, MAX_DRAWN};
use crate::map::{MAX_REAL, STAR_COUNT, Star, StarMap};
use crate::physics::{FP, ROUND_TICKS, STAR_LEDGE_HALF_W, isqrt_u64};
use crate::score::MAX_PLAYERS;

/// Broken bridges are tracked in a `u64`, and 8 real + 6 x 8 drawn bridges always fit.
pub const MAX_BRIDGES: usize = MAX_REAL + MAX_PLAYERS * MAX_DRAWN;
const _: () = assert!(MAX_BRIDGES <= 64);

/// A bridge between two ledges, with geometry precomputed because replays pay per instruction.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Bridge {
    /// Left and right star.
    pub a: u8,
    pub b: u8,
    pub real: bool,
    /// Bitmask of the seats that drew this bridge.
    pub owners: u8,
    pub x1: i32,
    pub y1: i32,
    pub x2: i32,
    pub y2: i32,
    /// Horizontal share of movement along the slope, scaled by `FP`.
    pub cos: i32,
}

impl Bridge {
    fn new(stars: &[Star; STAR_COUNT], (a, b): (u8, u8), real: bool) -> Self {
        let (left, right) = (stars[a as usize], stars[b as usize]);
        let (x1, y1) = (left.x * FP + STAR_LEDGE_HALF_W, left.y * FP);
        let (x2, y2) = (right.x * FP - STAR_LEDGE_HALF_W, right.y * FP);
        let (dx, dy) = ((x2 - x1) as i64, (y2 - y1) as i64);
        let len = isqrt_u64((dx * dx + dy * dy) as u64) as i64;
        Self {
            a,
            b,
            real,
            owners: 0,
            x1,
            y1,
            x2,
            y2,
            cos: ((dx * FP as i64) / len) as i32,
        }
    }

    /// Surface height at `x`.
    #[inline]
    pub fn y_at(&self, x: i32) -> i32 {
        let rise = (self.y2 - self.y1) as i64 * (x - self.x1) as i64;
        self.y1 + (rise / (self.x2 - self.x1) as i64) as i32
    }
}

/// Everything a run is played on: the stars plus every bridge laid on top of each other.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct World {
    pub stars: [Star; STAR_COUNT],
    pub start: u8,
    pub exit: u8,
    pub max_ticks: u32,
    bridges: [Bridge; MAX_BRIDGES],
    bridge_count: u8,
}

impl World {
    /// Overlays the real constellation and all revealed drawings.
    ///
    /// Real bridges are present even when nobody drew them, so every round can be finished.
    /// `drawings[seat]` is `None` for a player who did not seal or reveal in time.
    pub fn new(map: &StarMap, drawings: &[Option<Drawing>]) -> Self {
        let mut world = Self {
            stars: map.stars,
            start: map.start,
            exit: map.exit,
            max_ticks: ROUND_TICKS,
            bridges: [Bridge::default(); MAX_BRIDGES],
            bridge_count: 0,
        };
        for &edge in map.real() {
            world.add(edge, true);
        }
        for (seat, drawing) in drawings.iter().enumerate().take(MAX_PLAYERS) {
            for &edge in drawing.iter().flat_map(|d| d.edges()) {
                let index = world.find(edge).unwrap_or_else(|| world.add(edge, false));
                world.bridges[index].owners |= 1 << seat;
            }
        }
        // Order must not reveal which bridges are real.
        let count = world.bridge_count as usize;
        world.bridges[..count].sort_unstable_by_key(|b| (b.a, b.b));
        world
    }

    fn find(&self, (a, b): (u8, u8)) -> Option<usize> {
        self.bridges().iter().position(|x| x.a == a && x.b == b)
    }

    fn add(&mut self, edge: (u8, u8), real: bool) -> usize {
        let index = self.bridge_count as usize;
        self.bridges[index] = Bridge::new(&self.stars, edge, real);
        self.bridge_count += 1;
        index
    }

    #[inline]
    pub fn bridges(&self) -> &[Bridge] {
        &self.bridges[..self.bridge_count as usize]
    }
}
