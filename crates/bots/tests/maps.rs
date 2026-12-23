//! Every generated map must be winnable, un-cheesable and worth playing.

use bots::{Beliefs, Personality, draw, legal_edges, run};
use sim::{
    FP, INPUT_JUMP, INPUT_LEFT, INPUT_RIGHT, MAX_RUN_SPEED, ROUND_TICKS, Rng, RoundState,
    STAR_COUNT, STAR_LEDGE_HALF_W_PX, StarMap, Surface, World, replay, step,
};

const MAPS: u64 = 10_000;

fn seed(n: u64) -> [u8; 32] {
    let mut rng = Rng::new(n ^ 0x7472_7573_7466_616c);
    let mut seed = [0; 32];
    for chunk in seed.chunks_mut(8) {
        chunk.copy_from_slice(&rng.next_u64().to_le_bytes());
    }
    seed
}

fn maps(count: u64) -> impl Iterator<Item = StarMap> {
    (0..count).map(|n| StarMap::generate(&seed(n)))
}

#[test]
fn a_perfect_memory_always_reaches_the_exit_in_a_fair_time() {
    let mut ticks = Vec::new();
    for (n, map) in maps(MAPS).enumerate() {
        let world = World::new(&map, &[]);
        let log = run(&world, &Beliefs::perfect(&map), &mut Rng::new(n as u64));
        let end = replay(&world, &log);
        assert!(end.exited, "map {n} cannot be finished: {map:?}");
        ticks.push(end.exit_tick);
    }
    ticks.sort_unstable();
    let median = ticks[ticks.len() / 2];
    println!(
        "clean runs: fastest {}, median {median}, slowest {}",
        ticks[0],
        ticks[ticks.len() - 1]
    );
    assert!(
        (360..=720).contains(&median),
        "median clean run is {median} ticks"
    );
    assert!(ticks[ticks.len() - 1] < ROUND_TICKS);
}

#[test]
fn constellations_have_six_to_eight_legal_edges() {
    for map in maps(MAPS) {
        assert!((6..=8).contains(&map.real().len()), "{map:?}");
        assert!(map.real().is_sorted());
        assert!(map.real().iter().all(|&(a, b)| map.is_legal_edge(a, b)));
        assert_ne!(map.start, map.exit);
    }
}

#[test]
fn holding_one_direction_never_wins() {
    for (n, map) in maps(MAPS).enumerate() {
        let world = World::new(&map, &[]);
        for input in [
            INPUT_LEFT,
            INPUT_RIGHT,
            INPUT_LEFT | INPUT_JUMP,
            INPUT_RIGHT | INPUT_JUMP,
        ] {
            let end = replay(&world, &vec![input; ROUND_TICKS as usize]);
            assert!(!end.exited, "holding {input:#b} wins map {n}");
        }
    }
}

/// Tries every useful jump and drop from every ledge with no bridges at all.
#[test]
fn the_exit_is_unreachable_without_bridges() {
    for (n, map) in maps(400).enumerate() {
        let mut bare = map;
        bare.real_count = 0;
        let world = World::new(&bare, &[]);
        let mut reached = [false; STAR_COUNT];
        let mut queue = vec![map.start];
        reached[map.start as usize] = true;
        while let Some(from) = queue.pop() {
            for landing in landings(&world, from) {
                if !std::mem::replace(&mut reached[landing as usize], true) {
                    queue.push(landing);
                }
            }
        }
        assert!(
            !reached[map.exit as usize],
            "map {n} can be hopped: {map:?}"
        );
    }
}

