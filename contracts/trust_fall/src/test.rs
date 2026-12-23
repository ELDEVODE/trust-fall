extern crate std;

use std::vec::Vec as StdVec;

use bots::Personality;
use sim::{Rng, StarMap, World, pack, replay, score_round};
use soroban_sdk::testutils::{Address as _, Events as _, Ledger as _};
use soroban_sdk::{Address, Bytes, BytesN, Env, Vec, vec};

use crate::{Error, TrustFall, TrustFallClient, read_drawing, read_map};

/// A match driven through the public interface, with bots deciding what everyone draws and runs.
pub struct Table<'a> {
    pub env: Env,
    pub client: TrustFallClient<'a>,
    pub id: u32,
    pub session: Address,
    pub seats: u32,
    pub rng: Rng,
}

type Plan = (Bytes, BytesN<32>, bots::Beliefs);

fn salt(env: &Env, rng: &mut Rng) -> BytesN<32> {
    let mut bytes = [0; 32];
    for chunk in bytes.chunks_mut(8) {
        chunk.copy_from_slice(&rng.next_u64().to_le_bytes());
    }
    BytesN::from_array(env, &bytes)
}

fn packed(env: &Env, log: &[u8]) -> Bytes {
    let mut bytes = Bytes::new(env);
    pack(log, |input, ticks| bytes.extend_from_array(&[input, ticks]));
    bytes
}

impl<'a> Table<'a> {
    /// One host with `bots` bot seats, started and with the first sky drawn.
    pub fn new(env: Env, contract: Address, rounds: u32, bots: u32, seed: u64) -> Self {
        env.mock_all_auths();
        env.ledger().set_timestamp(1_000);
        env.ledger().set_sequence_number(100);
        let client = TrustFallClient::new(&env, &contract);
        let (host, session) = (Address::generate(&env), Address::generate(&env));
        let mut rng = Rng::new(seed);
        let id = client.solo(&host, &session, &rounds, &bots, &salt(&env, &mut rng));
        let mut table = Self {
            env,
            client,
            id,
            session,
            seats: bots + 1,
            rng,
        };
        table.next_ledger();
        table.client.draw_sky(&id);
        table
    }

    pub fn next_ledger(&mut self) {
        self.pass(5);
    }

    pub fn pass(&mut self, seconds: u64) {
        let ledger = self.env.ledger();
        ledger.set_timestamp(ledger.timestamp() + seconds);
        ledger.set_sequence_number(ledger.sequence() + 1);
    }

    pub fn map(&self, round: u32) -> StarMap {
        read_map(&self.client.get_round(&self.id, &round).unwrap().sky)
    }

    pub fn plan(&mut self, round: u32) -> StdVec<Plan> {
        let map = self.map(round);
        (0..self.seats)
            .map(|_| {
                let (drawing, beliefs) = bots::draw(
                    &map,
                    Personality {
                        memory: 75,
                        mischief: 70,
                    },
                    &mut self.rng,
                );
                let mut bytes = [0; 16];
                let len = drawing.write_bytes(&mut bytes);
                let bytes = Bytes::from_slice(&self.env, &bytes[..len]);
                (bytes, salt(&self.env, &mut self.rng), beliefs)
            })
            .collect()
    }

    pub fn seal(&self, round: u32, plans: &[Plan]) {
        let mut seals = Vec::new(&self.env);
        for (seat, (drawing, salt, _)) in plans.iter().enumerate() {
            let seat = seat as u32;
            seals.push_back((
                seat,
                self.client
                    .seal_hash(&self.id, &round, &seat, drawing, salt),
            ));
        }
        self.client.commit(&self.id, &round, &self.session, &seals);
    }

    pub fn reveal(&self, round: u32, plans: &[Plan]) {
        let mut reveals = Vec::new(&self.env);
        for (seat, (drawing, salt, _)) in plans.iter().enumerate() {
            reveals.push_back((seat as u32, drawing.clone(), salt.clone()));
        }
        self.client
            .reveal(&self.id, &round, &self.session, &reveals);
    }

    pub fn world(&self, round: u32) -> World {
        crate::overlay(&self.client.get_round(&self.id, &round).unwrap()).2
    }

