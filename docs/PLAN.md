# Trust Fall: recovery plan

Written Dec 23, 2026. Deadline: Dec 29, 21:00 WAT. `docs/PRD.md` is still the spec; anything here that changes it is listed under "Rule changes" and needs El-praise's OK.

## Where we are

Done and merged: M1 (sim, WASM, one placeholder round, CI). Not started: contract, server, bots, Flash, Build, results, passkeys, deploy. By the PRD's dates, M2 and M3 should already be finished.

## What is wrong today

### The game (measured on the current sim)

| Problem | Evidence |
|---|---|
| There are no decisions. | Holding right and nothing else reaches the exit at tick 241 (4.0 s), with 0 fakes and 0 falls. At a fork the sim picks the flattest bridge, and that one is always real. |
| Bridges are optional. | With every bridge deleted, the exit can still be reached at tick 214 (3.6 s) by jumping star to star. That beats the bridge route. |
| The round is over too fast. | A 4 s run on a 25 s timer. One fall costs almost nothing. |
| The actual idea is missing. | No Flash, no Build, no other players. Nothing to remember and nobody to bluff. |

### The look (current build next to `images/run-phase-target.jpg`)

| Now | Target |
|---|---|
| Runner is a 30 px ball with no arms or legs | Rock creature about 85 px tall in a clear running pose |
| Glow is two flat circles with hard edges | Soft bloom that fades into the sky |
| Stars are blown-out white | Ice-blue gradient, rounded points, bright rim |
| Bridges stick out past the ledges and miss at the lower corners | Trusses that end cleanly at the ledge |
| One sound-free, nearly still scene | Run cycle, landing squash, dust, shake on a shatter, portal swirl, sound |
| HUD shows "Deterministic WASM Sim", tick count and state hash | Sealed chip, round and timer, player scores |
| Phone portrait: the field fills about a quarter of the screen, the HUD is cut off, no touch controls | Playable on a phone |

## Rule changes

1. **Lower the jump.** Take-off speed 12 -> 7 px/tick. On the current star map this makes the exit unreachable without bridges. The jump stays useful for hopping off a bridge you stop trusting.
2. **You choose at forks.** Add Up and Down input bits. At a ledge with several bridges, Up takes the highest, Down the lowest, neither the flattest.
3. **Real bridges are always in the run, even if nobody drew them.** As the PRD reads now, a route edge that everyone forgets does not exist, and the round cannot be won.
4. **+1 for each real bridge you draw,** on top of +3 for a perfect copy. Without it, rule 3 leaves no reason to draw a real bridge unless you get all of them. Each of your 8 slots becomes a choice: safe +1, or a fake worth +2 per victim.
5. **Fakes break per runner, not for everyone.** Otherwise one player's run cannot be replayed alone on-chain. It also fits the "everyone is a ghost" rule. You get +2 at most once per runner per fake, and never for falling through your own.
6. **Phones play in landscape for the whole match.** One layout, bigger stars to tap.
7. **A clean run should take 8 to 12 s:** slower runner and longer routes. A fall then hurts, and most replays stay under about 720 ticks.

### Star maps must pass these tests
Rounds come from a seeded generator in `crates/sim`. A map is rejected and rerolled if any of these fail:
- a real route from start to exit exists;
- the exit cannot be reached with all bridges removed;
- holding one direction does not win;
- the real route has at least 3 forks where a believable fake could go;
- stars are far enough apart to tap, and no bridge is too steep to run.

## The full game, screen by screen

| Screen | What the player does | What makes it feel good |
|---|---|---|
| Landing | Enter a name, press **Play vs bots** or **Join with code** | The real game runs behind the title with bots falling through fakes |
| Lobby | See 2-6 runners standing on stars, add bots, share the code | Each joiner drops in and lands with their scarf colour |
| Flash (4 s) | Memorise | Gold edges draw in one by one, hold, then dissolve to dust. A ring counts down |
| Build (30 s) | Drag star to star, tap a line to remove it, press **Seal path** | Lines snap and hum. x/8 counter. Rivals' locks click shut as they seal |
| Shuffle (2-3 s) | Watch | Everyone's lines fly in and stack into one identical ice-blue web. This hides the chain wait |
| Run (25 s) | Run, jump, pick forks | 3-2-1-GO. Shatter = short freeze, shake, shards, fall |
| Round results | See who fooled whom | The real constellation relights in gold. Fakes turn red with the name of whoever drew them. Points count up |
| Final | Standings, winner, **Verify** | Winner on the exit star, "Replayed by the contract" with the tx link |
| Verify | Read the timeline | Commits, reveals, seed, replay, settled, each with a tx link |

