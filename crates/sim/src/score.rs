use crate::drawing::Drawing;
use crate::map::StarMap;
use crate::physics::{ROUND_TICKS, RoundState};
use crate::world::World;

pub const MAX_PLAYERS: usize = 6;

pub const EXIT_POINTS: u32 = 10;
pub const MAX_SPEED_POINTS: u32 = 5;
pub const REAL_BRIDGE_POINTS: u32 = 1;
pub const EXACT_COPY_POINTS: u32 = 3;
pub const FOOLED_POINTS: u32 = 2;

/// What a replay proves about one player's run.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct RunResult {
    /// Tick the exit was reached, or 0.
    pub exit_tick: u32,
    /// Fakes this runner broke, by bridge index.
    pub broken: u64,
}

impl From<&RoundState> for RunResult {
    fn from(state: &RoundState) -> Self {
        Self {
            exit_tick: state.exit_tick,
            broken: state.broken,
        }
    }
}

/// One player's points for one round, kept per category for the results screen.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct RoundScore {
    pub exit: u32,
    pub speed: u32,
    /// +1 for each real bridge drawn.
    pub memory: u32,
    /// "Photographic Memory" bonus.
    pub exact: u32,
    /// +2 for each rival who fell for each of this player's fakes.
    pub bluff: u32,
}

impl RoundScore {
    pub fn total(&self) -> u32 {
        self.exit + self.speed + self.memory + self.exact + self.bluff
    }
}

/// Scores a round. A seat without a revealed drawing scores 0, but can still be fooled.
pub fn score_round(
    map: &StarMap,
    world: &World,
    drawings: &[Option<Drawing>],
    runs: &[RunResult],
) -> [RoundScore; MAX_PLAYERS] {
    let mut scores = [RoundScore::default(); MAX_PLAYERS];
    for (seat, drawing) in drawings.iter().enumerate().take(MAX_PLAYERS) {
        let Some(drawing) = drawing else { continue };
        let score = &mut scores[seat];
        if let Some(run) = runs.get(seat).filter(|run| run.exit_tick > 0) {
            score.exit = EXIT_POINTS;
            score.speed =
                MAX_SPEED_POINTS * ROUND_TICKS.saturating_sub(run.exit_tick) / ROUND_TICKS;
        }
        let real_drawn = drawing.edges().iter().filter(|e| map.is_real(e.0, e.1));
        score.memory = REAL_BRIDGE_POINTS * real_drawn.count() as u32;
        if drawing.is_exact_copy(map) {
            score.exact = EXACT_COPY_POINTS;
        }
        for (index, bridge) in world.bridges().iter().enumerate() {
            if bridge.real || bridge.owners & (1 << seat) == 0 {
                continue;
            }
            let fooled = runs
                .iter()
                .enumerate()
                .filter(|(rival, run)| *rival != seat && run.broken & (1 << index) != 0)
                .count();
            score.bluff += FOOLED_POINTS * fooled as u32;
        }
    }
    scores
}
