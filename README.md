# Trust Fall

> **Trust someone's bridge, and you fall.**

A party game about memory and lies for 2 to 6 players, or one player and three bots. Built for **Stellar Hacks: Full Orbit**.

![A fake bridge shatters under a runner](docs/images/game-run.jpg)

1. **Remember.** A gold constellation flashes over the stars. Only those bridges are real.
2. **Redraw it, and lie.** Draw up to 8 bridges from memory. A real one is worth a point, and every rival who falls for a fake is worth two.
3. **Run.** Everyone's bridges are laid over each other and look exactly the same. Real ones hold. Fakes break and drop you back at the start.
4. **Find out who you trusted.** Real bridges turn gold, fakes turn red and show who drew them.

| Remember | Find out |
|---|---|
| ![The gold constellation](docs/images/game-flash.jpg) | ![Real bridges in gold, fakes in red with names](docs/images/game-reveal.jpg) |

A match is five rounds and takes about five minutes. There is no wallet and no sign-up.

## Play it

```bash
docker compose up --build   # then open http://localhost:8080
```

Keyboard: arrows or WASD to run and to pick a bridge at a fork, Space to jump. Phones get touch buttons and need to be held sideways.

## Why it is on Stellar

This game is only fun if nobody can cheat: not by changing a drawing after seeing the others, not by choosing the sky, and not by claiming a run that never happened. Usually you trust the game's server for that. Here the contract is the referee.

| Worry | What the contract does |
|---|---|
| Someone redraws after peeking | Drawings are committed as hashes first. The contract refuses to open any until everyone has sealed or time is up. |
| Someone picks a lucky sky | The next sky comes from every player's secret salt plus randomness from a later ledger. Holding your salt back only forfeits your round. |
| Someone fakes a run | A run is submitted as its inputs. The contract plays all of them again, tick by tick, with the same physics code the browser uses. |
| The host cheats at the end | `settle` adds up the scores from that data. Anyone can call it, and nobody can change the result. |

Every player's run is replayed on-chain, not only the winner's. The **Verify** page downloads a match from Stellar and recomputes all of it in your browser, without asking our server anything.

![The Verify page](docs/images/verify-page.jpg)

### Testnet

| | |
|---|---|
| Game contract | [`CBOKXJXEKZ6UMHBTHWJXBX7IBUC47NTTOH7PQJQWMPTHINXXSR5TJ7R5`](https://stellar.expert/explorer/testnet/contract/CBOKXJXEKZ6UMHBTHWJXBX7IBUC47NTTOH7PQJQWMPTHINXXSR5TJ7R5) |
| Passkey account code | `87d66f12d894f95be0a226e868a776c055887d6480b4161285ee6329df15f7dc` |

What each call costs, measured on the built WASM (`cargo test --release -p trust-fall -- --ignored --nocapture`):

| Call | Instructions |
|---|---|
| Replay a clean 7.5 s run | 3.9 M |
| Replay the worst run possible: 20 s of nonstop jumping | 27.7 M |
| Seal / open 6 drawings | 0.7 M / 1.0 M |
| Draw a sky (depends on the seed) | 2 to 4 M typically |
| Settle 2 rounds with 6 players | 2.3 M |

A solo match is 22 transactions. They happen while you play: the browser never makes you wait for one, except for the next sky, which it asks for while you read the scores.

### Signing in

By default the browser makes a testnet key, Friendbot funds it, and your wins count for that key. To keep them on any device, make a **passkey**. It controls a small smart account ([`contracts/passkey`](contracts/passkey/src/lib.rs)), and the passkey itself stores that account's address, so there is no user database. You approve once per match. That approval names a session key which can act only for your seat in that match.

## How it is built

```
crates/sim         Rules, physics, map generator and scoring. no_std, integers only, 60 ticks/s.
crates/bots        Bots that misremember, bluff and run through the same inputs as people.
crates/room        One match as a state machine: messages and time in, snapshots out.
crates/sim-wasm    sim, bots and room for the browser.
contracts/trust_fall   The referee, with sim compiled into it.
contracts/passkey      The passkey account.
server             Axum + WebSockets. One task per lobby, each driving a room.
web                React for the screens, PixiJS for the sky, everything drawn from code.
```

The same crates run everywhere, so there is no second copy of the rules that could disagree:

```
            ┌────────── crates/sim ──────────┐
            │                │               │
      browser (WASM)   server (native)   contract (WASM)
       plays, scores    keeps time        replays, settles
            └── crates/room ─┘
```

A solo match runs `crates/room` inside the browser tab. An online match runs the same code in the server. The server relays play, holds no keys and decides no results.

## Develop

You need Rust with the `wasm32v1-none` target, Bun, `wasm-pack` and `stellar-cli` 30 or newer.

```bash
cargo test --workspace             # rules, maps, bots, contracts, server
cd web && bun install && bun run dev
cargo run -p server                # in another terminal, for online lobbies
```

Generated files are committed. After changing their source, rebuild them from `web/`:

| Script | Rebuild after changing |
|---|---|
| `bun run build:wasm` | `crates/` |
| `bun run build:bindings` | `contracts/trust_fall` |
| `bun run build:art` | `web/art/parts.ts` |

`bun run check:golden` checks that the browser's WASM gives the same results as native Rust.

What the tests cover, besides the usual:

- 10,000 generated maps can all be won, never by holding one direction, and 400 of them cannot be crossed by jumping alone.
- Random inputs end in the same state natively and in the contract.
- The seal the browser computes is byte for byte the contract's.

## Honest limits

- **It is on testnet.** Nothing here has been audited, and there is no prize money.
- **Your browser knows the real path.** It has to draw it. Someone who opens the developer tools can read it, or have a program run for them. The contract proves a run is possible, not that a person played it.
- **Drawings are opened off-chain first.** A modified client could look at a rival's drawing on the server before its own seal lands on Stellar. The Verify page shows only what was sealed on-chain.
- **If Stellar is unreachable,** the match carries on and says "Practice, not on Stellar".
- **If the host leaves for good,** the match goes on with a new host but may lose its on-chain result.

## Prior Art

- **[Consternation](https://www.youtube.com/live/-PHZWHEaEBQ)** — constellation memory-and-bluff party game that inspired Trust Fall's core bluffing mechanic.
- **[Chickenz](https://github.com/AshFrancis/chickenz)** by AshFrancis — an earlier game that replays a platformer on Soroban.

## Pre-window prototype

Some work on this repo happened before Stellar Hacks: Full Orbit opened on Dec 14, 2026 at 17:00 WAT, and we're disclosing it here. That work is the M1 prototype: the deterministic sim crate, the WASM bindings, the PixiJS placeholder round, plus lint, CI and golden-hash fixes. Everything committed after that time was built during the hackathon window. We haven't changed any commit dates.
