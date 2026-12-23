//! Trust Fall on Stellar.
//!
//! The contract is the referee: it holds sealed drawings, turns everyone's salts into the next
//! sky, replays every run with the same `sim` crate the game uses, and settles the match. No
//! step needs an admin; anything that is not a player's own move can be called by anyone.
#![no_std]

mod events;
mod types;

#[cfg(test)]
mod test;

pub use types::{Error, Key, Match, Record, Round, Run, Seat};

use sim::map::MAP_BYTES;
use sim::{
    Drawing, MAX_PLAYERS, RoundScore, RunResult, StarMap, World, replay_packed, score_round,
};
use soroban_sdk::{Address, Bytes, BytesN, Env, Vec, contract, contractimpl, vec};

pub const MAX_ROUNDS: u32 = 5;

/// Seconds after a sky is drawn. Finishing a step early moves the round on early; the deadlines
/// only matter when somebody goes missing.
const COMMIT_SECONDS: u64 = 90;
const REVEAL_SECONDS: u64 = 120;
const RUN_SECONDS: u64 = 240;

/// About 30 days at 5 seconds per ledger.
const KEEP_LEDGERS: u32 = 30 * 17_280;

#[contract]
pub struct TrustFall;

#[contractimpl]
impl TrustFall {
    /// Opens a match with the host in seat 0. `seal` hides the host's round-0 salt (see
    /// [`Self::seal_hash`]).
    pub fn create(
        env: Env,
        host: Address,
        session: Address,
        rounds: u32,
        seal: BytesN<32>,
    ) -> Result<u32, Error> {
        host.require_auth();
        let mut game = new_match(&env, rounds)?;
        let mut entry = entry_round(&env);
        add_seat(&mut game, &mut entry, &host, &session, false, Some(seal));
        let match_id = next_id(&env);
        events::MatchCreated {
            match_id,
            host,
            rounds,
        }
        .publish(&env);
        save_match(&env, match_id, &game);
        save_round(&env, match_id, 0, &entry);
        Ok(match_id)
    }

    /// Opens and starts a match against bots in one call.
    ///
    /// With a single human there is nobody to hide the first salt from, so it is given in the
    /// open; the later ledger's randomness in `draw_sky` is what the host cannot choose.
    pub fn solo(
        env: Env,
        host: Address,
        session: Address,
        rounds: u32,
        bots: u32,
        salt: BytesN<32>,
    ) -> Result<u32, Error> {
        host.require_auth();
        let mut game = new_match(&env, rounds)?;
        let mut entry = entry_round(&env);
        add_seat(&mut game, &mut entry, &host, &session, false, None);
        entry.salts.set(0, Some(salt));
        entry.revealed_at = env.ledger().sequence();
        let match_id = next_id(&env);
        events::MatchCreated {
            match_id,
            host,
            rounds,
        }
        .publish(&env);
        lock_seats(&env, match_id, &mut game, &mut entry, bots)?;
        save_match(&env, match_id, &game);
        save_round(&env, match_id, 0, &entry);
        Ok(match_id)
    }

    /// Takes a seat. This is the only call a player signs with their own account; `session`
    /// signs the rest of this match.
    pub fn join(
        env: Env,
        match_id: u32,
        player: Address,
        session: Address,
        seal: BytesN<32>,
    ) -> Result<u32, Error> {
        player.require_auth();
        let mut game = load_match(&env, match_id)?;
        if game.started {
            return Err(Error::AlreadyStarted);
        }
        if game.seats.len() >= MAX_PLAYERS as u32 {
            return Err(Error::SeatsFull);
        }
        if game.seats.iter().any(|seat| seat.player == player) {
            return Err(Error::AlreadyJoined);
        }
        let mut entry = load_round(&env, match_id, 0)?;
        let seat = add_seat(&mut game, &mut entry, &player, &session, false, Some(seal));
        events::PlayerJoined {
            match_id,
            seat,
            player,
        }
        .publish(&env);
        save_match(&env, match_id, &game);
        save_round(&env, match_id, 0, &entry);
        Ok(seat)
    }

