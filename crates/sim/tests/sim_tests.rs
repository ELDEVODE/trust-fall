use sim::{
    Bridge, DEFAULT_MAX_TICKS, FP, GroundSurface, INPUT_JUMP, INPUT_LEFT, INPUT_RIGHT,
    MAX_RUN_SPEED, RoundState, STAR_LEDGE_HALF_W_PX, Star, World, hardcoded_world,
    hash_to_hex_bytes, isqrt_u64, replay, state_hash, step,
};

/// Simple deterministic XorShift64 PRNG for generating random input logs in tests.
struct Rng(u64);

impl Rng {
    fn new(seed: u64) -> Self {
        Self(seed)
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }

    fn next_input(&mut self) -> u8 {
        (self.next_u64() & 0b111) as u8
    }
}

#[test]
fn isqrt_exact_values() {
    for n in 0u64..2000 {
        let r = isqrt_u64(n);
        assert!(r * r <= n);
        assert!((r + 1) * (r + 1) > n);
    }
    assert_eq!(isqrt_u64(1_000_000_000_000), 1_000_000);
}

#[test]
fn run_left_right_and_friction() {
    let world = World::new(
        &[Star::new(400, 300), Star::new(900, 300)],
        &[],
        0,
        1,
        DEFAULT_MAX_TICKS,
    );
    let mut s = RoundState::new(&world);
    let start_x = s.x;

    // Run right for 8 ticks (still within the 46px half-width ledge).
    for _ in 0..8 {
        s = step(&world, &s, INPUT_RIGHT);
    }
    assert!(s.x > start_x, "runner should move right");
    assert_eq!(s.vx, MAX_RUN_SPEED);
    assert_eq!(s.facing, 1);
    assert!(s.on_ground);

    // Release input; friction brings velocity to zero.
    for _ in 0..6 {
        s = step(&world, &s, 0);
    }
    assert_eq!(s.vx, 0);

    // Run left back past start.
    let mid_x = s.x;
    for _ in 0..10 {
        s = step(&world, &s, INPUT_LEFT);
    }
    assert!(s.x < mid_x, "runner should move left");
    assert_eq!(s.facing, -1);
}

#[test]
fn jump_gravity_and_star_landing() {
    let world = World::new(
        &[Star::new(300, 400), Star::new(900, 400)],
        &[],
        0,
        1,
        DEFAULT_MAX_TICKS,
    );
    let mut s = RoundState::new(&world);
    let ground_y = s.y;

    // Press jump on tick 1.
    s = step(&world, &s, INPUT_JUMP);
    assert!(!s.on_ground);
    assert!(s.vy < 0, "runner should launch upward");
    assert!(s.y < ground_y);

    let mut min_y = s.y;
    let mut landed = false;
    for _ in 0..80 {
        s = step(&world, &s, 0);
        if s.y < min_y {
            min_y = s.y;
        }
        if s.on_ground {
            landed = true;
            break;
        }
    }

    assert!(landed, "runner should land back on the star ledge");
    assert_eq!(s.y, ground_y);
    assert_eq!(s.vy, 0);
    assert_eq!(s.ground_surface, GroundSurface::Star(0));
    assert!(
        (ground_y - min_y) / FP >= 90,
        "jump apex should reach at least 90px, got {}",
        (ground_y - min_y) / FP
    );
}

#[test]
fn one_way_platform_pass_through_from_below() {
    // Upper star directly above start star, within jump height (~90px up).
    let world = World::new(
        &[
            Star::new(300, 400),
            Star::new(300, 310),
            Star::new(900, 400),
        ],
        &[],
        0,
        2,
        DEFAULT_MAX_TICKS,
    );
    let mut s = RoundState::new(&world);
    s = step(&world, &s, INPUT_JUMP);

    for _ in 0..80 {
        s = step(&world, &s, 0);
        if s.on_ground {
            break;
        }
    }

    assert!(s.on_ground);
    assert_eq!(s.ground_surface, GroundSurface::Star(1));
    assert_eq!(s.y, 310 * FP);
}