    pub fn play_round(&mut self, round: u32) {
        let plans = self.plan(round);
        self.seal(round, &plans);
        self.reveal(round, &plans);
        let world = self.world(round);
        for (seat, (_, _, beliefs)) in plans.iter().enumerate() {
            let log = bots::run(&world, beliefs, &mut self.rng);
            let logs = vec![&self.env, (seat as u32, packed(&self.env, &log))];
            self.client
                .submit_runs(&self.id, &round, &self.session, &logs);
        }
        self.next_ledger();
    }
}

fn table(rounds: u32, bots: u32, seed: u64) -> Table<'static> {
    let env = Env::default();
    let contract = env.register(TrustFall, ());
    Table::new(env, contract, rounds, bots, seed)
}

#[test]
fn a_full_match_settles_with_the_same_scores_the_game_shows() {
    let mut table = table(5, 3, 7);
    for round in 1..=5 {
        table.play_round(round);
        if round < 5 {
            table.client.draw_sky(&table.id);
        }
    }
    let winners = table.client.settle(&table.id);
    let game = table.client.get_match(&table.id).unwrap();

    // The host's record counts the host's own seat, not the bots they ran.
    let record = table.client.get_record(&game.seats.get_unchecked(0).player);
    assert_eq!(record.matches, 1);
    assert_eq!(record.wins, winners.contains(0u32) as u32);
    assert_eq!(record.points, game.totals.get_unchecked(0));

    let mut totals = [0; 4];
    for round in 1..=5 {
        let stored = table.client.get_round(&table.id, &round).unwrap();
        let map = read_map(&stored.sky);
        let drawings: StdVec<_> = stored
            .drawings
            .iter()
            .map(|d| read_drawing(&map, &d.unwrap()))
            .collect();
        let world = World::new(&map, &drawings);
        let runs: StdVec<_> = (0..4)
            .map(|seat| {
                // Unpack the stored log and replay it natively, as the Verify page does.
                let run = table.client.get_run(&table.id, &round, &seat).unwrap();
                let bytes: StdVec<u8> = run.log.iter().collect();
                let log: StdVec<u8> = bytes
                    .chunks(2)
                    .flat_map(|pair| std::iter::repeat_n(pair[0], pair[1] as usize))
                    .collect();
                let end = replay(&world, &log);
                assert_eq!((run.state_hash, run.exit_tick), (end.hash(), end.exit_tick));
                sim::RunResult::from(&end)
            })
            .collect();
        for (total, score) in totals
            .iter_mut()
            .zip(score_round(&map, &world, &drawings, &runs))
        {
            *total += score.total();
        }
    }
    assert_eq!(game.totals.iter().collect::<StdVec<_>>(), totals);
    let best = *totals.iter().max().unwrap();
    assert!(winners.iter().all(|seat| totals[seat as usize] == best));
    assert_eq!(
        table.client.try_settle(&table.id),
        Err(Ok(Error::AlreadyDone))
    );
}

/// The contract and the native sim must agree on any input, not just sensible ones.
#[test]
fn random_runs_replay_identically_in_the_contract() {
    for seed in 0..40 {
        let mut table = table(1, 5, seed);
        let plans = table.plan(1);
        table.seal(1, &plans);
        table.reveal(1, &plans);
        let world = table.world(1);
        for seat in 0..6 {
            let mut rng = Rng::new(seed * 10 + seat as u64);
            let mut log = StdVec::new();
            while log.len() < 1_200 {
                let input = rng.below(32) as u8;
                let ticks = (1 + rng.below(40) as usize).min(1_200 - log.len());
                log.extend(std::iter::repeat_n(input, ticks));
            }
            let logs = vec![&table.env, (seat, packed(&table.env, &log))];
            table
                .client
                .submit_runs(&table.id, &1, &table.session, &logs);
            let run = table.client.get_run(&table.id, &1, &seat).unwrap();
            let end = replay(&world, &log);
            assert_eq!((run.state_hash, run.broken), (end.hash(), end.broken));
        }
    }
}