    /// Fills up with `bots` seats run by the host, locks the seats and opens the first reveal.
    pub fn start(env: Env, match_id: u32, session: Address, bots: u32) -> Result<(), Error> {
        session.require_auth();
        let mut game = load_match(&env, match_id)?;
        if game.started {
            return Err(Error::AlreadyStarted);
        }
        require_seat(&game, 0, &session)?;
        let mut entry = load_round(&env, match_id, 0)?;
        entry.reveal_until = env.ledger().timestamp() + REVEAL_SECONDS - COMMIT_SECONDS;
        lock_seats(&env, match_id, &mut game, &mut entry, bots)?;
        save_match(&env, match_id, &game);
        save_round(&env, match_id, 0, &entry);
        Ok(())
    }

    /// Seals drawings for the current round, one `(seat, hash)` per seat this session controls.
    pub fn commit(
        env: Env,
        match_id: u32,
        round: u32,
        session: Address,
        seals: Vec<(u32, BytesN<32>)>,
    ) -> Result<(), Error> {
        session.require_auth();
        let game = load_match(&env, match_id)?;
        let mut current = load_round(&env, match_id, round)?;
        if round == 0 || env.ledger().timestamp() > current.commit_until {
            return Err(Error::WrongPhase);
        }
        for (seat, hash) in seals.iter() {
            require_seat(&game, seat, &session)?;
            if current.commits.get_unchecked(seat).is_some() {
                return Err(Error::AlreadyDone);
            }
            current.commits.set(seat, Some(hash.clone()));
            events::Sealed {
                match_id,
                round,
                seat,
                hash,
            }
            .publish(&env);
        }
        save_round(&env, match_id, round, &current);
        Ok(())
    }

    /// Opens sealed drawings, one `(seat, drawing, salt)` per seat this session controls.
    ///
    /// Only possible once nobody can seal any more, so no one can draw after peeking.
    pub fn reveal(
        env: Env,
        match_id: u32,
        round: u32,
        session: Address,
        reveals: Vec<(u32, Bytes, BytesN<32>)>,
    ) -> Result<(), Error> {
        session.require_auth();
        let game = load_match(&env, match_id)?;
        let mut current = load_round(&env, match_id, round)?;
        if !game.started
            || !sealing_is_over(&env, &current)
            || env.ledger().timestamp() > current.reveal_until
        {
            return Err(Error::WrongPhase);
        }
        let map = (round > 0).then(|| read_map(&current.sky));
        for (seat, drawing, salt) in reveals.iter() {
            require_seat(&game, seat, &session)?;
            if current.salts.get_unchecked(seat).is_some() {
                return Err(Error::AlreadyDone);
            }
            let hash = Self::seal_hash(
                env.clone(),
                match_id,
                round,
                seat,
                drawing.clone(),
                salt.clone(),
            );
            if current.commits.get_unchecked(seat) != Some(hash) {
                return Err(Error::SealMismatch);
            }
            if let Some(map) = &map {
                read_drawing(map, &drawing).ok_or(Error::BadDrawing)?;
                current.drawings.set(seat, Some(drawing));
            }
            current.salts.set(seat, Some(salt));
            events::Revealed {
                match_id,
                round,
                seat,
            }
            .publish(&env);
        }
        current.revealed_at = env.ledger().sequence();
        save_round(&env, match_id, round, &current);
        Ok(())
    }