The results reveal is the social payoff of the whole game ("that was YOUR bridge?!"), so it gets real time, not leftovers.

## Art plan

- Draw the runner as SVG parts: body, eyes, upper and lower arms, upper and lower legs. The scarf is a chain that follows the body, tinted per player. Poses: idle, run, jump, fall, land, respawn.
- Draw the runner about 1.8x bigger than now. The sim hitbox does not change.
- Star, ledge, truss segment with end caps, shards, portal and sign are also SVG parts, all packed into one atlas (PNG + JSON) by a script.
- Sky: painted navy gradient with soft nebula, and three star layers with slight parallax.
- Bloom is a pre-blurred glow sprite with additive blending, so it stays cheap on phones.
- Split `RunScene.ts` (890 lines) into sky, stars, bridges, runner, effects and input.
- Smooth the motion between 60 Hz ticks so it looks right on 120 Hz screens.
- One display font for title, timer and scores. All debug text goes behind `?debug=1`.
- Sound: step, jump, land, crack, fall, seal, gold reveal, win, plus a mute button.

Done when a screenshot of a live run can sit next to `run-phase-target.jpg` and hold up.

## Order of work

Each row ends with something playable or checkable, and each is one or a few small PRs with tests.

| Date | Deliver | Done when |
|---|---|---|
| **Wed 23** | Contract cost test first: wrap the sim in a bare contract and measure one 1,500-tick replay with 56 bridges. Then rule changes 1, 2, 5, 7 and the map generator. | We have a real cost number; 10,000 generated maps pass every map test |
| **Thu 24** | New run scene art, runner animation, effects, sound, touch controls | El-praise says the run looks and feels right |
| **Fri 25** | Full 5-round match vs bots in the browser: Flash, Build, Shuffle, Run, Results, Final. Deploy it to trustfall.eldevode.dev | A stranger can open the link and finish a match. **From here on we can always submit** |
| **Sat 26** | Contract on testnet: commit, reveal, deadline, seed, submit_run, settle, events. Wired into the match, plus the Verify page | A match against bots ends with a real settled transaction |
| **Sun 27** | Rust WebSocket server: lobby codes, 2-6 players, relay, reconnect | Two devices finish a match together |
| **Mon 28** | Passkey sign-in and sponsored fees. README, docker compose, demo video | Judge path works on a clean machine |
| **Tue 29** | Bug fixes only until noon. Submit by 15:00 | Submitted, with 6 hours spare |

The match-vs-bots build comes before the contract and the server because judges mostly play alone, and because it is the first point at which we have a whole game.

### If a day slips, cut in this order
1. Leaderboard
2. Passkeys: use a throwaway key made in the browser and funded on testnet. Still no wallet and no prompts
3. Online multiplayer: 2-6 seats with bots, plus async ghost runs (PRD section 12)

Never cut: the look, the match vs bots, the on-chain replay.

### Out for this submission
Prize pot, ML-DSA, NFT skins. Postgres too: live lobbies sit in server memory and results live on-chain.

## Contract notes

- **Cost is the biggest unknown.** The PRD's 96k-243k instructions per tick came from a different sim. At the high end, 1,500 ticks is about 372M of the PRD's 400M limit, and we have not confirmed that limit for Protocol 30. The sim also recomputes every bridge's endpoints on every tick; caching them is the first optimisation.
- **Verify every run if it is affordable.** Rule 5 lets each run be its own transaction, so the contract can score everyone. If that is too much, replay only the winner's runs and say so openly on the Verify page.
- **"A later ledger value" needs checking.** We must confirm what a contract can read in soroban-sdk 30. The SDK's own random generator is documented as public once a ledger is nominated, and whoever sends `finalize_seed` must not be able to retry until they like the result.
- **Seed timing: PRD Option A.** Each round's map comes from the previous round's seed. Round 1 uses salts committed on joining.