#[test]
fn walk_along_angled_real_bridges_uphill_and_downhill() {
    // Three stars: flat -> steep uphill (~45 deg) -> steep downhill (~50 deg).
    let world = World::new(
        &[
            Star::new(100, 350),
            Star::new(300, 230), // uphill
            Star::new(500, 420), // downhill
        ],
        &[Bridge::new(0, 1, true), Bridge::new(1, 2, true)],
        0,
        2,
        DEFAULT_MAX_TICKS,
    );

    let mut s = RoundState::new(&world);
    let mut walked_bridge_0 = false;
    let mut reached_star_1 = false;
    let mut walked_bridge_1 = false;

    for _ in 0..250 {
        s = step(&world, &s, INPUT_RIGHT);
        if s.ground_surface == GroundSurface::Bridge(0) {
            walked_bridge_0 = true;
        }
        if s.ground_surface == GroundSurface::Star(1) {
            reached_star_1 = true;
        }
        if s.ground_surface == GroundSurface::Bridge(1) {
            walked_bridge_1 = true;
        }
        if s.exited {
            break;
        }
    }

    assert!(walked_bridge_0, "should walk up uphill bridge 0");
    assert!(reached_star_1, "should arrive smoothly at middle star 1");
    assert!(walked_bridge_1, "should walk down downhill bridge 1");
    assert!(
        s.exited,
        "should reach exit star 2 along angled real bridges"
    );
    assert_eq!(s.respawn_count, 0);
}

#[test]
fn fake_bridge_breaks_immediately_stays_broken_and_runner_respawns() {
    let world = World::new(
        &[
            Star::new(120, 300),
            Star::new(340, 300),
            Star::new(900, 300),
        ],
        &[Bridge::new(0, 1, false)],
        0,
        2,
        DEFAULT_MAX_TICKS,
    );

    let mut s = RoundState::new(&world);
    let mut broke_tick = None;

    for _ in 0..160 {
        s = step(&world, &s, INPUT_RIGHT);
        if broke_tick.is_none() && s.is_bridge_broken(0) {
            broke_tick = Some(s.tick);
            // The tick a fake bridge breaks: it must drop the runner immediately with no coyote jump.
            assert_eq!(s.just_broken_bridges, 1);
            assert!(!s.on_ground);
            assert_eq!(s.coyote_ticks, 0);
            assert_eq!(s.fakes_triggered, 1);
        }
        if s.respawn_count > 0 {
            break;
        }
    }

    assert!(
        broke_tick.is_some(),
        "fake bridge must break when stepped on"
    );
    assert_eq!(s.respawn_count, 1, "falling runner must respawn at start");
    assert_eq!(s.x, 120 * FP);
    assert_eq!(s.y, 300 * FP);
    assert!(s.on_ground);
    assert_eq!(s.ground_surface, GroundSurface::Star(0));

    // The broken fake bridge must stay broken after respawn and on subsequent ticks.
    assert!(s.is_bridge_broken(0));
    s = step(&world, &s, 0);
    assert!(s.is_bridge_broken(0));
    assert_eq!(s.just_broken_bridges, 0);
}

#[test]
fn fake_bridge_breaks_when_landed_on_from_air() {
    let world = World::new(
        &[
            Star::new(120, 260),
            Star::new(340, 260),
            Star::new(900, 260),
        ],
        &[Bridge::new(0, 1, false)],
        0,
        2,
        DEFAULT_MAX_TICKS,
    );

    let mut s = RoundState::new(&world);
    // Jump right off the start star so we land mid-bridge from the air.
    for tick in 0..120 {
        let input = if tick == 5 {
            INPUT_RIGHT | INPUT_JUMP
        } else {
            INPUT_RIGHT
        };
        s = step(&world, &s, input);
        if s.is_bridge_broken(0) {
            assert!(
                !s.on_ground,
                "must fall right through fake bridge on air landing"
            );
            assert_eq!(s.fakes_triggered, 1);
            break;
        }
    }
    assert!(
        s.is_bridge_broken(0),
        "fake bridge should break when landed on from air"
    );
}

