// Typed access to the Rust sim. Everything about rules and physics comes from here.
import init, {
  BotPlan,
  Runner,
  Sky,
  describe_map,
  encode_drawing,
  generate_map,
  pack_log,
} from './sim-wasm/sim_wasm.js';

export { BotPlan, LocalRoom, Runner, Sky } from './sim-wasm/sim_wasm.js';

export const TICK_MS = 1000 / 60;
export const ROUND_TICKS = 1200;
export const FP = 256;
export const WORLD_W = 1280;
export const WORLD_H = 720;
export const MAX_DRAWN = 8;

export const Input = { left: 1, right: 2, jump: 4, up: 8, down: 16 } as const;

export type Edge = [number, number];

export interface Star {
  x: number;
  y: number;
}

export interface SkyMap {
  bytes: Uint8Array;
  stars: Star[];
  start: number;
  exit: number;
  real: Edge[];
  legal: Edge[];
}

export interface Bridge {
  a: number;
  b: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Truth {
  real: boolean;
  /** Bit per seat that drew this bridge. */
  owners: number;
}

export interface Score {
  exit: number;
  speed: number;
  memory: number;
  exact: number;
  bluff: number;
  total: number;
}

export interface RunnerState {
  tick: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  surface: 'air' | 'star' | 'bridge';
  facing: number;
  selected: number;
  crumbling: number;
  broken: bigint;
  respawns: number;
  exitTick: number;
  over: boolean;
}

let ready: Promise<unknown> | null = null;

export function loadSim(): Promise<unknown> {
  ready ??= init();
  return ready;
}

export function mapFromSeed(seed: Uint8Array): SkyMap {
  const bytes = generate_map(seed);
  return { bytes, ...(describe_map(bytes) as Omit<SkyMap, 'bytes'>) };
}

export function encodeDrawing(map: SkyMap, edges: Edge[]): Uint8Array {
  return encode_drawing(map.bytes, Uint8Array.from(edges.flat()));
}

export function decodeDrawing(bytes: Uint8Array): Edge[] {
  const edges: Edge[] = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    edges.push([bytes[i], bytes[i + 1]]);
  }
  return edges;
}

export const packLog = pack_log;

export function unpackLog(packed: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i + 1 < packed.length; i += 2) {
    for (let n = 0; n < packed[i + 1]; n++) out.push(packed[i]);
  }
  return Uint8Array.from(out);
}

export function bridgesOf(sky: Sky): Bridge[] {
  return sky.bridges() as Bridge[];
}

export function truthOf(sky: Sky): Truth[] {
  return sky.truth() as Truth[];
}

export function scoresOf(sky: Sky, logs: Uint8Array[]): Score[] {
  return sky.score(logs) as Score[];
}

export function botPlan(
  map: SkyMap,
  memory: number,
  mischief: number,
): BotPlan {
  return new BotPlan(map.bytes, memory, mischief, randomSeed());
}

export function readRunner(runner: Runner): RunnerState {
  const s = runner.state();
  return {
    tick: s[0],
    x: s[1] / FP,
    y: s[2] / FP,
    vx: s[3] / FP,
    vy: s[4] / FP,
    surface: (['air', 'star', 'bridge'] as const)[s[5]],
    facing: s[6],
    selected: s[7],
    crumbling: s[8],
    broken: BigInt(s[9] >>> 0) | (BigInt(s[10] >>> 0) << 32n),
    respawns: s[11],
    exitTick: s[12],
    over: s[13] === 1,
  };
}

export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}