#[test]
fn a_changed_drawing_or_a_borrowed_seal_is_refused() {
    let mut table = table(1, 1, 1);
    let plans = table.plan(1);
    table.seal(1, &plans);
    let (drawing, salt, _) = &plans[0];
    let reveal = |seat: u32, drawing: &Bytes, salt: &BytesN<32>| {
        let reveals = vec![&table.env, (seat, drawing.clone(), salt.clone())];
        table
            .client
            .try_reveal(&table.id, &1, &table.session, &reveals)
    };
    assert_eq!(reveal(0, &plans[1].0, salt), Err(Ok(Error::SealMismatch)));
    assert_eq!(reveal(1, drawing, salt), Err(Ok(Error::SealMismatch)));
    assert_eq!(reveal(0, drawing, salt), Ok(Ok(())));
    assert_eq!(reveal(0, drawing, salt), Err(Ok(Error::AlreadyDone)));
}

#[test]
fn an_illegal_drawing_cannot_be_revealed() {
    let mut table = table(1, 0, 1);
    let mut plans = table.plan(1);
    plans[0].0 = Bytes::from_array(&table.env, &[0, 19]);
    table.seal(1, &plans);
    let reveals = vec![&table.env, (0, plans[0].0.clone(), plans[0].1.clone())];
    let result = table
        .client
        .try_reveal(&table.id, &1, &table.session, &reveals);
    assert_eq!(result, Err(Ok(Error::BadDrawing)));
}

#[test]
fn nobody_can_reveal_while_others_may_still_seal() {
    let mut table = table(1, 1, 2);
    let plans = table.plan(1);
    let (drawing, salt, _) = plans[0].clone();
    let hash = table.client.seal_hash(&table.id, &1, &0, &drawing, &salt);
    table
        .client
        .commit(&table.id, &1, &table.session, &vec![&table.env, (0, hash)]);
    let reveals = vec![&table.env, (0, drawing, salt)];
    let early = table
        .client
        .try_reveal(&table.id, &1, &table.session, &reveals);
    assert_eq!(early, Err(Ok(Error::WrongPhase)));
    table.pass(91);
    table.client.reveal(&table.id, &1, &table.session, &reveals);
    let late = table
        .client
        .try_commit(&table.id, &1, &table.session, &vec![&table.env]);
    assert_eq!(late, Err(Ok(Error::WrongPhase)));
}

#[test]
fn a_missed_reveal_forfeits_the_round_but_not_the_match() {
    let mut table = table(2, 1, 3);
    let plans = table.plan(1);
    table.seal(1, &plans);
    let (drawing, salt, _) = plans[1].clone();
    table.client.reveal(
        &table.id,
        &1,
        &table.session,
        &vec![&table.env, (1, drawing, salt)],
    );
    assert_eq!(
        table.client.try_draw_sky(&table.id),
        Err(Ok(Error::WrongPhase))
    );
    table.pass(121);
    table.client.draw_sky(&table.id);

    table.play_round(2);
    assert_eq!(
        table.client.try_settle(&table.id),
        Err(Ok(Error::WrongPhase)),
        "round 1 runs may still come"
    );
    table.pass(241);
    table.client.settle(&table.id);
    let round = table.client.get_round(&table.id, &1).unwrap();
    assert_eq!(round.drawings.get_unchecked(0), None);
}

#[test]
fn the_sky_waits_for_a_later_ledger() {
    let mut table = table(2, 0, 4);
    let plans = table.plan(1);
    table.seal(1, &plans);
    table.reveal(1, &plans);
    assert_eq!(
        table.client.try_draw_sky(&table.id),
        Err(Ok(Error::TooEarly))
    );
    table.next_ledger();
    let seed = table.client.draw_sky(&table.id);
    assert_ne!(seed, table.client.get_round(&table.id, &1).unwrap().seed);
}

