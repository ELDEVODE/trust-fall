You are helping me build "Trust Fall" for Stellar Hacks: Full Orbit (build window Dec 14–29, 2026).
Judging: working product 30, innovation 25, market fit 25, code quality 20.

Tagline: Trust Fall — trust someone's bridge, and you fall.

SOURCE OF TRUTH
The full spec is docs/PRD.md (with reference images in docs/images/). Read it before any task; it wins over anything else, including this file.
The target look for gameplay is docs/images/run-phase-target.jpg.

ARCHITECTURE
- crates/sim: no_std, fully deterministic, integer/fixed-point only, 60 ticks/s, per-tick input as u8 bitflags. Compiled native (tests), to WASM (browser), and into the contract.
- contracts/trust_fall: Soroban, soroban-sdk 30. Lobby, commit/reveal, randomness = hash(all players' salts) + a later ledger value, with a reveal deadline where a no-show forfeits the round, constellation pick from the seed, submit_run which replays the sim, permissionless settle, an event for every step.
- server: Rust, Axum + WebSockets, one tokio task per lobby, nothing stored. It relays play only and is never the source of truth for results.
- web: Vite + TypeScript + Bun. React for screens, PixiJS for the game, Framer Motion for UI. Stellar JS SDK 17.x. Passkey smart account with one Face ID per match that creates a scoped, expiring session key, and sponsored fees.

ART
- Clean vector cartoon style, deep navy night sky. Glowing star platforms with neutral silver ledges at irregular heights. During the run every bridge looks identical (ice-blue truss) until a fake shatters into shards.
- One runner: a small round rock creature with two arms, two legs and green eyes; scarf colour per player.
- Animate by cutout rigging in PixiJS: body, limbs and scarf as separate textures moved and rotated in code. Assets are SVG or high-res PNG parts packed into one texture atlas (PNG + JSON).
- Art is cosmetic; hitboxes and physics come only from the sim.

RULES
- A winning run's replay must fit in one Soroban transaction (at most 1,200 ticks). Measure the cost on testnet.
- Property/fuzz tests proving the native sim and the contract sim give identical results.
- Small PRs, each with tests and a clear description. Don't touch unrelated files.
- Colours: the player's own lines are ice blue; gold is only for the real constellation, points and the exit portal.
- No project code before Dec 14, 2026 17:00 WAT.
- Credit "Consternation" (https://www.youtube.com/live/-PHZWHEaEBQ) as prior art in the README.
