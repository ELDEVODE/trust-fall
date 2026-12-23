use sim::*;

/// A regular sky: six columns 220 px apart, rows 150 px apart. Star 4 is level with the start (1),
/// star 3 is above it and star 5 below.
fn flat_map() -> StarMap {
    let mut map = StarMap::generate(&[0; 32]);
    for (i, star) in map.stars.iter_mut().enumerate() {
        let col = sim::map::column_of(i as u8);
        *star = Star {
            x: 90 + 220 * col as i32,
            y: 160 + 150 * (i as i32 - [0, 3, 7, 10, 14, 17][col]),
        };
    }
    map.start = 1;
    map.exit = 18;
    map.real = [(0, 0); MAX_REAL];
    map.real_count = 0;
    map
}

fn with_real(edges: &[(u8, u8)]) -> StarMap {
    let mut map = flat_map();
    map.real[..edges.len()].copy_from_slice(edges);
    map.real_count = edges.len() as u8;
    map
}

fn draw(map: &StarMap, edges: &[(u8, u8)]) -> Option<Drawing> {
    Some(Drawing::from_edges(map, edges).unwrap())
}

fn hold(world: &World, state: &mut RoundState, input: u8, ticks: u32) {
    for _ in 0..ticks {
        step(world, state, input);
    }
}

fn random_log(seed: u64, len: usize) -> Vec<u8> {
    let mut rng = Rng::new(seed);
    let mut log = Vec::with_capacity(len);
    while log.len() < len {
        // Mostly run right, like a player, with random jumps and fork presses.
        let run = [INPUT_RIGHT, INPUT_RIGHT, INPUT_RIGHT, INPUT_LEFT, 0][rng.below(5) as usize];
        let extra = [0, 0, INPUT_JUMP, INPUT_UP, INPUT_DOWN][rng.below(5) as usize];
        for _ in 0..1 + rng.below(30) {
            log.push(run | extra);
        }
    }
    log.truncate(len);
    log
}

#[test]
fn isqrt_is_exact() {
    for n in (0..5_000u64).chain([u64::MAX, 1 << 62, (1 << 40) - 1]) {
        let r = isqrt_u64(n);
        assert!(r * r <= n && (r + 1).checked_mul(r + 1).is_none_or(|sq| sq > n));
    }
}

#[test]
fn runner_accelerates_to_top_speed_and_stops() {
    let map = with_real(&[(1, 5)]);
    let world = World::new(&map, &[]);
    let mut state = RoundState::new(&world);
    hold(&world, &mut state, INPUT_RIGHT, 6);
    assert_eq!(state.vx, MAX_RUN_SPEED);
    assert_eq!(state.facing, 1);
    hold(&world, &mut state, 0, 6);
    assert_eq!(state.vx, 0);
    hold(&world, &mut state, INPUT_LEFT | INPUT_RIGHT, 5);
    assert_eq!(state.vx, 0, "opposite keys cancel out");
}

#[test]
fn a_jump_is_a_hop_and_needs_a_fresh_press() {
    let world = World::new(&flat_map(), &[]);
    let mut state = RoundState::new(&world);
    let ground = state.y;
    let mut peak = 0;
    let mut ticks = 0;
    loop {
        step(&world, &mut state, INPUT_JUMP);
        ticks += 1;
        peak = peak.max(ground - state.y);
        if state.surface != Surface::Air {
            break;
        }
    }
    assert!((36 * FP..44 * FP).contains(&peak), "peak {}", peak / FP);
    assert!((20..28).contains(&ticks), "air time {ticks}");
    hold(&world, &mut state, INPUT_JUMP, 10);
    assert_eq!(state.y, ground, "holding jump does not bounce");
}

#[test]
fn real_bridges_carry_the_runner_up_and_down() {
    let map = with_real(&[(1, 3), (1, 5)]);
    for (input, target) in [(INPUT_UP, 3u8), (INPUT_DOWN, 5)] {
        let world = World::new(&map, &[]);
        let mut state = RoundState::new(&world);
        step(&world, &mut state, input);
        let mut walked = false;
        while state.surface != Surface::Star(target) {
            step(&world, &mut state, INPUT_RIGHT);
            walked |= matches!(state.surface, Surface::Bridge(_));
            assert!(state.surface != Surface::Air && state.tick < 200);
        }
        assert!(walked);
        assert_eq!(state.y, map.stars[target as usize].y * FP);
        assert_eq!(state.broken, 0);
    }
}

