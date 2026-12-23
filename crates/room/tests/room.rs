use room::{BUILD_MS, ClientMsg, FLASH_MS, Hex, Phase, RESULTS_MS, Refusal, Room, seal_hash};

fn msg(json: &str) -> ClientMsg {
    serde_json::from_str(json).unwrap()
}

fn sky(round: u32) -> ClientMsg {
    ClientMsg::Sky {
        round,
        seed: Hex(vec![round as u8; 32]),
    }
}

/// Two humans and one bot, waiting for the first sky.
fn started() -> Room {
    let mut room = Room::new("ABCD".into(), 2);
    assert_eq!(room.join(" Ada ", "a".into()), Ok(0));
    assert_eq!(room.join("", "b".into()), Ok(1));
    room.handle(0, msg(r#"{"type":"bots","count":1}"#), 0)
        .unwrap();
    room.handle(0, ClientMsg::Start, 0).unwrap();
    room
}

fn seal(room: &mut Room, from: usize, seat: usize, round: u32, now: u64) {
    let hash = Hex(seal_hash(0, round, seat as u32, &[1, 5], &[9; 32]));
    room.handle(from, ClientMsg::Seal { seat, hash }, now)
        .unwrap();
}

fn reveal(room: &mut Room, from: usize, seat: usize, now: u64) -> Result<(), Refusal> {
    let (drawing, salt) = (Hex(vec![1, 5]), Hex(vec![9; 32]));
    room.handle(
        from,
        ClientMsg::Reveal {
            seat,
            drawing,
            salt,
        },
        now,
    )
    .map(|_| ())
}

fn play_round(room: &mut Room, round: u32, now: &mut u64) {
    room.handle(0, sky(round), *now).unwrap();
    *now += FLASH_MS;
    assert!(room.tick(*now));
    for (from, seat) in [(0, 0), (1, 1), (0, 2)] {
        seal(room, from, seat, round, *now);
    }
    for (from, seat) in [(0, 0), (1, 1), (0, 2)] {
        reveal(room, from, seat, *now).unwrap();
    }
    assert_eq!(room.snapshot(*now).phase, Phase::Run);
    for (from, seat) in [(0, 0), (1, 1), (0, 2)] {
        room.handle(
            from,
            ClientMsg::Finish {
                seat,
                log: Hex(vec![2, 60]),
            },
            *now,
        )
        .unwrap();
    }
    *now += 2_000;
    room.tick(*now);
    assert_eq!(room.snapshot(*now).phase, Phase::Results);
}

#[test]
fn a_match_runs_through_every_phase() {
    let mut room = started();
    let mut now = 0;
    assert_eq!(room.snapshot(0).phase, Phase::Waiting);
    play_round(&mut room, 1, &mut now);
    room.handle(0, ClientMsg::Ready, now).unwrap();
    assert_eq!(
        room.snapshot(now).phase,
        Phase::Results,
        "player 2 is still reading"
    );
    room.handle(1, ClientMsg::Ready, now).unwrap();
    assert_eq!(room.snapshot(now).phase, Phase::Waiting);
    play_round(&mut room, 2, &mut now);
    now += RESULTS_MS;
    room.tick(now);
    let end = room.snapshot(now);
    assert_eq!(end.phase, Phase::Final);
    assert_eq!(end.history.len(), 2);
    assert_eq!(end.seats[0].name, "Ada");
    assert_eq!(end.seats[1].name, "Player 2");
}

#[test]
fn drawings_and_early_seeds_stay_secret() {
    let mut room = started();
    room.handle(0, sky(1), 0).unwrap();
    room.tick(FLASH_MS);
    seal(&mut room, 0, 0, 1, FLASH_MS);
    let during_build = serde_json::to_string(&room.snapshot(FLASH_MS)).unwrap();
    assert!(during_build.contains(r#""sealed":true"#));
    assert!(!during_build.contains("0105"), "{during_build}");

    room.tick(FLASH_MS + BUILD_MS + 5_000);
    reveal(&mut room, 0, 0, FLASH_MS + BUILD_MS + 5_000).unwrap();
    // The next sky may arrive while this round is still being played.
    room.handle(0, sky(2), FLASH_MS + BUILD_MS + 6_000).unwrap();
    let during_run = serde_json::to_string(&room.snapshot(FLASH_MS + BUILD_MS + 6_000)).unwrap();
    assert!(!during_run.contains("020202"), "{during_run}");
}

#[test]
fn a_player_who_never_seals_holds_nobody_up() {
    let mut room = started();
    room.handle(0, sky(1), 0).unwrap();
    room.tick(FLASH_MS);
    seal(&mut room, 0, 0, 1, FLASH_MS);
    seal(&mut room, 0, 2, 1, FLASH_MS);
    assert_eq!(room.snapshot(FLASH_MS).phase, Phase::Build);
    let late = FLASH_MS + BUILD_MS + 5_000;
    room.tick(late);
    assert_eq!(room.snapshot(late).phase, Phase::Shuffle);
    reveal(&mut room, 0, 0, late).unwrap();
    reveal(&mut room, 0, 2, late).unwrap();
    let state = room.snapshot(late);
    assert_eq!(state.phase, Phase::Run);
    assert_eq!(state.seats[1].drawing, None);
}

#[test]
fn a_drawing_must_match_its_seal() {
    let mut room = started();
    room.handle(0, sky(1), 0).unwrap();
    room.tick(FLASH_MS);
    for (from, seat) in [(0, 0), (1, 1), (0, 2)] {
        seal(&mut room, from, seat, 1, FLASH_MS);
    }
    let swap = ClientMsg::Reveal {
        seat: 0,
        drawing: Hex(vec![1, 4]),
        salt: Hex(vec![9; 32]),
    };
    assert_eq!(room.handle(0, swap, FLASH_MS), Err(Refusal::SealMismatch));
}

#[test]
fn players_only_control_their_own_seat() {
    let mut room = started();
    assert_eq!(room.handle(1, sky(1), 0), Err(Refusal::NotHost));
    room.handle(0, sky(1), 0).unwrap();
    room.tick(FLASH_MS);
    let hash = Hex(vec![0; 32]);
    let steal = |seat| ClientMsg::Seal {
        seat,
        hash: hash.clone(),
    };
    assert_eq!(
        room.handle(1, steal(0), FLASH_MS),
        Err(Refusal::NotYourSeat)
    );
    assert_eq!(
        room.handle(1, steal(2), FLASH_MS),
        Err(Refusal::NotYourSeat),
        "bots are the host's"
    );
    assert_eq!(room.handle(1, steal(9), FLASH_MS), Err(Refusal::BadMessage));
}

#[test]
fn inputs_are_relayed_with_their_tick_and_capped() {
    let mut room = started();
    let mut now = 0;
    room.handle(0, sky(1), now).unwrap();
    now += FLASH_MS;
    room.tick(now);
    for (from, seat) in [(0, 0), (1, 1), (0, 2)] {
        seal(&mut room, from, seat, 1, now);
    }
    for (from, seat) in [(0, 0), (1, 1), (0, 2)] {
        reveal(&mut room, from, seat, now).unwrap();
    }
    let send = |data: Vec<u8>| ClientMsg::Inputs {
        seat: 0,
        data: Hex(data),
    };
    assert_eq!(
        room.handle(0, send(vec![2; 6]), now).unwrap().unwrap().tick,
        0
    );
    assert_eq!(
        room.handle(0, send(vec![2; 6]), now).unwrap().unwrap().tick,
        6
    );
    assert_eq!(
        room.handle(0, send(vec![2; 1_200]), now),
        Err(Refusal::BadMessage)
    );
    assert_eq!(
        room.snapshot(now).seats[0].inputs.as_ref().unwrap().0.len(),
        12
    );
}

#[test]
fn a_dropped_player_can_come_back_and_the_host_moves_on() {
    let mut room = started();
    room.leave(0, 0);
    assert_eq!(room.host(), 1);
    room.handle(1, sky(1), 0).unwrap();
    assert_eq!(room.rejoin("nope"), None);
    assert_eq!(room.rejoin("a"), Some(0));
    assert_eq!(room.host(), 0);
    room.leave(0, 0);
    room.leave(1, 0);
    assert!(room.is_empty());
}

#[test]
fn the_lobby_fills_up_and_bots_give_way() {
    let mut room = Room::new("ABCD".into(), 5);
    room.join("host", "0".into()).unwrap();
    room.handle(0, ClientMsg::Bots { count: 9 }, 0).unwrap();
    assert_eq!(room.snapshot(0).seats.len(), 6);
    for n in 1..6 {
        assert_eq!(room.join("p", n.to_string()), Ok(n));
    }
    assert_eq!(room.join("p", "late".into()), Err(Refusal::Full));
}

#[test]
fn leaving_the_lobby_restarts_the_chain_signup() {
    let mut room = Room::new("ABCD".into(), 5);
    room.join("host", "0".into()).unwrap();
    room.join("guest", "1".into()).unwrap();
    room.handle(0, ClientMsg::Chain { match_id: 7 }, 0).unwrap();
    room.handle(
        1,
        ClientMsg::ChainSeat {
            match_id: 7,
            seat: 1,
        },
        0,
    )
    .unwrap();
    room.leave(1, 0);
    assert_eq!(room.snapshot(0).match_id, None);

    // A match someone has not joined on-chain plays on, but unverified.
    room.join("guest", "2".into()).unwrap();
    room.handle(0, ClientMsg::Chain { match_id: 8 }, 0).unwrap();
    room.handle(0, ClientMsg::Start, 0).unwrap();
    assert_eq!(room.snapshot(0).match_id, None);
}