    /// Draws the next round's sky from every revealed salt plus randomness from a ledger that
    /// did not exist while anyone could still seal or reveal. Anyone can call this.
    ///
    /// Players who missed the reveal deadline forfeit the round, so holding a salt back to steer
    /// the result costs a round and gains nothing.
    pub fn draw_sky(env: Env, match_id: u32) -> Result<BytesN<32>, Error> {
        let mut game = load_match(&env, match_id)?;
        let current = load_round(&env, match_id, game.round)?;
        if !game.started || game.round >= game.rounds || !reveals_are_over(&env, &current) {
            return Err(Error::WrongPhase);
        }
        if env.ledger().sequence() <= current.revealed_at {
            return Err(Error::TooEarly);
        }

        let mut entropy = Bytes::new(&env);
        entropy.extend_from_array(&match_id.to_be_bytes());
        entropy.extend_from_array(&game.round.to_be_bytes());
        for (seat, salt) in current.salts.iter().enumerate() {
            match salt {
                Some(salt) => entropy.append(&salt.into()),
                None if game.seats.get_unchecked(seat as u32).bot && game.round == 0 => {}
                None => {
                    let (round, seat) = (game.round, seat as u32);
                    events::Forfeited {
                        match_id,
                        round,
                        seat,
                    }
                    .publish(&env);
                }
            }
        }
        let network: BytesN<32> = env.prng().r#gen();
        entropy.append(&network.into());
        let seed: BytesN<32> = env.crypto().sha256(&entropy).into();

        game.round += 1;
        let sky = Bytes::from_array(&env, &StarMap::generate(&seed.to_array()).to_bytes());
        let next = empty_round(&env, seed.clone(), sky, game.seats.len());
        save_round(&env, match_id, game.round, &next);
        save_match(&env, match_id, &game);
        events::SkyDrawn {
            match_id,
            round: game.round,
            seed: seed.clone(),
            ledger: env.ledger().sequence(),
        }
        .publish(&env);
        Ok(seed)
    }

    /// Replays runs tick by tick and stores what really happened, one `(seat, packed log)` per
    /// seat this session controls.
    pub fn submit_runs(
        env: Env,
        match_id: u32,
        round: u32,
        session: Address,
        logs: Vec<(u32, Bytes)>,
    ) -> Result<(), Error> {
        session.require_auth();
        let game = load_match(&env, match_id)?;
        let current = load_round(&env, match_id, round)?;
        if round == 0
            || !reveals_are_over(&env, &current)
            || env.ledger().timestamp() > current.run_until
        {
            return Err(Error::WrongPhase);
        }
        let (_, _, world) = overlay(&current);
        for (seat, log) in logs.iter() {
            require_seat(&game, seat, &session)?;
            let key = Key::Run(match_id, round, seat);
            if env.storage().persistent().has(&key) {
                return Err(Error::AlreadyDone);
            }
            let end = replay_packed(&world, log.iter()).map_err(|_| Error::BadLog)?;
            let run = Run {
                exit_tick: end.exit_tick,
                broken: end.broken,
                ticks: end.tick,
                state_hash: end.hash(),
                log,
            };
            events::RunVerified {
                match_id,
                round,
                seat,
                exit_tick: run.exit_tick,
                ticks: run.ticks,
                state_hash: run.state_hash,
            }
            .publish(&env);
            save(&env, &key, &run);
        }
        Ok(())
    }

    /// Scores every round from the revealed drawings and replayed runs, and names the winner.
    /// Anyone can call this, and nobody can change the outcome.
    pub fn settle(env: Env, match_id: u32) -> Result<Vec<u32>, Error> {
        let mut game = load_match(&env, match_id)?;
        if !game.winners.is_empty() {
            return Err(Error::AlreadyDone);
        }
        if !game.started || game.round < game.rounds {
            return Err(Error::WrongPhase);
        }

        let seats = game.seats.len();
        let mut standings = [Standing::default(); MAX_PLAYERS];
        for round in 1..=game.rounds {
            let current = load_round(&env, match_id, round)?;
            if !reveals_are_over(&env, &current) {
                return Err(Error::WrongPhase);
            }
            let mut runs = [RunResult::default(); MAX_PLAYERS];
            for seat in 0..seats {
                match Self::get_run(env.clone(), match_id, round, seat) {
                    Some(run) => {
                        runs[seat as usize] = RunResult {
                            exit_tick: run.exit_tick,
                            broken: run.broken,
                        }
                    }
                    None if env.ledger().timestamp() <= current.run_until => {
                        return Err(Error::WrongPhase);
                    }
                    None => {}
                }
            }
            let (map, drawings, world) = overlay(&current);
            let scores = score_round(
                &map,
                &world,
                &drawings[..seats as usize],
                &runs[..seats as usize],
            );
            let mut points = Vec::new(&env);
            for seat in 0..seats as usize {
                standings[seat].add(&scores[seat], &runs[seat]);
                points.push_back(scores[seat].total());
            }
            events::RoundScored {
                match_id,
                round,
                points,
            }
            .publish(&env);
        }

        let best = standings[..seats as usize]
            .iter()
            .max()
            .copied()
            .unwrap_or_default();
        let mut winners = vec![&env];
        for (standing, seat) in standings.iter().zip(game.seats.iter()) {
            let won = *standing == best;
            if won {
                game.winners.push_back(game.totals.len());
                winners.push_back(seat.player.clone());
            }
            game.totals.push_back(standing.points);
            if !seat.bot {
                add_to_record(&env, seat.player, standing.points, won);
            }
        }
        save_match(&env, match_id, &game);
        events::MatchSettled {
            match_id,
            winners,
            totals: game.totals,
        }
        .publish(&env);
        Ok(game.winners)
    }

