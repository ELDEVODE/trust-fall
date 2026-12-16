# Trust Fall

> **Trust Fall — trust someone's bridge, and you fall.**

A multiplayer memory-and-bluff platformer built for **Stellar Hacks: Full Orbit**.

Everyone sees the same gold constellation briefly, redraws it from memory in secret (planting fake bridges to fool other runners), and then races across the overlaid sky. Real constellation bridges hold; fake ones shatter into ice-blue shards on contact.

## Architecture

- `crates/sim` — Deterministic `#![no_std]` fixed-point integer physics simulation (60 ticks/s, 25 s / 1,500-tick round limit to fit the Soroban replay budget, zero floats, `u8` input bitflags). Shared across native tests, browser WASM, and the Soroban contract.
- `crates/sim-wasm` — `wasm-bindgen` wrapper exposing `new_round`, `step`, `get_state`, `get_world`, and `replay_log` for the browser.
- `web/` — Vite + React + TypeScript + PixiJS frontend.

## Quickstart

```bash
# Run deterministic simulation, golden hash, and 1,000-log fuzz tests
cargo test

# Play a round in the browser
cd web && bun install && bun run dev
```

### Rebuilding the WASM Package

Prebuilt WASM bindings live in `web/src/sim-wasm/`. Whenever you modify `crates/sim` or `crates/sim-wasm`, rebuild them with [`wasm-pack`](https://rustwasm.github.io/wasm-pack/):

```bash
cd web && bun run build:wasm
```

You can verify that the built WASM matches native Rust bit-for-bit across all golden input logs with:

```bash
cd web && bun run check:golden
```

## Prior Art

- **[Consternation](https://www.youtube.com/live/-PHZWHEaEBQ)** — constellation memory-and-bluff party game that inspired Trust Fall's core bluffing mechanic.
- **[Chickenz](https://github.com/AshFrancis/chickenz)** by AshFrancis — Soroban-verified platformer shooter prior art.

## Pre-window prototype

Some work on this repo happened before Stellar Hacks: Full Orbit opened on Dec 14, 2026 at 17:00 WAT, and we're disclosing it here. That work is the M1 prototype: the deterministic sim crate, the WASM bindings, the PixiJS placeholder round, plus lint, CI and golden-hash fixes. Everything committed after that time was built during the hackathon window. We haven't changed any commit dates.
