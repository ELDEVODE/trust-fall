// Replays the sim crate's golden vectors through the built WASM, so a stale or miscompiled
// bundle cannot ship.
import { readFileSync } from 'node:fs';

import {
  Runner,
  Sky,
  generate_map,
  initSync,
} from '../src/sim-wasm/sim_wasm.js';

const at = (path: string) => new URL(path, import.meta.url);
initSync({
  module: readFileSync(at('../src/sim-wasm/sim_wasm_bg.wasm')),
});

let failed = 0;
const lines = readFileSync(at('../../crates/sim/tests/golden.txt'), 'utf8');
for (const line of lines.trim().split('\n')) {
  const [seed, hash, ticks, , log] = line.split(' ');
  const map = generate_map(new Uint8Array(32).fill(Number(seed)));
  const runner = new Runner(new Sky(map, []));
  for (const input of Buffer.from(log, 'hex')) runner.step(input);
  const ok = runner.hash() === hash && runner.state()[0] === Number(ticks);
  console.log(`${ok ? 'PASS' : 'FAIL'} seed ${seed}: ${runner.hash()}`);
  if (!ok) failed += 1;
}
if (failed > 0) {
  console.error(
    `${failed} golden vector(s) differ: run \`bun run build:wasm\``,
  );
  process.exit(1);
}