#[test]
fn hardcoded_constellation_structure_is_valid() {
    let world = hardcoded_world();
    assert_eq!(world.star_count, 20);
    assert_eq!(world.max_ticks, 1500);
    assert!(
        world.has_real_path(),
        "real constellation must connect start to exit"
    );

    let real_count = world.bridges().iter().filter(|b| b.is_real).count();
    let fake_count = world.bridges().iter().filter(|b| !b.is_real).count();
    assert!(real_count >= 6, "expected at least 6 real bridges");
    assert!(fake_count >= 5, "expected at least 5 fake bridges");

    // Ensure no two star ledges overlap awkwardly.
    let stars = world.stars();
    for i in 0..stars.len() {
        for j in (i + 1)..stars.len() {
            let dx = (stars[i].x - stars[j].x).abs();
            let dy = (stars[i].y - stars[j].y).abs();
            assert!(
                dx >= STAR_LEDGE_HALF_W_PX * 2 || dy >= 55,
                "stars {i} and {j} ledges are too close: dx={dx}, dy={dy}"
            );
        }
    }
}

#[test]
fn scripted_input_log_reaches_exit_under_soroban_tick_budget() {
    let world = hardcoded_world();

    // Scripted run along the real constellation: 0 -> 1 -> 5 -> 8 -> 11 -> 15 -> 19 (EXIT),
    // with a celebratory jump on star 15 into the exit portal.
    let mut state = RoundState::new(&world);
    let mut inputs = Vec::new();
    for tick in 0..600 {
        let input = if tick == 215 {
            INPUT_RIGHT | INPUT_JUMP
        } else {
            INPUT_RIGHT
        };
        inputs.push(input);
        state = step(&world, &state, input);
        if state.exited {
            break;
        }
    }

    assert!(state.exited, "scripted input log must reach the exit");
    assert_eq!(state.respawn_count, 0);
    assert_eq!(state.fakes_triggered, 0);
    assert!(
        state.exit_tick < 1500,
        "winning run should stay well under the 1,500-tick Soroban target (got {})",
        state.exit_tick
    );

    // Replaying the exact recorded input log must yield the bit-identical state and hash,
    // and match the golden wasm32 browser digest bit-for-bit.
    let replayed = replay(&world, &inputs);
    assert_eq!(replayed, state);
    assert_eq!(state_hash(&replayed), state_hash(&state));
    assert_eq!(state.exit_tick, 239);
    assert_eq!(state_hash(&replayed), 0x527e_0810_6605_0051);
    let hex = hash_to_hex_bytes(state_hash(&replayed));
    assert_eq!(&hex, b"527e081066050051");
}

#[test]
fn scripted_log_breaks_fake_and_reaches_exit() {
    let world = hardcoded_world();
    let mut inputs = Vec::new();
    let mut s = RoundState::new(&world);

    // Run to Star 1, jump up to Star 4, then trust fake bridge 4->7 (index 9),
    // shattering it immediately, then recover and finish the round.
    for tick in 0..800 {
        let input = if tick == 42 {
            INPUT_RIGHT | INPUT_JUMP
        } else {
            INPUT_RIGHT
        };
        inputs.push(input);
        s = step(&world, &s, input);
        if s.exited {
            break;
        }
    }

    assert!(
        s.is_bridge_broken(9),
        "upper fake bridge 4->7 should shatter"
    );
    assert!(
        s.fakes_triggered >= 1,
        "should have triggered at least one fake bridge"
    );
    assert!(
        s.exited,
        "should still reach exit after triggering the fake bridge"
    );

    let replayed = replay(&world, &inputs);
    assert_eq!(replayed, s);
    assert_eq!(replayed.hash(), s.hash());
}

#[test]
fn determinism_1000_random_input_logs_always_match_hash() {
    let world = hardcoded_world();
    let mut rng = Rng::new(0x5EED_CAFE_F00D_1234);

    let mut logs: Vec<Vec<u8>> = Vec::with_capacity(1000);
    let mut first_hashes: Vec<u64> = Vec::with_capacity(1000);

    for i in 0..1000 {
        let len = 60 + (rng.next_u64() % 300) as usize;
        let mut log = Vec::with_capacity(len);
        for _ in 0..len {
            // Bias slightly toward holding inputs for bursts so runners explore more of the world.
            let raw = rng.next_input();
            log.push(raw);
        }

        let s1 = replay(&world, &log);
        let s2 = replay(&world, &log);
        let h1 = state_hash(&s1);
        let h2 = state_hash(&s2);

        assert_eq!(s1, s2, "state mismatch on log {i}");
        assert_eq!(h1, h2, "hash mismatch on log {i}");

        logs.push(log);
        first_hashes.push(h1);
    }

    // Re-run all 1,000 logs in reverse order and confirm every hash is bit-identical.
    for i in (0..1000).rev() {
        let s_again = replay(&world, &logs[i]);
        assert_eq!(
            state_hash(&s_again),
            first_hashes[i],
            "second pass hash mismatch on log {i}"
        );
    }

    // Sanity check: random logs should not all collapse to the same hash.
    let mut unique = first_hashes.clone();
    unique.sort_unstable();
    unique.dedup();
    assert!(
        unique.len() > 500,
        "expected high hash diversity across 1,000 random logs, got {} unique",
        unique.len()
    );
}