    /// The hash that seals a drawing. The match, round and seat are part of it, so a copied seal
    /// is useless to anyone else. Round 0 seals only a salt, before the match id and seat exist.
    pub fn seal_hash(
        env: Env,
        match_id: u32,
        round: u32,
        seat: u32,
        drawing: Bytes,
        salt: BytesN<32>,
    ) -> BytesN<32> {
        let mut message = Bytes::new(&env);
        message.extend_from_array(&round.to_be_bytes());
        if round > 0 {
            message.extend_from_array(&match_id.to_be_bytes());
            message.extend_from_array(&seat.to_be_bytes());
        }
        message.append(&salt.into());
        message.append(&drawing);
        env.crypto().sha256(&message).into()
    }

    pub fn get_match(env: Env, match_id: u32) -> Option<Match> {
        env.storage().persistent().get(&Key::Match(match_id))
    }

    pub fn get_round(env: Env, match_id: u32, round: u32) -> Option<Round> {
        env.storage().persistent().get(&Key::Round(match_id, round))
    }

    pub fn get_run(env: Env, match_id: u32, round: u32, seat: u32) -> Option<Run> {
        env.storage()
            .persistent()
            .get(&Key::Run(match_id, round, seat))
    }

    /// Matches, wins and points of an account, over every settled match.
    pub fn get_record(env: Env, player: Address) -> Record {
        env.storage()
            .persistent()
            .get(&Key::Record(player))
            .unwrap_or_default()
    }
}

/// Orders players by points, then most exits, then least total time to the exit.
#[derive(Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
struct Standing {
    points: u32,
    exits: u32,
    time: core::cmp::Reverse<u32>,
}

impl Standing {
    fn add(&mut self, score: &RoundScore, run: &RunResult) {
        self.points += score.total();
        self.exits += (run.exit_tick > 0) as u32;
        self.time.0 += run.exit_tick;
    }
}

fn add_to_record(env: &Env, player: Address, points: u32, won: bool) {
    let mut record = TrustFall::get_record(env.clone(), player.clone());
    record.matches += 1;
    record.wins += won as u32;
    record.points += points;
    save(env, &Key::Record(player), &record);
}

fn next_id(env: &Env) -> u32 {
    let storage = env.storage().instance();
    let id = storage.get(&Key::NextId).unwrap_or(1);
    storage.set(&Key::NextId, &(id + 1));
    storage.extend_ttl(KEEP_LEDGERS / 2, KEEP_LEDGERS);
    id
}

fn new_match(env: &Env, rounds: u32) -> Result<Match, Error> {
    if !(1..=MAX_ROUNDS).contains(&rounds) {
        return Err(Error::BadRoundCount);
    }
    Ok(Match {
        seats: Vec::new(env),
        rounds,
        round: 0,
        started: false,
        totals: Vec::new(env),
        winners: Vec::new(env),
    })
}

/// Round 0 has no sky; it only gathers the salts behind the first one.
fn entry_round(env: &Env) -> Round {
    empty_round(env, BytesN::from_array(env, &[0; 32]), Bytes::new(env), 0)
}

fn lock_seats(
    env: &Env,
    match_id: u32,
    game: &mut Match,
    entry: &mut Round,
    bots: u32,
) -> Result<(), Error> {
    if game.seats.len().saturating_add(bots) > MAX_PLAYERS as u32 {
        return Err(Error::SeatsFull);
    }
    let host = game.seats.get_unchecked(0);
    for _ in 0..bots {
        add_seat(game, entry, &host.player, &host.session, true, None);
    }
    game.started = true;
    events::MatchStarted {
        match_id,
        seats: game.seats.len(),
        bots,
    }
    .publish(env);
    Ok(())
}

