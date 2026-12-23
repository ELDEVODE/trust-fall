//! Bot players: how they draw from imperfect memory, and how they run on what they believe.
//!
//! Bots only ever act through the same drawings and input logs as humans, so their rounds can be
//! sealed and replayed on-chain exactly like anyone else's.

use sim::{
    Drawing, INPUT_DOWN, INPUT_JUMP, INPUT_LEFT, INPUT_RIGHT, INPUT_UP, MAX_DRAWN, Rng, RoundState,
    STAR_COUNT, StarMap, Surface, World, selected_bridge, step,
};

type Edge = (u8, u8);

/// How well a bot remembers and how daring it is, both in percent.
#[derive(Clone, Copy, Debug)]
pub struct Personality {
    pub memory: u32,
    pub mischief: u32,
}

/// What a bot believes about the sky after the flash.
#[derive(Clone, Debug, Default)]
pub struct Beliefs {
    real: Vec<Edge>,
    fake: Vec<Edge>,
}

impl Beliefs {
    /// Knows the whole constellation. Used to prove that every map can be finished.
    pub fn perfect(map: &StarMap) -> Self {
        Self {
            real: map.real().to_vec(),
            fake: Vec::new(),
        }
    }
}

/// Chance, in percent, that a forgotten bridge is remembered in the wrong place.
const MISREMEMBER: u32 = 60;

/// Watches the flash, forgets some of it, and draws the rest plus a few believable fakes.
pub fn draw(map: &StarMap, personality: Personality, rng: &mut Rng) -> (Drawing, Beliefs) {
    let mut beliefs = Beliefs::default();
    for &edge in map.real() {
        if rng.chance(personality.memory) {
            beliefs.real.push(edge);
            continue;
        }
        // Like people, bots often remember a line that was never there. They draw it in good
        // faith, and later trust it with their own feet.
        let wrong: Vec<Edge> = legal_edges(map)
            .filter(|&(a, b)| !map.is_real(a, b) && !beliefs.real.contains(&(a, b)))
            .filter(|&(a, b)| (a == edge.0) != (b == edge.1))
            .collect();
        if !wrong.is_empty() && rng.chance(MISREMEMBER) {
            beliefs
                .real
                .push(wrong[rng.below(wrong.len() as u32) as usize]);
        }
    }
    let mut edges = beliefs.real.clone();

    let mut decoys: Vec<Edge> = legal_edges(map)
        .filter(|&(a, b)| !map.is_real(a, b) && !beliefs.real.contains(&(a, b)))
        // A fake is only convincing if it hangs off the constellation.
        .filter(|&(a, b)| {
            map.real()
                .iter()
                .any(|&(c, d)| [c, d].contains(&a) || [c, d].contains(&b))
        })
        .collect();
    let mut wanted =
        1 + rng.chance(personality.mischief) as usize + rng.chance(personality.mischief) as usize;
    while wanted > 0 && !decoys.is_empty() {
        // With no free slot left, give up a real bridge to make room for a trap.
        if edges.len() == MAX_DRAWN {
            edges.swap_remove(rng.below(MAX_DRAWN as u32) as usize);
        }
        let decoy = decoys.swap_remove(rng.below(decoys.len() as u32) as usize);
        edges.push(decoy);
        beliefs.fake.push(decoy);
        wanted -= 1;
    }

    let drawing = Drawing::from_edges(map, &edges).expect("bots draw 1 to 8 legal bridges");
    (drawing, beliefs)
}

pub fn legal_edges(map: &StarMap) -> impl Iterator<Item = Edge> + '_ {
    (0..STAR_COUNT as u8)
        .flat_map(|a| (a + 1..STAR_COUNT as u8).map(move |b| (a, b)))
        .filter(|&(a, b)| map.is_legal_edge(a, b))
}

/// Plays a whole round and returns the input log.
pub fn run(world: &World, beliefs: &Beliefs, rng: &mut Rng) -> Vec<u8> {
    let mut state = RoundState::new(world);
    let mut runner = Runner::new(world, beliefs, rng);
    let mut log = Vec::with_capacity(world.max_ticks as usize);
    while !state.is_over() {
        let input = runner.next_input(&state);
        log.push(input);
        step(world, &mut state, input);
    }
    log
}

const BELIEVED: u32 = 10;
const UNSURE: u32 = 14;
const KNOWN_FAKE: u32 = 1_000;
const UNREACHABLE: u32 = u32::MAX;

struct Runner<'a> {
    world: &'a World,
    rng: &'a mut Rng,
    /// How much the bot dislikes each bridge.
    cost: Vec<u32>,
    /// Estimated cost from each star to the exit.
    distance: [u32; STAR_COUNT],
    planned_for: Option<u64>,
    pause: u32,
    last_star: Option<u8>,
}