#[test]
fn up_and_down_pick_the_bridge_at_a_fork() {
    let map = with_real(&[(1, 3), (1, 4), (1, 5)]);
    let world = World::new(&map, &[]);
    let index = |to: u8| {
        world
            .bridges()
            .iter()
            .position(|b| b.b == to)
            .map(|i| i as u8)
    };
    let mut state = RoundState::new(&world);
    assert_eq!(
        selected_bridge(&world, &state),
        index(4),
        "the flattest is the default"
    );
    step(&world, &mut state, INPUT_UP);
    assert_eq!(selected_bridge(&world, &state), index(3));
    step(&world, &mut state, INPUT_UP);
    assert_eq!(
        selected_bridge(&world, &state),
        index(3),
        "held keys count once"
    );
    step(&world, &mut state, 0);
    step(&world, &mut state, INPUT_UP);
    assert_eq!(
        selected_bridge(&world, &state),
        index(3),
        "cannot aim past the top"
    );
    step(&world, &mut state, INPUT_DOWN);
    assert_eq!(selected_bridge(&world, &state), index(4));
    step(&world, &mut state, 0);
    step(&world, &mut state, INPUT_DOWN);
    assert_eq!(selected_bridge(&world, &state), index(5));
    step(&world, &mut state, INPUT_LEFT);
    assert_eq!(
        selected_bridge(&world, &state),
        None,
        "nothing leaves the other side"
    );
}

#[test]
fn a_fake_crumbles_after_a_moment_and_stays_broken() {
    let map = with_real(&[]);
    let world = World::new(&map, &[draw(&map, &[(1, 5)])]);
    let mut state = RoundState::new(&world);
    while !matches!(state.surface, Surface::Bridge(_)) {
        step(&world, &mut state, INPUT_RIGHT);
    }
    assert_eq!(state.crumbling_bridge(), Some(0));
    assert!(!state.is_broken(0));
    // Jumping off a crumbling bridge does nothing.
    hold(
        &world,
        &mut state,
        INPUT_RIGHT | INPUT_JUMP,
        CRUMBLE_TICKS as u32 - 1,
    );
    assert_eq!(state.surface, Surface::Air);
    assert!(state.vy >= 0 && state.is_broken(0));

    while state.respawns == 0 && state.tick < 400 {
        step(&world, &mut state, 0);
    }
    assert_eq!(state.respawns, 1);
    assert_eq!(state.surface, Surface::Star(map.start));
    assert!(state.is_broken(0), "it stays broken after the respawn");
    assert_eq!(selected_bridge(&world, &state), None);
}

#[test]
fn ledges_are_one_way() {
    let mut map = flat_map();
    // Put a ledge just overhead.
    map.stars[2] = Star {
        x: map.stars[1].x,
        y: map.stars[1].y - 30,
    };
    let world = World::new(&map, &[]);
    let mut state = RoundState::new(&world);
    step(&world, &mut state, INPUT_JUMP);
    while state.surface == Surface::Air {
        step(&world, &mut state, 0);
    }
    assert_eq!(state.surface, Surface::Star(2));
}

#[test]
fn a_run_times_out_and_then_freezes() {
    let world = World::new(&flat_map(), &[]);
    let mut state = replay(&world, &[0; ROUND_TICKS as usize]);
    assert!(state.timed_out && !state.exited);
    let frozen = state;
    hold(&world, &mut state, INPUT_RIGHT | INPUT_JUMP, 50);
    assert_eq!(state, frozen);
}

#[test]
fn drawings_have_one_canonical_encoding() {
    let map = flat_map();
    let drawing = Drawing::from_edges(&map, &[(5, 1), (0, 4), (1, 5)]).unwrap();
    assert_eq!(drawing.edges(), [(0, 4), (1, 5)]);
    let mut bytes = [0; 16];
    let len = drawing.write_bytes(&mut bytes);
    assert_eq!(bytes[..len], [0, 4, 1, 5]);
    assert_eq!(Drawing::from_bytes(&map, &bytes[..len]), Ok(drawing));

    for (bytes, error) in [
        (&[][..], DrawingError::Empty),
        (&[0][..], DrawingError::NotCanonical),
        (&[4, 0][..], DrawingError::NotCanonical),
        (&[1, 5, 0, 4][..], DrawingError::NotCanonical),
        (&[1, 5, 1, 5][..], DrawingError::NotCanonical),
        (&[0, 9][..], DrawingError::IllegalBridge),
        (&[0, 200][..], DrawingError::IllegalBridge),
        (&[0; 18][..], DrawingError::TooMany),
    ] {
        assert_eq!(Drawing::from_bytes(&map, bytes), Err(error), "{bytes:?}");
    }
}

#[test]
fn the_overlay_merges_owners_and_always_includes_real_bridges() {
    let map = with_real(&[(1, 5), (5, 8)]);
    let world = World::new(
        &map,
        &[draw(&map, &[(1, 5), (1, 4)]), None, draw(&map, &[(1, 4)])],
    );
    let bridges: Vec<_> = world
        .bridges()
        .iter()
        .map(|b| (b.a, b.b, b.real, b.owners))
        .collect();
    assert_eq!(
        bridges,
        [(1, 4, false, 0b101), (1, 5, true, 0b001), (5, 8, true, 0)]
    );
}