fn add_seat(
    game: &mut Match,
    entry: &mut Round,
    player: &Address,
    session: &Address,
    bot: bool,
    seal: Option<BytesN<32>>,
) -> u32 {
    game.seats.push_back(Seat {
        player: player.clone(),
        session: session.clone(),
        bot,
    });
    entry.commits.push_back(seal);
    entry.salts.push_back(None);
    entry.drawings.push_back(None);
    game.seats.len() - 1
}

fn empty_round(env: &Env, seed: BytesN<32>, sky: Bytes, seats: u32) -> Round {
    let now = env.ledger().timestamp();
    let mut round = Round {
        seed,
        sky,
        commits: Vec::new(env),
        salts: Vec::new(env),
        drawings: Vec::new(env),
        commit_until: now + COMMIT_SECONDS,
        reveal_until: now + REVEAL_SECONDS,
        run_until: now + RUN_SECONDS,
        revealed_at: 0,
    };
    for _ in 0..seats {
        round.commits.push_back(None);
        round.salts.push_back(None);
        round.drawings.push_back(None);
    }
    round
}

fn sealing_is_over(env: &Env, round: &Round) -> bool {
    // Round 0 closes when the match starts, which `reveal` and `draw_sky` check.
    round.sky.is_empty()
        || round.commits.iter().all(|c| c.is_some())
        || env.ledger().timestamp() > round.commit_until
}

fn reveals_are_over(env: &Env, round: &Round) -> bool {
    let all_shown = round
        .commits
        .iter()
        .zip(round.salts.iter())
        .all(|(c, s)| c.is_none() || s.is_some());
    (sealing_is_over(env, round) && all_shown) || env.ledger().timestamp() > round.reveal_until
}

fn require_seat(game: &Match, seat: u32, session: &Address) -> Result<(), Error> {
    match game.seats.get(seat) {
        Some(taken) if taken.session == *session => Ok(()),
        _ => Err(Error::NotYourSeat),
    }
}

fn read_map(sky: &Bytes) -> StarMap {
    let mut bytes = [0; MAP_BYTES];
    sky.copy_into_slice(&mut bytes);
    StarMap::from_bytes(&bytes)
}

fn read_drawing(map: &StarMap, bytes: &Bytes) -> Option<Drawing> {
    let mut buffer = [0; 2 * sim::MAX_DRAWN];
    let len = bytes.len() as usize;
    let slice = buffer.get_mut(..len)?;
    bytes.copy_into_slice(slice);
    Drawing::from_bytes(map, slice).ok()
}

/// Rebuilds exactly the sky the players ran on.
fn overlay(round: &Round) -> (StarMap, [Option<Drawing>; MAX_PLAYERS], World) {
    let map = read_map(&round.sky);
    let mut drawings = [None; MAX_PLAYERS];
    for (slot, bytes) in drawings.iter_mut().zip(round.drawings.iter()) {
        *slot = bytes.and_then(|bytes| read_drawing(&map, &bytes));
    }
    let world = World::new(&map, &drawings);
    (map, drawings, world)
}

fn load_match(env: &Env, id: u32) -> Result<Match, Error> {
    env.storage()
        .persistent()
        .get(&Key::Match(id))
        .ok_or(Error::NoSuchMatch)
}

fn load_round(env: &Env, id: u32, round: u32) -> Result<Round, Error> {
    env.storage()
        .persistent()
        .get(&Key::Round(id, round))
        .ok_or(Error::WrongPhase)
}

fn save_match(env: &Env, id: u32, game: &Match) {
    save(env, &Key::Match(id), game);
}

fn save_round(env: &Env, id: u32, number: u32, round: &Round) {
    save(env, &Key::Round(id, number), round);
}

fn save<T: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &Key, value: &T) {
    let storage = env.storage().persistent();
    storage.set(key, value);
    storage.extend_ttl(key, KEEP_LEDGERS / 2, KEEP_LEDGERS);
}