#[test]
fn seats_belong_to_their_session_key() {
    let env = Env::default();
    env.mock_all_auths();
    let client = TrustFallClient::new(&env, &env.register(TrustFall, ()));
    let seal = BytesN::from_array(&env, &[1; 32]);
    let (host, host_key) = (Address::generate(&env), Address::generate(&env));
    let id = client.create(&host, &host_key, &5, &seal);
    let (guest, guest_key) = (Address::generate(&env), Address::generate(&env));
    assert_eq!(client.join(&id, &guest, &guest_key, &seal), 1);
    assert_eq!(
        client.try_join(&id, &guest, &guest_key, &seal),
        Err(Ok(Error::AlreadyJoined))
    );
    assert_eq!(
        client.try_start(&id, &guest_key, &0),
        Err(Ok(Error::NotYourSeat))
    );
    assert_eq!(
        client.try_start(&id, &host_key, &5),
        Err(Ok(Error::SeatsFull))
    );
    client.start(&id, &host_key, &1);
    assert_eq!(
        client.try_join(&id, &Address::generate(&env), &guest_key, &seal),
        Err(Ok(Error::AlreadyStarted))
    );
    let reveals = vec![&env, (1, Bytes::new(&env), seal.clone())];
    assert_eq!(
        client.try_reveal(&id, &0, &host_key, &reveals),
        Err(Ok(Error::NotYourSeat))
    );
}

/// Two humans and a bot: every human salt shapes the first sky, and a no-show only delays it.
#[test]
fn players_reveal_their_entry_salts_before_the_first_sky() {
    let env = Env::default();
    env.mock_all_auths();
    let client = TrustFallClient::new(&env, &env.register(TrustFall, ()));
    let none = Bytes::new(&env);
    let salts = [1, 2].map(|n| BytesN::from_array(&env, &[n; 32]));
    let keys = [0; 2].map(|_| Address::generate(&env));
    let seal = |n: usize| client.seal_hash(&0, &0, &0, &none, &salts[n]);
    let id = client.create(&keys[0], &keys[0], &1, &seal(0));
    client.join(&id, &keys[1], &keys[1], &seal(1));
    let reveal = |n: usize| {
        let reveals = vec![&env, (n as u32, none.clone(), salts[n].clone())];
        client.try_reveal(&id, &0, &keys[n], &reveals)
    };
    assert_eq!(
        reveal(0),
        Err(Ok(Error::WrongPhase)),
        "seats are still open"
    );
    client.start(&id, &keys[0], &1);
    assert_eq!(reveal(0), Ok(Ok(())));
    assert_eq!(
        client.try_draw_sky(&id),
        Err(Ok(Error::WrongPhase)),
        "player 2 is missing"
    );
    env.ledger().set_timestamp(31);
    env.ledger().set_sequence_number(10);
    client.draw_sky(&id);
    assert_eq!(client.get_match(&id).unwrap().round, 1);
}

#[test]
fn match_setup_is_validated() {
    let env = Env::default();
    env.mock_all_auths();
    let client = TrustFallClient::new(&env, &env.register(TrustFall, ()));
    let (host, seal) = (Address::generate(&env), BytesN::from_array(&env, &[1; 32]));
    assert_eq!(
        client.try_create(&host, &host, &0, &seal),
        Err(Ok(Error::BadRoundCount))
    );
    assert_eq!(
        client.try_create(&host, &host, &6, &seal),
        Err(Ok(Error::BadRoundCount))
    );
    assert_eq!(
        client.try_solo(&host, &host, &5, &6, &seal),
        Err(Ok(Error::SeatsFull))
    );
    assert_eq!(client.try_settle(&99), Err(Ok(Error::NoSuchMatch)));
}

#[test]
fn only_one_run_per_seat_and_only_in_the_run_window() {
    let mut table = table(1, 0, 5);
    let logs = vec![&table.env, (0, Bytes::from_array(&table.env, &[2, 60]))];
    let submit = |t: &Table| t.client.try_submit_runs(&t.id, &1, &t.session, &logs);
    assert_eq!(submit(&table), Err(Ok(Error::WrongPhase)));
    let plans = table.plan(1);
    table.seal(1, &plans);
    table.reveal(1, &plans);
    let bad = vec![&table.env, (0, Bytes::from_array(&table.env, &[2, 0]))];
    assert_eq!(
        table
            .client
            .try_submit_runs(&table.id, &1, &table.session, &bad),
        Err(Ok(Error::BadLog))
    );
    assert_eq!(submit(&table), Ok(Ok(())));
    assert_eq!(table.env.events().all().events().len(), 1);
    assert_eq!(submit(&table), Err(Ok(Error::AlreadyDone)));
}