fn landings(world: &World, from: u8) -> Vec<u8> {
    let star = world.stars[from as usize];
    let mut found = Vec::new();
    for (side, go) in [(-1, INPUT_LEFT), (1, INPUT_RIGHT)] {
        // Leave at full speed: walking off, jumping at the edge, or jumping at the last coyote tick.
        for jump_at in [None, Some(0), Some(1), Some(2), Some(3), Some(4), Some(5)] {
            for hold in (0..120).step_by(4) {
                let mut state = RoundState::new(world);
                state.x = (star.x + side * (STAR_LEDGE_HALF_W_PX - 1)) * FP;
                state.y = star.y * FP;
                state.vx = side * MAX_RUN_SPEED;
                state.surface = Surface::Star(from);
                for tick in 0..200 {
                    let steer = if tick < hold.max(6) { go } else { 0 };
                    let jump = if jump_at == Some(tick) { INPUT_JUMP } else { 0 };
                    step(world, &mut state, steer | jump);
                    if state.exited {
                        found.push(world.exit);
                        break;
                    }
                    if state.respawns > 0 {
                        break;
                    }
                    if let Surface::Star(landed) = state.surface
                        && tick > 6
                    {
                        found.push(landed);
                        break;
                    }
                }
            }
        }
    }
    found
}

#[test]
fn routes_offer_enough_places_to_plant_a_fake() {
    for (n, map) in maps(MAPS).enumerate() {
        let forks = (0..STAR_COUNT as u8)
            .filter(|star| map.real().iter().any(|&(a, b)| a == *star || b == *star))
            .filter(|star| {
                legal_edges(&map).any(|(a, b)| (a == *star || b == *star) && !map.is_real(a, b))
            })
            .count();
        assert!(forks >= 3, "map {n} has only {forks} places for a fake");
    }
}

/// Memory has to pay: good memory should finish far more often than guessing.
#[test]
fn better_memory_finishes_more_rounds_faster() {
    let finish = |memory: u32| {
        let (mut exits, mut ticks) = (0u32, 0u64);
        for (n, map) in maps(1_500).enumerate() {
            let mut rng = Rng::new(n as u64);
            let table: Vec<_> = [80, 70, 60, memory]
                .map(|memory| {
                    draw(
                        &map,
                        Personality {
                            memory,
                            mischief: 60,
                        },
                        &mut rng,
                    )
                })
                .into();
            let drawings: Vec<_> = table.iter().map(|(d, _)| Some(*d)).collect();
            let world = World::new(&map, &drawings);
            let end = replay(&world, &run(&world, &table[3].1, &mut rng));
            exits += end.exited as u32;
            ticks += if end.exited {
                end.exit_tick
            } else {
                ROUND_TICKS
            } as u64;
        }
        (exits * 100 / 1_500, ticks / 1_500)
    };
    let (sharp, vague) = (finish(100), finish(10));
    println!("memory 100%: {sharp:?} (exit %, mean ticks); memory 10%: {vague:?}");
    assert!(
        sharp.0 >= 95,
        "a perfect memory should nearly always finish: {sharp:?}"
    );
    assert!(
        sharp.1 * 5 < vague.1 * 4,
        "memory barely helps: {sharp:?} vs {vague:?}"
    );
}

/// The bots a solo player meets, as set in `web/src/match/match.ts`.
#[test]
fn solo_bots_finish_most_rounds_but_fall_for_fakes() {
    let personalities = [(85, 45), (72, 70), (62, 95)];
    let (mut exits, mut falls, mut fooled, mut runs) = (0, 0, 0, 0);
    for (n, map) in maps(2_000).enumerate() {
        let mut rng = Rng::new(n as u64);
        let plans = personalities
            .map(|(memory, mischief)| draw(&map, Personality { memory, mischief }, &mut rng));
        let drawings: Vec<_> = plans.iter().map(|(d, _)| Some(d.clone())).collect();
        let world = World::new(&map, &drawings);
        for (seat, (_, beliefs)) in plans.iter().enumerate() {
            let end = replay(&world, &run(&world, beliefs, &mut rng));
            exits += u32::from(end.exited);
            falls += end.broken.count_ones();
            fooled += (0..64)
                .filter(|i| (end.broken >> i) & 1 == 1)
                .filter(|i| world.bridges()[*i as usize].owners & !(1 << seat) != 0)
                .count();
            runs += 1;
        }
    }
    println!("{runs} runs: {exits} exits, {falls} falls, {fooled} into a rival's fake");
    assert!(exits * 100 > runs * 85, "only {exits} of {runs} finished");
    assert!((runs / 2..runs * 2).contains(&falls), "{falls} falls");
}