/// Deterministic 32-bit XorShift PRNG shared identically with `web/scripts/check-golden.ts`
/// to verify native Rust and browser WASM produce bit-identical state hashes.
fn generate_seeded_log(seed: u32, len: usize, bursty: bool) -> Vec<u8> {
    let mut state = seed;
    let mut next_u32 = || {
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        state
    };

    let mut out = Vec::with_capacity(len);
    while out.len() < len {
        let r = next_u32();
        let input = (r & 0b111) as u8;
        let hold = if bursty {
            1 + ((r >> 3) % 12) as usize
        } else {
            1
        };
        for _ in 0..hold {
            if out.len() >= len {
                break;
            }
            out.push(input);
        }
    }
    out
}

#[test]
fn determinism_five_seeded_golden_logs_match_wasm() {
    struct GoldenVector {
        name: &'static str,
        seed: u32,
        len: usize,
        bursty: bool,
        expected_tick: u32,
        expected_timed_out: bool,
        expected_fakes: u16,
        expected_respawns: u16,
        expected_hash: u64,
    }

    let vectors = [
        GoldenVector {
            name: "seed_01_short_explore",
            seed: 0x1001_2003,
            len: 180,
            bursty: true,
            expected_tick: 180,
            expected_timed_out: false,
            expected_fakes: 1,
            expected_respawns: 0,
            expected_hash: 0xeb35_7e93_366b_c329,
        },
        GoldenVector {
            name: "seed_02_medium_run",
            seed: 0x2468_ace1,
            len: 420,
            bursty: true,
            expected_tick: 420,
            expected_timed_out: false,
            expected_fakes: 1,
            expected_respawns: 0,
            expected_hash: 0x0b3e_68e5_8b48_8b16,
        },
        GoldenVector {
            name: "seed_03_long_chaos",
            seed: 0xdead_beef,
            len: 900,
            bursty: true,
            expected_tick: 900,
            expected_timed_out: false,
            expected_fakes: 2,
            expected_respawns: 0,
            expected_hash: 0xcf5d_4a2a_e627_233e,
        },
        GoldenVector {
            name: "seed_04_full_round_cap",
            seed: 0xcafe_babe,
            len: 1600,
            bursty: true,
            expected_tick: 1500,
            expected_timed_out: true,
            expected_fakes: 2,
            expected_respawns: 1,
            expected_hash: 0x8a61_4d55_64b4_8e3e,
        },
        GoldenVector {
            name: "seed_05_raw_per_tick",
            seed: 0x5eed_cafe,
            len: 600,
            bursty: false,
            expected_tick: 600,
            expected_timed_out: false,
            expected_fakes: 2,
            expected_respawns: 2,
            expected_hash: 0x71f3_38dc_a31c_b9e7,
        },
    ];

    let world = hardcoded_world();
    for v in &vectors {
        let log = generate_seeded_log(v.seed, v.len, v.bursty);
        let final_state = replay(&world, &log);
        let hash = state_hash(&final_state);

        assert_eq!(
            final_state.tick, v.expected_tick,
            "{}: tick mismatch",
            v.name
        );
        assert_eq!(
            final_state.timed_out, v.expected_timed_out,
            "{}: timed_out mismatch",
            v.name
        );
        assert_eq!(
            final_state.fakes_triggered, v.expected_fakes,
            "{}: fakes_triggered mismatch",
            v.name
        );
        assert_eq!(
            final_state.respawn_count, v.expected_respawns,
            "{}: respawn_count mismatch",
            v.name
        );
        assert_eq!(
            hash, v.expected_hash,
            "{}: hash mismatch (got 0x{:016x}, expected 0x{:016x})",
            v.name, hash, v.expected_hash
        );
    }
}
