import {
  type BotPlan,
  ROUND_TICKS,
  Runner,
  type RunnerState,
  type Sky,
  TICK_MS,
  packLog,
  readRunner,
} from '../sim';

/** Where a seat's inputs come from. */
export type Source =
  | { kind: 'me' }
  | { kind: 'script'; log: Uint8Array }
  /** Another player's browser, a few ticks behind. */
  | { kind: 'remote' };

export type RunEvent =
  | { type: 'jump' | 'land' | 'respawn' | 'exit' | 'aim'; seat: number }
  | { type: 'crumble' | 'shatter'; seat: number; bridge: number };

interface Lane {
  seat: number;
  source: Source;
  runner: Runner;
  prev: RunnerState;
  state: RunnerState;
  /** Every input applied or received so far. */
  inputs: number[];
  sent: number;
  finished: boolean;
}

const SEND_EVERY_TICKS = 6;
/** Remote runners play this far behind, so a late packet does not make them stutter. */
const REMOTE_DELAY_TICKS = 9;

export interface RunHooks {
  event(event: RunEvent): void;
  /** New inputs from a seat this browser controls. */
  send(seat: number, inputs: Uint8Array): void;
  /** A controlled seat is done; `log` is packed for the contract. */
  finish(seat: number, log: Uint8Array): void;
}

/** Steps every runner in a round at 60 ticks per second, whatever the screen's frame rate. */
export class Run {
  readonly lanes: Lane[];
  private clock = 0;
  /** Bots may finish faster once nobody is left to race them. */
  speed = 1;

  constructor(
    sky: Sky,
    sources: Source[],
    private readonly hooks: RunHooks,
  ) {
    this.lanes = sources.map((source, seat) => {
      const runner = new Runner(sky);
      const state = readRunner(runner);
      return {
        seat,
        source,
        runner,
        prev: state,
        state,
        inputs: [],
        sent: 0,
        finished: false,
      };
    });
  }

  static script(plan: BotPlan, sky: Sky, seed: number): Source {
    return { kind: 'script', log: plan.run(sky, seed) };
  }

  /** Inputs that arrived from another player. */
  receive(seat: number, tick: number, data: Uint8Array) {
    const lane = this.lanes[seat];
    if (lane?.source.kind !== 'remote' || tick > lane.inputs.length) return;
    lane.inputs.push(...data.slice(lane.inputs.length - tick));
  }

  /** Runs a finished log to its end. */
  static replay(sky: Sky, inputs: Uint8Array): RunnerState {
    const runner = new Runner(sky);
    for (const input of inputs) runner.step(input);
    return readRunner(runner);
  }

  /** Catches up with inputs the room already has, for players who reload mid-run. */
  restore(inputs: Uint8Array[], elapsedMs: number) {
    this.clock = Math.max(0, elapsedMs);
    for (const lane of this.lanes) {
      lane.inputs.push(...inputs[lane.seat]);
      lane.sent = lane.inputs.length;
      for (const input of lane.inputs) lane.runner.step(input);
      lane.state = readRunner(lane.runner);
      lane.prev = lane.state;
    }
  }

  /** How far the current frame sits between the last two ticks, from 0 to 1. */
  get blend() {
    return Math.min(1, (this.clock % TICK_MS) / TICK_MS);
  }

  /** `input` is only read when a tick actually happens, so quick taps are never lost. */
  update(dtMs: number, input: () => number) {
    this.clock += dtMs * this.speed;
    const tick = Math.min(ROUND_TICKS, Math.floor(this.clock / TICK_MS));
    for (const lane of this.lanes) {
      const target =
        lane.source.kind === 'remote' ? tick - REMOTE_DELAY_TICKS : tick;
      while (lane.state.tick < target && !lane.state.over) {
        const next = this.nextInput(lane, input);
        if (next === undefined) break;
        this.step(lane, next);
      }
      if (lane.source.kind !== 'remote') this.report(lane);
    }
  }

  private nextInput(lane: Lane, read: () => number): number | undefined {
    switch (lane.source.kind) {
      case 'me': {
        const input = read();
        lane.inputs.push(input);
        return input;
      }
      case 'script': {
        const input = lane.source.log[lane.state.tick] ?? 0;
        lane.inputs.push(input);
        return input;
      }
      case 'remote':
        return lane.inputs[lane.state.tick];
    }
  }

  private step(lane: Lane, input: number) {
    lane.runner.step(input);
    const prev = lane.state;
    const state = readRunner(lane.runner);
    lane.prev = prev;
    lane.state = state;

    const { seat } = lane;
    const emit = (type: 'jump' | 'land' | 'respawn' | 'exit' | 'aim') =>
      this.hooks.event({ type, seat });
    if (state.respawns > prev.respawns) {
      // Do not slide back across the sky.
      lane.prev = state;
      emit('respawn');
    } else if (prev.surface === 'air' && state.surface !== 'air') {
      emit('land');
    } else if (prev.surface !== 'air' && state.vy < -1) {
      emit('jump');
    }
    if (state.crumbling >= 0 && state.crumbling !== prev.crumbling) {
      this.hooks.event({ type: 'crumble', seat, bridge: state.crumbling });
    }
    const gone = state.broken & ~prev.broken;
    for (let i = 0; gone >> BigInt(i) > 0n; i++) {
      if ((gone >> BigInt(i)) & 1n) {
        this.hooks.event({ type: 'shatter', seat, bridge: i });
      }
    }
    if (state.exitTick > 0) emit('exit');
    if (
      state.selected !== prev.selected &&
      state.surface === prev.surface &&
      state.facing === prev.facing
    ) {
      emit('aim');
    }
  }

  private report(lane: Lane) {
    if (lane.finished) return;
    const pending = lane.inputs.length - lane.sent;
    if (pending >= SEND_EVERY_TICKS || (lane.state.over && pending > 0)) {
      this.hooks.send(lane.seat, Uint8Array.from(lane.inputs.slice(lane.sent)));
      lane.sent = lane.inputs.length;
    }
    if (lane.state.over) {
      lane.finished = true;
      this.hooks.finish(lane.seat, packLog(Uint8Array.from(lane.inputs)));
    }
  }
}
