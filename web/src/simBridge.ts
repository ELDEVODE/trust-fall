import init, {
  get_state,
  get_world,
  new_round,
  replay_log,
  step,
} from './sim-wasm/sim_wasm.js';

export const INPUT_LEFT = 1 << 0;
export const INPUT_RIGHT = 1 << 1;
export const INPUT_JUMP = 1 << 2;

export interface StarDto {
  x: number;
  y: number;
}

export interface BridgeDto {
  index: number;
  from: number;
  to: number;
  x1Fp: number;
  y1Fp: number;
  x2Fp: number;
  y2Fp: number;
}

export interface WorldSnapshot {
  widthPx: number;
  heightPx: number;
  fpScale: number;
  tickRate: number;
  maxTicks: number;
  starLedgeHalfWPx: number;
  runnerHalfWPx: number;
  runnerHeightPx: number;
  startStar: number;
  exitStar: number;
  stars: StarDto[];
  bridges: BridgeDto[];
}

export interface StateSnapshot {
  tick: number;
  maxTicks: number;
  tickRate: number;
  fpScale: number;
  xFp: number;
  yFp: number;
  vxFp: number;
  vyFp: number;
  onGround: boolean;
  facing: number;
  brokenBridges: number[];
  justBrokenBridges: number[];
  fakesTriggered: number;
  respawnCount: number;
  exited: boolean;
  exitTick: number;
  timedOut: boolean;
  stateHash: string;
}

let initPromise: Promise<void> | null = null;

export function initSim(): Promise<void> {
  if (!initPromise) {
    initPromise = init().then(() => undefined);
  }
  return initPromise;
}

export function newRound(): StateSnapshot {
  return new_round() as StateSnapshot;
}

export function stepSim(input: number): StateSnapshot {
  return step(input & 0xff) as StateSnapshot;
}

export function getState(): StateSnapshot {
  return get_state() as StateSnapshot;
}

export function getWorld(): WorldSnapshot {
  return get_world() as WorldSnapshot;
}

export function replayLog(inputs: number[]): StateSnapshot {
  return replay_log(Uint8Array.from(inputs)) as StateSnapshot;
}