impl<'a> Runner<'a> {
    fn new(world: &'a World, beliefs: &Beliefs, rng: &'a mut Rng) -> Self {
        let cost = world
            .bridges()
            .iter()
            .map(|bridge| {
                let edge = (bridge.a, bridge.b);
                if beliefs.fake.contains(&edge) {
                    KNOWN_FAKE
                } else if beliefs.real.contains(&edge) {
                    BELIEVED
                } else {
                    UNSURE + rng.below(40)
                }
            })
            .collect();
        let pause = 4 + rng.below(24);
        Self {
            world,
            rng,
            cost,
            distance: [UNREACHABLE; STAR_COUNT],
            planned_for: None,
            pause,
            last_star: None,
        }
    }

    fn next_input(&mut self, state: &RoundState) -> u8 {
        if self.planned_for != Some(state.broken) {
            self.plan(state.broken);
        }
        match state.surface {
            Surface::Star(star) => self.on_star(state, star),
            Surface::Bridge(index) => self.on_bridge(state, index),
            Surface::Air => self.in_air(state),
        }
    }

    /// Bellman-Ford from the exit over every bridge that has not broken yet.
    fn plan(&mut self, broken: u64) {
        self.planned_for = Some(broken);
        self.distance = [UNREACHABLE; STAR_COUNT];
        self.distance[self.world.exit as usize] = 0;
        for _ in 0..STAR_COUNT {
            for (index, bridge) in self.world.bridges().iter().enumerate() {
                if broken & (1 << index) != 0 {
                    continue;
                }
                let (a, b) = (bridge.a as usize, bridge.b as usize);
                let via_b = self.distance[b].saturating_add(self.cost[index]);
                let via_a = self.distance[a].saturating_add(self.cost[index]);
                self.distance[a] = self.distance[a].min(via_b);
                self.distance[b] = self.distance[b].min(via_a);
            }
        }
    }

    fn best_bridge(&self, state: &RoundState, star: u8) -> Option<u8> {
        self.world
            .bridges()
            .iter()
            .enumerate()
            .filter(|(index, b)| (b.a == star || b.b == star) && !state.is_broken(*index as u8))
            .map(|(index, b)| {
                let next = if b.a == star { b.b } else { b.a };
                (
                    self.distance[next as usize].saturating_add(self.cost[index]),
                    index as u8,
                )
            })
            .filter(|(total, _)| *total != UNREACHABLE)
            .min()
            .map(|(_, index)| index)
    }

    fn on_star(&mut self, state: &RoundState, star: u8) -> u8 {
        if star == self.world.exit {
            return toward(self.world.stars[star as usize].x, state);
        }
        let Some(target) = self.best_bridge(state, star) else {
            // Stranded: drop off and start over.
            return if star == self.world.start {
                0
            } else {
                INPUT_RIGHT
            };
        };
        if self.last_star != Some(star) {
            self.last_star = Some(star);
            // Think before trusting a bridge nobody remembers.
            if self.cost[target as usize] > BELIEVED {
                self.pause += 6 + self.rng.below(22);
            }
        }
        if self.pause > 0 {
            self.pause -= 1;
            return 0;
        }
        let bridge = &self.world.bridges()[target as usize];
        let (side, go) = if bridge.a == star {
            (1, INPUT_RIGHT)
        } else {
            (-1, INPUT_LEFT)
        };
        if state.facing != side {
            return go;
        }
        let selected = selected_bridge(self.world, state).expect("the target bridge is here");
        if selected == target {
            return go;
        }
        let far = |index: u8| {
            let b = &self.world.bridges()[index as usize];
            if side > 0 { b.y2 } else { b.y1 }
        };
        let nudge = if far(target) < far(selected) {
            INPUT_UP
        } else {
            INPUT_DOWN
        };
        // Up and Down count per press, so release between taps.
        if state.prev_input & nudge != 0 {
            0
        } else {
            nudge
        }
    }

    fn on_bridge(&mut self, state: &RoundState, index: u8) -> u8 {
        self.last_star = None;
        let bridge = &self.world.bridges()[index as usize];
        let (left, right) = (
            self.distance[bridge.a as usize],
            self.distance[bridge.b as usize],
        );
        let go = if right < left {
            INPUT_RIGHT
        } else {
            INPUT_LEFT
        };
        let mid = (bridge.x1 + bridge.x2) / 2;
        let show_off = (state.x - mid).abs() < 20 * sim::FP && self.rng.below(150) == 0;
        if show_off { go | INPUT_JUMP } else { go }
    }

    /// Steers for the nearest ledge below, like anyone would.
    fn in_air(&mut self, state: &RoundState) -> u8 {
        self.last_star = None;
        let below = |star: &&sim::Star| star.y * sim::FP > state.y;
        match self
            .world
            .stars
            .iter()
            .filter(below)
            .min_by_key(|star| (star.x * sim::FP - state.x).abs())
        {
            Some(star) => toward(star.x, state),
            None => 0,
        }
    }
}

fn toward(x: i32, state: &RoundState) -> u8 {
    let offset = x * sim::FP - state.x;
    match offset {
        o if o > 8 * sim::FP => INPUT_RIGHT,
        o if o < -8 * sim::FP => INPUT_LEFT,
        _ => 0,
    }
}
