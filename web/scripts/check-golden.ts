import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { initSync, new_round, replay_log } from '../src/sim-wasm/sim_wasm.js';

interface ReplaySnapshot {
  tick: number;
  exited: boolean;
  exitTick: number;
  timedOut: boolean;
  fakesTriggered: number;
  respawnCount: number;
  stateHash: string;
}

interface GoldenVector {
  name: string;
  seed: number;
  len: number;
  bursty: boolean;
  expectedTick: number;
  expectedTimedOut: boolean;
  expectedFakes: number;
  expectedRespawns: number;
  expectedHash: string;
}

const INPUT_RIGHT = 1 << 1;
const INPUT_JUMP = 1 << 2;

// Mirrors `generate_seeded_log` in `crates/sim/tests/sim_tests.rs`.
function generateSeededLog(
  seed: number,
  len: number,
  bursty: boolean,
): Uint8Array {
  let state = seed >>> 0;
  const nextU32 = (): number => {
    state = (state ^ (state << 13)) >>> 0;
    state = (state ^ (state >>> 17)) >>> 0;
    state = (state ^ (state << 5)) >>> 0;
    return state;
  };

  const out = new Uint8Array(len);
  let i = 0;
  while (i < len) {
    const r = nextU32();
    const input = r & 0b111;
    const hold = bursty ? 1 + ((r >>> 3) % 12) : 1;
    for (let k = 0; k < hold && i < len; k++) {
      out[i++] = input;
    }
  }
  return out;
}

const GOLDEN_VECTORS: GoldenVector[] = [
  {
    name: 'seed_01_short_explore',
    seed: 0x10012003,
    len: 180,
    bursty: true,
    expectedTick: 180,
    expectedTimedOut: false,
    expectedFakes: 1,
    expectedRespawns: 0,
    expectedHash: 'eb357e93366bc329',
  },
  {
    name: 'seed_02_medium_run',
    seed: 0x2468ace1,
    len: 420,
    bursty: true,
    expectedTick: 420,
    expectedTimedOut: false,
    expectedFakes: 1,
    expectedRespawns: 0,
    expectedHash: '0b3e68e58b488b16',
  },
  {
    name: 'seed_03_long_chaos',
    seed: 0xdeadbeef,
    len: 900,
    bursty: true,
    expectedTick: 900,
    expectedTimedOut: false,
    expectedFakes: 2,
    expectedRespawns: 0,
    expectedHash: 'cf5d4a2ae627233e',
  },
  {
    name: 'seed_04_full_round_cap',
    seed: 0xcafebabe,
    len: 1600,
    bursty: true,
    expectedTick: 1500,
    expectedTimedOut: true,
    expectedFakes: 2,
    expectedRespawns: 1,
    expectedHash: '8a614d5564b48e3e',
  },
  {
    name: 'seed_05_raw_per_tick',
    seed: 0x5eedcafe,
    len: 600,
    bursty: false,
    expectedTick: 600,
    expectedTimedOut: false,
    expectedFakes: 2,
    expectedRespawns: 2,
    expectedHash: '71f338dca31cb9e7',
  },
];

const wasmPath = resolve(import.meta.dir, '../src/sim-wasm/sim_wasm_bg.wasm');
initSync({ module: readFileSync(wasmPath) });
new_round();

let failures = 0;

// 1. Check scripted exit run golden hash.
const scriptedLog = new Uint8Array(239);
scriptedLog.fill(INPUT_RIGHT);
scriptedLog[215] = INPUT_RIGHT | INPUT_JUMP;
const scriptedRes = replay_log(scriptedLog) as ReplaySnapshot;
if (
  !scriptedRes.exited ||
  scriptedRes.exitTick !== 239 ||
  scriptedRes.stateHash !== '527e081066050051'
) {
  console.error(
    `FAIL scripted_exit_win: got tick=${scriptedRes.exitTick} exited=${scriptedRes.exited} hash=${scriptedRes.stateHash}`,
  );
  failures++;
} else {
  console.log(
    `PASS scripted_exit_win (tick=${scriptedRes.exitTick}, hash=0x${scriptedRes.stateHash})`,
  );
}

// 2. Check all 5 fixed seeded logs.
for (const v of GOLDEN_VECTORS) {
  const log = generateSeededLog(v.seed, v.len, v.bursty);
  const res = replay_log(log) as ReplaySnapshot;

  const ok =
    res.tick === v.expectedTick &&
    res.timedOut === v.expectedTimedOut &&
    res.fakesTriggered === v.expectedFakes &&
    res.respawnCount === v.expectedRespawns &&
    res.stateHash === v.expectedHash;

  if (!ok) {
    console.error(
      `FAIL ${v.name}: expected (tick=${v.expectedTick}, timedOut=${v.expectedTimedOut}, fakes=${v.expectedFakes}, respawns=${v.expectedRespawns}, hash=0x${v.expectedHash}) ` +
        `got (tick=${res.tick}, timedOut=${res.timedOut}, fakes=${res.fakesTriggered}, respawns=${res.respawnCount}, hash=0x${res.stateHash})`,
    );
    failures++;
  } else {
    console.log(
      `PASS ${v.name} (len=${v.len}, tick=${res.tick}, fakes=${res.fakesTriggered}, respawns=${res.respawnCount}, hash=0x${res.stateHash})`,
    );
  }
}

if (failures > 0) {
  process.exit(1);
}
console.log(
  `All ${GOLDEN_VECTORS.length + 1} golden WASM determinism checks passed.`,
);