/// Real metered cost of the compiled contract, printed for the README.
#[test]
#[ignore = "needs `stellar contract build` first; CI runs it with --ignored"]
fn every_call_fits_in_one_transaction() {
    // Stay well inside the 400M instruction network limit.
    const BUDGET: u64 = 300_000_000;
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../target/wasm32v1-none/contract/trust_fall.wasm"
    );
    let wasm = std::fs::read(path).expect("build the contract first");
    std::println!("wasm: {} KB", wasm.len() / 1024);
    let env = Env::default();
    let contract = env.register(wasm.as_slice(), ());
    let mut table = Table::new(env, contract, 2, 5, 11);
    let measure = |t: &Table, name: &str| {
        let used = t.env.cost_estimate().resources();
        std::println!(
            "{name}: {:.1}M instructions, {} KB memory, {} B written",
            used.instructions as f64 / 1e6,
            used.mem_bytes / 1024,
            used.write_bytes
        );
        assert!(
            (used.instructions as u64) < BUDGET,
            "{name} is too expensive"
        );
    };
    measure(&table, "draw_sky");
    // The most crowded overlay: six players with eight bridges each.
    let map = table.map(1);
    let edges: StdVec<_> = bots::legal_edges(&map).collect();
    let mut plans = table.plan(1);
    for (seat, plan) in plans.iter_mut().enumerate() {
        let picks: StdVec<_> = (0..8)
            .map(|i| edges[(seat * 7 + i) % edges.len()])
            .collect();
        let drawing = sim::Drawing::from_edges(&map, &picks).unwrap();
        let mut bytes = [0; 16];
        let len = drawing.write_bytes(&mut bytes);
        plan.0 = Bytes::from_slice(&table.env, &bytes[..len]);
    }
    table.seal(1, &plans);
    measure(&table, "commit x6");
    table.reveal(1, &plans);
    measure(&table, "reveal x6");
    std::println!("bridges in the overlay: {}", table.world(1).bridges().len());
    let world = table.world(1);
    let submit = |seat: u32, name: &str, log: &[u8]| {
        let logs = vec![&table.env, (seat, packed(&table.env, log))];
        table
            .client
            .submit_runs(&table.id, &1, &table.session, &logs);
        measure(&table, name);
    };
    let good = bots::run(&world, &bots::Beliefs::perfect(&map), &mut Rng::new(1));
    submit(
        0,
        &std::format!("a clean run ({} ticks)", good.len()),
        &good,
    );
    submit(1, "20 s of running and falling", &[sim::INPUT_RIGHT; 1_200]);
    submit(2, "20 s standing still", &[0; 1_200]);
    let hopping: StdVec<u8> = (0..1_200)
        .map(|t| if t % 2 == 0 { sim::INPUT_JUMP } else { 0 })
        .collect();
    submit(3, "20 s of nonstop jumping (worst case)", &hopping);
    table.next_ledger();
    table.client.draw_sky(&table.id);
    measure(&table, "draw_sky");
    table.play_round(2);
    table.pass(300);
    table.client.settle(&table.id);
    measure(&table, "settle (2 rounds, 6 seats)");
}

#[test]
fn browsers_compute_the_same_seal() {
    let env = Env::default();
    let client = TrustFallClient::new(&env, &env.register(TrustFall, ()));
    let (drawing, salt) = ([0, 3, 3, 8], [7; 32]);
    for (match_id, round, seat) in [(0, 0, 0), (9, 0, 2), (9, 1, 2), (1 << 20, 5, 5)] {
        let sealed = client.seal_hash(
            &match_id,
            &round,
            &seat,
            &Bytes::from_array(&env, &drawing),
            &BytesN::from_array(&env, &salt),
        );
        let browser = room::seal_hash(match_id, round, seat, &drawing, &salt);
        assert_eq!(sealed.to_array().as_slice(), browser);
    }
}