#[test]
fn scoring_matches_the_rules() {
    let map = with_real(&[(1, 5), (5, 8)]);
    let drawings = [
        draw(&map, &[(1, 5), (5, 8)]), // exact copy
        draw(&map, &[(1, 5), (1, 4)]), // one real, one fake
        draw(&map, &[(1, 4)]),         // the same fake
        None,                          // never sealed
    ];
    let world = World::new(&map, &drawings);
    let fake = world.bridges().iter().position(|b| !b.real).unwrap();
    let fell = RunResult {
        exit_tick: 0,
        broken: 1 << fake,
    };
    let runs = [
        RunResult {
            exit_tick: ROUND_TICKS / 5,
            broken: 0,
        },
        fell, // falls for the fake it drew itself
        RunResult::default(),
        RunResult {
            exit_tick: 1,
            broken: 1 << fake,
        },
    ];
    let scores = score_round(&map, &world, &drawings, &runs);
    assert_eq!(
        scores[0],
        RoundScore {
            exit: 10,
            speed: 4,
            memory: 2,
            exact: 3,
            bluff: 0
        }
    );
    assert_eq!(
        scores[1],
        RoundScore {
            memory: 1,
            bluff: 2,
            ..Default::default()
        },
        "own fall does not count"
    );
    assert_eq!(
        scores[2],
        RoundScore {
            bluff: 4,
            ..Default::default()
        }
    );
    assert_eq!(scores[3].total(), 0, "no drawing, no points");
}

#[test]
fn a_thousand_random_logs_replay_identically() {
    for n in 0..1_000u64 {
        let map = StarMap::generate(&[n as u8; 32]);
        let fakes: Vec<_> = (0..20u8)
            .flat_map(|a| (a + 1..20).map(move |b| (a, b)))
            .filter(|&(a, b)| map.is_legal_edge(a, b) && !map.is_real(a, b))
            .skip(n as usize % 7)
            .take(8)
            .collect();
        let world = World::new(&map, &[draw(&map, &fakes)]);
        let log = random_log(n, 200 + (n as usize * 37) % 1_001);
        let first = replay(&world, &log);
        assert_eq!(first, replay(&world, &log));

        // Every position along the way stays inside the sky.
        let mut state = RoundState::new(&world);
        for &input in &log {
            step(&world, &mut state, input);
            assert!((0..=WORLD_WIDTH_PX * FP).contains(&state.x) && state.y > -FP * 100);
        }
        assert_eq!(state.hash(), first.hash());

        // The packed log and stored map used on-chain describe the same run.
        let mut packed = Vec::new();
        pack(&log, |input, ticks| packed.extend([input, ticks]));
        assert_eq!(replay_packed(&world, packed.into_iter()), Ok(first));
        assert_eq!(StarMap::from_bytes(&map.to_bytes()), map);
    }
}

#[test]
fn bad_packed_logs_are_rejected() {
    let world = World::new(&flat_map(), &[]);
    let replay = |bytes: &[u8]| replay_packed(&world, bytes.iter().copied()).map(|s| s.tick);
    assert_eq!(replay(&[]), Ok(0));
    assert_eq!(
        replay(&[0, 240, 1, 240, 2, 240, 0, 240, 1, 240]),
        Ok(ROUND_TICKS)
    );
    assert_eq!(replay(&[1]), Err(LogError::Malformed));
    assert_eq!(replay(&[1, 0]), Err(LogError::Malformed));
    let too_long = [0, 240, 1, 240, 2, 240, 0, 240, 1, 240, 0, 1];
    assert_eq!(replay(&too_long), Err(LogError::TooLong));
}

/// Golden vectors shared with the WASM and contract checks: a change here means every
/// recorded run on-chain would replay differently.
#[test]
fn golden_vectors() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/golden.txt");
    let actual: String = (0..6u8).map(golden_line).collect();
    if std::env::var_os("UPDATE_GOLDEN").is_some() {
        std::fs::write(path, &actual).unwrap();
    }
    let text = std::fs::read_to_string(path).unwrap();
    assert_eq!(actual, text, "\n--- actual ---\n{actual}");
}

fn golden_line(n: u8) -> String {
    let map = StarMap::generate(&[n; 32]);
    let world = World::new(&map, &[]);
    let log = random_log(n as u64, 300 + 180 * n as usize);
    let end = replay(&world, &log);
    let hex: String = log.iter().map(|b| format!("{b:02x}")).collect();
    let hash = String::from_utf8(hash_to_hex_bytes(end.hash()).to_vec()).unwrap();
    format!("{n} {hash} {} {} {hex}\n", end.tick, end.respawns)
}
