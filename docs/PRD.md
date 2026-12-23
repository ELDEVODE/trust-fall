# Trust Fall: Product Requirements Document (PRD)

**Project:** Trust Fall (name decided Dec 12, 2026)
**Event:** Stellar Hacks: Full Orbit (https://dorahacks.io/hackathon/stellar-hacks-full-orbit)
**Build window:** Dec 14, 2026 17:00 WAT to Dec 29, 2026 21:00 WAT. Only work done in this window counts.
**Owner:** El-praise (solo developer, building AI-assisted with his own tools on his PC)
**Status:** Draft v3, Dec 12, 2026. Name changed to "Trust Fall"; art direction is the decided vector cartoon style; reference images in `images/`. Document only; no project code yet.

> **Trust Fall — trust someone's bridge, and you fall.**

**Images in this folder (`images/`):**

| File | What it is |
|---|---|
| `images/run-phase-target.jpg` | **The target look for gameplay** (revised run phase). |
| `images/run-phase-v1.png` | Earlier run-phase draft from El-praise. Superseded by the target image. |
| `images/build-screen-layout.jpg` | Build screen, layout reference only. Too many bridges; pixel style superseded. |
| `images/results-screen-layout.jpg` | Round results screen, layout reference. Pixel style superseded. |
| `images/concept.jpg` | Early concept image. Superseded. |

**Rule labels:** **Proposed** = a default written here that El-praise has not confirmed. **Unverified** = a number or claim not yet measured or checked.

---

## 0. As built (Dec 23, 2026)

The plan below changed in these places while the game was built. Where they differ, this section wins.

| Topic | Now | Before |
|---|---|---|
| Bridges in the run | The real constellation is always there, plus everyone's drawings | Only what players drew |
| Forks | Up and Down pick a bridge, shown by an arrow in the runner's colour | The sim picked the flattest bridge |
| Jump | Too low to cross between stars, so bridges are needed | Star-to-star hops could skip the bridges |
| Fakes | Break for each runner separately | Broke for everyone |
| Run | 20 s limit (1,200 ticks); a clean run takes 5 to 16 s, usually 7.5 s | 25 s limit; clean runs took 4 s |
| Scoring | Exit +10, speed up to +5, each real bridge drawn +1, exact constellation +3 more, each rival fooled +2 | No points for a partly right drawing |
| Runs replayed on-chain | Every player's | The winner's |
| Phones | Sideways for the whole match | Not decided |
| Accounts | A browser key works at once. A passkey is optional and controls a small account contract of our own (`contracts/passkey`) | Passkey required, through Smart Account Kit |
| Fees | Paid by the browser's testnet key, which Friendbot funds | Sponsored through a relayer |
| Server | Keeps lobbies in memory and stores nothing | Postgres |
| Out | Leaderboard and prize pot. The contract keeps a record per player instead (matches, wins, points) | Planned if time allowed |

Costs are measured now; see the README.

---

## 1. Overview

### One-liner
Trust Fall is a multiplayer (2–6 players) memory-and-bluff platformer on a field of stars. Everyone sees the same gold constellation for 4 seconds, redraws it from memory in secret, and then races across a sky where all the drawings are laid on top of each other. Only bridges that belong to the real constellation hold you up; fake ones crumble. At the end, the winner's run is replayed on Stellar by the contract itself, so anyone can check that the result is real.

### How a match feels
- A match is 5 rounds. Each round: **Flash (4 s) → Build (30 s) → Run (~30 s) → Score**.
- Stars are platforms. Lines drawn between stars are bridges.
- You win by remembering the constellation well, planting fakes that look real, and running fast.

### Why it can win (mapped to the judging criteria)

| Criterion | Points | How Trust Fall earns them |
|---|---|---|
| Working product | 30 | A full 5-round match playable in the browser, with bots so one person can play a full lobby alone. Deployed on testnet with contract IDs, live at trustfall.eldevode.dev, with docker compose so judges can run it themselves. |
| Innovation | 25 | A new mix: a hidden-information bluffing game played as a platformer. Direct on-chain replay of the winning run by the contract, using the same deterministic sim the game runs, with no ZK needed. Player-contributed randomness. Permissionless settlement. |
| Market fit | 25 | The weak spot (see section 2). The pitch: provably fair hidden information, results nobody can fake, no wallet needed to start, and a leaderboard that lives on-chain. |
| Code quality | 20 | One deterministic sim crate shared by native tests, the browser (WASM) and the contract. Property/fuzz tests proving native and contract replays match. Small PRs with tests. Clear README. |

### Prior art to credit in the README
- **Consternation** (https://www.youtube.com/live/-PHZWHEaEBQ): a constellation bluffing party game built on a stream. Trust Fall's memory-and-bluff idea comes from this.
- **Chickenz** by AshFrancis (https://github.com/AshFrancis/chickenz): a 1v1 platformer shooter verified on Soroban with ZK. Where Trust Fall differs:
  - Chickenz picks the seed on the server; Trust Fall builds it from all players' salts plus a later ledger value.
  - Chickenz settles through an admin; anyone can settle a Trust Fall match.
  - Chickenz has 2 players per session; Trust Fall has 2–6.
  - Chickenz needs the Freighter wallet; Trust Fall uses passkeys, so no wallet is needed.
  - Chickenz proves results with ZK; Trust Fall replays the run directly on-chain.

---

## 2. Problem and why blockchain

**Weak point:** market fit. A party game does not obviously need a blockchain, and judges will ask. The PRD answers that directly, and the game should show the answer on screen (sealed chips, verified rows, the Verify page) rather than only in the README.

### The problem
In a game with hidden information (a secret constellation, secret drawings), players have to trust whoever runs the server:
- The host could pick the "random" constellation after seeing the drawings.
- The host could change a score or a winner.
- A player could change their drawing after seeing others.
- A cheater could claim a run they never played.

### Why Stellar helps
1. **Provably fair hidden information.** Drawings are sealed with a hash before anyone sees them (commit–reveal). The constellation comes from every player's salt plus a ledger value that does not exist yet when the salts are committed. No single player and no server can steer it.
2. **Verifiable results.** The winner's input log is replayed by the contract with the same sim. The result is what the rules produce, not what the server says. Anyone can re-check it on the Verify page.
3. **No-wallet onboarding.** A passkey smart account with one Face ID per match. No wallet extension, no seed phrase, no prompts during play. Fees are sponsored.
4. **Portable reputation and leaderboard.** Match results and events are on-chain, so the leaderboard is public and does not depend on our server staying up.

### Honest limits
- The Flash phase shows the constellation on each player's screen, so a modified client could read it. This is a display-side limit of any memory game in the browser; the chain protects sealing, randomness and results, not what the screen shows. Say this plainly if judges ask.
- On-chain replay checks the winning run. Other players' scores are computed by the sim off-chain and can be re-checked by anyone from the revealed drawings and input logs (see section 9).

---

## 3. Target players

- **Judges first.** They will open the link, often alone, and want to play within a minute. Bots make a solo judge's match feel full.
- **Party-game fans** who like bluffing and memory games with friends (2–6 people in a call or a room).
- **Platformer players** who like short, fast runs.
- **Stellar community members** who care about fair play and verifiable results.

Devices: phones in portrait for building, desktop and phone for running. Controls must work with touch and keyboard.

---

## 4. Core loop and rules

### 4.1 Match setup
- 2–6 players. Empty seats can be filled with bots.
- A match is 5 rounds.
- Each player joins with a passkey smart account (one Face ID per match, which creates a scoped, expiring session key).
- Optional prize mode: "1 XLM buy-in, winner takes the pot". It is off when bots are in the lobby. Keep it skill-based and never use gambling or betting wording (SCF bans gambling).

### 4.2 Round phases

| Phase | Length | What happens |
|---|---|---|
| Flash | 4 s | The real constellation (6–8 edges) glows gold on the star field (~20 stars), then vanishes. |
| Build | 30 s | Each player redraws the constellation from memory on their own device. Goal: copy it accurately and/or plant convincing fake bridges. |
| Seal | part of Build | Each drawing is sealed: commit = hash(drawing + salt). Nobody sees others' drawings yet. The UI shows "Sealing…" at once, then "Sealed on Stellar ✓". |
| Shuffle beat | ~2–3 s | "Shuffling constellations…" covers the ledger close and the reveal. |
| Run | ~30 s | All players' paths are overlaid. Everyone runs at the same time as ghosts (no collisions between players). Only real-constellation bridges hold. Fake bridges crumble and the runner respawns at the start. |
| Score | short | Points are shown per player (section 5). The real constellation is revealed in gold. |
| Verify | end of match | The match winner's input log is replayed on-chain; settlement is permissionless. |

### 4.3 Drawing rules
- A drawing is a set of bridges, each joining two stars.
- **Max bridges (Proposed):** 8 per drawing, the top of the 6–8 edge range. The Build screen shows "bridges used x/8".
- A bridge can only join two stars that exist on the field. Duplicates are not allowed.
- **Proposed:** bridges may not be longer than a set maximum, so the run stays playable. The limit is set during playtesting.
- **Proposed:** a drawing must include at least 1 bridge to be sealed; an empty drawing counts as not sealed.
- Each player must also commit a secret random salt with the drawing.

### 4.4 Run rules
- All sealed drawings are overlaid. A bridge is **real** if it is an edge of the real constellation, no matter who drew it. Any other bridge is **fake**.
- A real bridge always holds.
- A fake bridge holds until a runner steps on it, then crumbles (in the art it shatters into ice-blue shards). **Proposed:** once crumbled, it stays gone for everyone for the rest of the round, and the player who drew it gets +2 for each runner who falls through it.
- Falling means respawn at the start. **Proposed:** the timer keeps running during respawn.
- Runners are ghosts: they pass through each other.
- The round's run ends when the run timer (~30 s) ends.
- **Proposed:** the start star and exit star are picked from the round seed, and a valid route over real bridges must exist from start to exit. The sim checks this when it builds the constellation.
- Target: a winning run should be under ~1,500 ticks (25 s at 60 ticks/s) so the on-chain replay fits (see section 6.6).

### 4.5 Edge cases

| Case | Rule (Proposed unless stated) |
|---|---|
| Player disconnects during Build | If they reconnect before the build timer ends, they continue. If not sealed by the end, they have no drawing this round and score 0 for the round. |
| Player does not seal in time | Same as above: no drawing, 0 for the round. |
| Player sealed but does not reveal by the reveal deadline | They forfeit the round (0 points, drawing ignored). This is the agreed fix for last-revealer bias: a player who waits to see other reveals cannot gain from it. |
| Reveal does not match the commit | Treated as a no-show: forfeit the round. |
| Player disconnects during Run | Their inputs stop; the runner stands still or falls under gravity like no input. Inputs already sent stay in the log. |
| Exact copy of the real constellation | Gets "Photographic Memory" +3 (agreed). In the card version the exact copy was removed from the vote; Trust Fall has no vote, so nothing is removed. An exact copy adds only real bridges to the overlay. |
| Several players draw the exact copy | Each gets +3. |
| Two players draw the same fake bridge | It appears once. If a runner falls through it, each player who drew it gets +2 (simpler than splitting). |
| No one reaches the exit | Round still scores speed as 0 for exit; bluff points still count. |
| Tie at end of match | Most exits reached across the match; then fastest total exit time; then a shared win. In prize mode a shared win splits the pot evenly. |
| Tie inside a round | Both keep their points. |
| Bots | Bots fill empty seats and play by simple rules: copy most real edges, add 0–2 fakes. Bot drawings are made and sealed by the server. Because the server knows bot salts, pots are off when bots play (agreed). Bot matches can still be verified by replay. |
| Fewer than 2 humans | Allowed with bots, for practice and for judges. |
| Player leaves mid-match | The match continues; their later rounds count as not sealed. |

---

## 5. Scoring

| Item | Points | Status |
|---|---|---|
| Reach the exit | +10 | Proposed |
| Speed bonus | up to +5, scaled by time left in the run | Proposed |
| Each runner who fell through your fake bridge | +2 | Agreed |
| Exact copy of the real constellation ("Photographic Memory") | +3 | Agreed |
| Did not seal, or missed the reveal deadline | 0 for the round | Proposed |
| Match score | Sum of the 5 rounds | Agreed (match = 5 rounds) |

Scoring is computed by the deterministic sim from the revealed drawings and the input logs, so the same inputs always give the same scores. The point values marked Proposed should be tuned in playtesting.

---

## 6. On-chain design

### 6.1 Contract
- One Soroban contract, \`contracts/trust_fall\`, soroban-sdk 30.0.0, Protocol 30.
- It holds lobby and match state, sealed commits, reveals, the seed, and the verified result.

### 6.2 Functions (proposed interface)

| Function | Who calls | What it does |
|---|---|---|
| \`create_lobby(host, pot_enabled)\` | host | Creates a lobby. Pot only if no bots. |
| \`join_lobby(lobby, player)\` | player | Adds a player (2–6). |
| \`start_match(lobby)\` | host | Starts round 1; records players. |
| \`commit(lobby, round, player, hash)\` | player | Stores hash(drawing + salt). |
| \`reveal(lobby, round, player, drawing, salt)\` | player | Checks the hash, stores the drawing and salt. |
| \`close_reveal(lobby, round)\` | anyone | After the reveal deadline: marks no-shows as forfeited, fixes the set of salts. |
| \`finalize_seed(lobby, round)\` | anyone | After a later ledger closes: seed = hash(all salts + that ledger's value); picks the constellation for the round from the seed (or fixes it for verification). |
| \`submit_run(match, player, inputs)\` | player or server | Replays one run with the sim and stores the result. Used at least for the match winner. |
| \`settle(match)\` | anyone | Permissionless. Checks scores, finds the winner, pays the pot if enabled, emits the result. |
| \`get_match(match)\` / \`get_lobby(lobby)\` | anyone | Read state for the UI and Verify page. |

Pot functions (if prize mode ships): deposit buy-in on join, pay out in \`settle\`, refund if the match is abandoned (Proposed).

### 6.3 Randomness
1. Each player commits hash(drawing + salt) during Build.
2. Players reveal. After the reveal deadline, no-shows forfeit.
3. The seed uses a ledger value from a ledger **after** the deadline, so nobody knew it when committing.
4. seed = hash(all revealed salts + that later ledger value).
5. The constellation for the round is derived from the seed.

**Timing question (open):** if the seed picks the constellation, the constellation cannot be flashed before the reveals. Two options:
- **Option A (matches the phase order above):** the constellation is chosen and flashed at the start of the round from the previous round's seed (round 1 from a seed fixed at match start). The current round's commits then feed the next round's seed. Players cannot know future salts, so it stays fair.
- **Option B:** flash only after reveals, which changes the round order.

Proposed: Option A. Confirm before M2.

### 6.4 Storage
- Lobby: host, players, pot flag, state.
- Match: rounds, scores, winner, settled flag.
- Per round: commits, reveals, forfeits, seed, constellation.
- Input logs: store the winning run's log (or its hash, with the log in the transaction) so the replay can be checked.
- Use temporary/persistent storage with sensible TTLs. Exact TTL choices: decide in M2.
- Leaderboard: built from events via RPC \`queryEvents\`, no indexer.

### 6.5 Events
Emit an event for every step, so the Verify page can show the full timeline:
- lobby created, player joined, match started
- commit stored (player, hash)
- reveal accepted (player, drawing hash)
- reveal deadline missed (player forfeited round)
- seed finalized (seed, ledger used)
- round scored (per-player points)
- run verified (player, ticks, result hash)
- match settled (winner, pot paid or not)

### 6.6 Replay cost and feasibility
Measured on Dec 11, 2026 in a scratch experiment with a similar integer Rust platformer sim (soroban-sdk 30.0.0, test environment with real wasm metering):
- One Soroban transaction can replay about 1,600–3,900 ticks (about 27–65 s at 60 ticks/s).
- Cost: about 6–7M instructions fixed, plus 96k–243k per tick, against a 400M limit.
- Memory: 1.3–1.7 MB. Wasm size: about 54 KB.
- Fee: about 0.028 XLM for the largest verify measured.

These numbers come from a different sim. **Trust Fall's own cost is unmeasured** until M2. Target: keep the winning run's replay under ~1,500 ticks.

### 6.7 Transactions per match (estimate, unmeasured)
Rough count for a 6-player, 5-round match, assuming one transaction per player action:
- create + joins: ~7
- per round: up to 6 commits + 6 reveals + close_reveal + finalize_seed = ~14, times 5 rounds = ~70
- submit_run for the winner (maybe once per round): ~1–5
- settle: 1

Total: roughly 80–85 transactions per match (estimate). Ways to cut it: batch all players' commits or reveals into one transaction sent by the server or a relayer (needs checking against auth rules), or verify only the match winner's best run. Measure in M2–M3.

### 6.8 Settlement
- Anyone can call \`settle\` once the match is finished and the winner's run is verified.
- The contract, not the server, decides the winner.
- If prize mode is on, the pot is paid to the winner in the same call.

---

## 7. Off-chain architecture

Monorepo, suggested repo \`ELDEVODE/trust-fall\`.

| Part | Tech | Job |
|---|---|---|
| \`crates/sim\` | Rust, \`no_std\`, deterministic | Player physics, star platforms, bridges, crumbling, respawn, scoring. Integers/fixed-point only, no floats, no unordered-map iteration. 60 ticks/s. One small input bitflag per tick. Built three ways: native (tests), WASM (browser), and inside the contract. |
| \`contracts/trust_fall\` | Soroban, soroban-sdk 30 | Lobbies, commits, reveals, randomness, replay, settlement, events. |
| \`server\` | Rust, Axum + WebSockets, one tokio task per lobby, Postgres | Relays real-time play: lobby state, timers, inputs during the run, bot play. Never the source of truth for results. (A Bun TS server would ship faster; Rust is the chosen stack.) |
| \`web\` | Vite + TypeScript + Bun, no game engine | React for screens, PixiJS for the sky and platforming, Framer Motion for UI motion. Stellar JS SDK 17.4.0 (Node 22.12+). |
| Accounts | Passkey smart accounts (Smart Account Kit / OpenZeppelin smart accounts) | One Face ID per match creates a scoped, expiring session key. Fees sponsored via OZ Relayer (Channels). Optional Stellar Wallets Kit "connect wallet" button. |
| Hosting | Coolify on the VPS, trustfall.eldevode.dev | Plus docker compose so judges can run everything locally. |

### Data flow in a round
1. Server starts the round timer and tells clients to show the Flash.
2. Each client seals its drawing locally (hash), sends the commit to the chain (signed with the session key), and sends the drawing to the server for later relay. The server must not pass drawings on before reveals.
3. After Build, clients reveal on-chain. The server can relay reveals too.
4. After the seed is final, all drawings are shown overlaid and the run starts.
5. During the run, clients send inputs to the server, which relays them to all players with tick numbers. Each client runs the sim locally.
6. At the end, input logs are collected. Scores are computed by the sim. The winner's log goes to the contract for replay.

### Tooling
- Start passkey work from Stellar's Passkey Guestbook tutorial.
- Consider Scaffold Stellar for project setup.
- RPC \`queryEvents\` for the leaderboard and Verify page.
- Stellar Registry for named contracts (optional).
- Fuzz/property tests proving native sim == contract sim on random input logs.
- Hook Stellar Raven MCP and Stellar Skills into the AI coding tool before Dec 14.

### Versions
Stellar Protocol 30, stellar-cli 30.0.1, soroban-sdk 30.0.0, JS SDK 17.4.0 (Node 22.12+). Protocol 28+ has faster ledgers, which helps the seal and shuffle waits.

---

## 8. Screens and UX

All screens use the decided art direction in section 10: clean vector cartoon style, deep navy night sky, ice-blue lines, gold only for the real constellation reveal, points and the exit portal. The layout images below are earlier pixel-art mockups; use them for layout only, not for style.

| Screen | What it shows |
|---|---|
| Landing | Title, one-line pitch, Play / Join with code, "One Face ID for the whole match · no prompts during play". |
| Lobby | Players (2–6), add bots, invite code, prize pot toggle ("1 XLM buy-in, winner takes the pot"; disabled with "Pots off when bots play"). |
| Flash | Star field, real constellation in gold, 4 s countdown ring. |
| Build | Phone portrait. Star field, timer (30 s), "bridges used x/8", own lines in ice blue, "Seal path" button, who has sealed. After sealing: "Sealing…" then "Sealed on Stellar ✓". |
| Shuffle beat | "Shuffling constellations…" while the ledger closes. |
| Run | All paths overlaid, runners as ghosts, exit portal. HUD as in the target image: top-left "Sealed on Stellar" chip, top-centre round + timer, top-right player score tags with realistic numbers. Every bridge looks identical until a fake shatters into ice-blue shards. |
| Round results | Per-player breakdown: exit, speed, fooled runners, Photographic Memory. Real constellation shown in gold. "Verified on Stellar" row with tx hash and "View replay". |
| Final results | Match standings, winner, pot result if on, link to Verify. |
| Verify page | Timeline: commits → reveals → missed deadlines → seed (hash of all salts + ledger) → run verified by replay → settled. Each event with tx hash and a Stellar Expert link. Replay playback. |
| Leaderboard | Top players from on-chain events. |

### Run screen (target look)

![Target look for the run phase](images/run-phase-target.jpg)

*Target look for the run phase: glowing star platforms with neutral silver ledges at irregular heights, identical ice-blue truss bridges, a fake bridge shattering into ice-blue shards, the same rock runner with different scarf colours, and the HUD (Sealed on Stellar chip top-left, round and timer top-centre, player score tags top-right).*

### Build screen (layout reference only)

![Build screen layout reference](images/build-screen-layout.jpg)

*Layout reference only: timer, "bridges used" counter, "Seal path" button and "Players sealed" row on a phone in portrait. It has too many bridges (a drawing has at most 8, Proposed), and its pixel style is superseded by the vector cartoon direction.*

### Round results screen (layout reference)

![Round results layout reference](images/results-screen-layout.jpg)

*Layout reference: per-player breakdown (exit, speed, fooled runners, Photographic Memory, total), the "Verified on Stellar" row with tx hash and "View replay", and Next round / Share. Its pixel style is superseded. The totals shown (7–14 per round) fit the scoring in section 5.*

UX rules:
- No signature prompts during play.
- Every wait on the chain gets a visible beat (Sealing…, Shuffling…), so it never looks frozen.
- Show clearly which bridges were fake at round end.

---

## 9. Non-functional requirements

### Determinism
- The sim must give bit-identical results natively, in WASM and in the contract.
- Integers/fixed-point only; no floats; no iteration over unordered maps; no time or OS randomness inside the sim.
- Property/fuzz tests: random input logs replayed natively and in the contract must match (final state and score).
- Art is cosmetic only. Hitboxes and physics come only from the sim.

### Latency
- Run phase should feel immediate; the server relays inputs and clients simulate locally. Latency target: set during M3 playtesting (not measured yet).
- Chain waits are hidden behind "Sealing…" and "Shuffling constellations…".

### Cost
- Winning-run replay under ~1,500 ticks (target).
- Measure instructions, memory and fee for replay on testnet in M2.
- Sponsored fees so players pay nothing to play.

### Security and anti-cheat
- The server cannot fake results: the winner is decided by the contract from replayed inputs and revealed drawings.
- Input logs are validated by replay; an impossible run fails or scores what the sim produces.
- Drawings cannot change after sealing (hash commit).
- Last-revealer bias is removed by the reveal deadline and forfeit.
- Session keys are scoped to game actions and expire at match end.
- The server must not leak drawings or bot information before reveals.
- Known limit: a modified client can read the flashed constellation from its own screen (section 2).

---

## 10. Art direction and assets

### Decided direction
- **Clean vector cartoon style**, not pixel art. Deep navy night sky with faint constellation lines.
- **Platforms** are glowing white-blue star shapes with a small flat ledge, placed at the real star positions at irregular heights (not a grid). Platform tops are neutral silver.
- **Gold** is used only for the real constellation reveal, points and the exit portal. The player's own lines on the Build screen are ice blue.
- **Bridges during the run** all look identical: an ice-blue light-beam truss. Real and fake cannot be told apart until a fake shatters into ice-blue shards.
- **One consistent runner:** a small round rock creature with two arms, two legs and green eyes. Each player gets a scarf colour: red, cyan, yellow, pink, plus 2 more for 6 players. No spider-leg variant.
- **HUD** as in the target image: top-left "Sealed on Stellar" chip, top-centre round + timer, top-right player score tags with realistic numbers (a match totals roughly tens of points, not thousands).
- Art is cosmetic only. Hitboxes and physics come only from the sim.

![Target look for gameplay](images/run-phase-target.jpg)

*The target look for gameplay.*

### Animation and assets
- **Animation by cutout / part rigging in PixiJS**, not frame-by-frame sprite sheets. Body, limbs and scarf are separate textures that are moved and rotated in code (idle, run, jump, fall, land, respawn).
- **Assets** are SVG or high-res PNG parts, packed into one texture atlas (for example TexturePacker or free-tex-packer), exported as PNG + JSON.
- **Scarf** is one texture, tinted in code to each player's colour.
- **Effects:** star twinkle, portal swirl and shard burst can be done with code-driven motion, tweens or particles.
- **Rendering** is resolution-independent with smoothing on (no nearest-neighbour pixel scaling).
- **AI images are style reference only.** They are not production assets.
- **Fallback:** if drawing parts takes too long, use simple vector shapes drawn in code or free asset packs, recoloured to this palette, and credit any pack in the README.

### Asset list
| Asset | Parts | Notes |
|---|---|---|
| Runner | body, 2 arms, 2 legs, eyes, scarf | one design for all players; scarf tinted per player |
| Star platform | star shape + silver ledge | glow can be a separate soft layer |
| Bridge | one short ice-blue truss segment | repeated or stretched along any angle between two stars |
| Bridge shards | a few shard pieces | scattered as particles when a fake breaks |
| Exit portal | portal + base | gold swirl |
| Start marker | small sign | as in the target image |
| Background | navy sky, faint stars and constellation lines | can be drawn in code |
| HUD | chip, round/timer panel, score tags | React or PixiJS UI |

### Earlier images (superseded)

![Earlier run-phase draft](images/run-phase-v1.png)

*Earlier run-phase draft, superseded. It had stone blocks in a grid with gold tops, which lost the constellation idea and broke the gold rule, and the red runner had spider legs. Its HUD layout was kept.*

![Early concept](images/concept.jpg)

*Early concept image, superseded. It mixed several character designs and coloured bridges differently; the decided look uses one runner and identical bridges.*


---

## 11. Milestones

No project code before Dec 14, 2026 17:00 WAT. Each milestone ships as one or a few small PRs, each with tests and a clear description, reviewed before merge.

| Milestone | Dates | Deliverable |
|---|---|---|
| M1 | Dec 14–16 | Sim crate (run, jump, gravity, star platforms, bridges, crumbling fakes, respawn) with native tests. Compiled to WASM and rendered with PixiJS so one round can be played alone against a hardcoded constellation. |
| M2 | Dec 17–19 | Contract: lobby, commit–reveal, randomness, run replay. Deployed to testnet. Replay cost measured. |
| M3 | Dec 20–22 | Multiplayer server and the full round loop for 2–6 players, with bots. |
| M4 | Dec 23–25 | Passkeys with session key and sponsored fees. Verify page and leaderboard. |
| M5 | Dec 26–28 | Polish, README, docker compose, Coolify deploy to trustfall.eldevode.dev, demo video. |
| M6 | Dec 29 | Submit before 21:00 WAT. Aim to submit earlier in the day. |

---

## 12. Risks and fallbacks

| Risk | Fallback |
|---|---|
| Replay too costly or too long for one transaction | Shorter runs (lower tick target), simpler physics, or split the replay into chunks across transactions (chunking design unverified). |
| Native, WASM and contract sims disagree | Keep the sim tiny; add property tests early in M1–M2; ban floats and unordered maps. |
| Passkeys slip | Fall back to Stellar Wallets Kit for sign-in. |
| Sponsored fees / relayer setup slips | Players pay testnet fees themselves for the demo. |
| Multiplayer server slips | Async ghost runs: each player runs alone against the overlaid paths, and runs are compared afterwards. |
| Rust server slower to build than planned | Bun TS server (noted earlier as faster to ship), only if El-praise agrees. |
| Too many transactions or slow confirmations | Batch actions, or verify only the match winner. |
| Art takes too long | Simple vector shapes drawn in code or free asset packs, recoloured to the palette. |
| Market fit judged weak | Make fairness visible in the UI and demo: sealed chips, verified rows, Verify page. |
| Scope creep from bonus features | Bonuses only after M5 core is done. |

### Bonus (only if time)
- ML-DSA quantum-safe signatures (Protocol 30: \`verify_sig_ml_dsa_44/65/87\`, ~1.6M instructions early estimate, contract accounts only) to sign match results or winning runs and guard a prize vault. ML-DSA is a signature scheme, not a ZK proof.
- NFT skins or star-chart collectibles.

### Skip
ZK tools, Game Hub (2 players per session only), x402/MPP agent payments, oracles, cross-chain stablecoins, DeFi.

---

## 13. Out of scope
- Native mobile apps.
- Ranked matchmaking, chat, friends lists.
- Mainnet launch (testnet is enough for submission).
- Real-money play beyond the optional testnet prize pot.
- Level editor, campaigns, accounts beyond passkeys.

---

## 14. Success metrics and demo plan

### Success metrics
- A judge can open the link and finish a match with bots without installing a wallet.
- A full 5-round match completes without a manual step.
- The winner's run is verified on testnet, and the Verify page shows the events and tx links.
- The repo builds and runs with docker compose from the README.
- Replay cost measured and under the transaction limit.

### Demo plan (video, optional but recommended)
1. Open trustfall.eldevode.dev, sign in with one Face ID.
2. Create a lobby, fill with bots.
3. Play one round: Flash, Build, Seal, Run with a fake bridge crumbling.
4. Round results with the breakdown and "Verified on Stellar".
5. Verify page: commits, reveals, seed, replay, settlement, tx links.
6. Close on the fairness points: player-made randomness, permissionless settlement, no wallet.

---

## 15. Submission checklist
Status as of Dec 12, 2026: nothing started (build window opens Dec 14, 17:00 WAT).

- [ ] Public GitHub repo
- [ ] README: what it is, how to play, how to run (docker compose), architecture, contract IDs, prior art credits (Consternation, Chickenz), asset credits
- [ ] Testnet (or mainnet) deployment with contract IDs or tx hashes in the README
- [ ] Live URL: trustfall.eldevode.dev
- [ ] Demo video (optional)
- [ ] Submitted before Dec 29, 2026 21:00 WAT
- [ ] If a winner: Didit ID check, Stellar address and W-8BEN within 14 days

---

## 16. Open questions
1. Final game name: settled. The game is called Trust Fall (decided Dec 12, 2026).
2. ~~Platformer vs card version "False Stars"~~: settled — Trust Fall, the platformer (Dec 12, 2026).
3. Randomness timing: Option A (constellation from the previous round's seed) or Option B (section 6.3).
4. Point values for exit and speed bonus (Proposed +10 and up to +5).
5. Max bridges per drawing (Proposed 8) and max bridge length.
6. Does a crumbled fake bridge stay gone for everyone (Proposed yes)?
7. Should every player's run be verified on-chain, or only the match winner's?
8. Does prize mode ship, or stay a design note? Testnet XLM only.
9. Controls: keyboard, touch buttons, or both.
10. Who sends commit/reveal transactions: each client, or the server/relayer on their behalf.
