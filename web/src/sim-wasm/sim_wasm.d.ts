/* tslint:disable */
/* eslint-disable */

/**
 * A bot's drawing for one round, plus what it remembers when it runs.
 */
export class BotPlan {
    free(): void;
    [Symbol.dispose](): void;
    drawing(): Uint8Array;
    constructor(map: Uint8Array | number[], memory: number, mischief: number, seed: number);
    /**
     * Plays the whole round and returns one input byte per tick.
     */
    run(sky: Sky, seed: number): Uint8Array;
}

/**
 * A match against bots, run entirely in this browser by the same state machine the server uses.
 */
export class LocalRoom {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Applies one JSON message from the only human here. Returns why it was refused, if it was.
     */
    handle(message: string, now: number): string | undefined;
    constructor(name: string, rounds: number);
    snapshot(now: number): string;
    tick(now: number): boolean;
}

/**
 * One runner on a [`Sky`]. The browser owns one per player and steps them independently.
 */
export class Runner {
    free(): void;
    [Symbol.dispose](): void;
    hash(): string;
    constructor(sky: Sky);
    /**
     * `[tick, x, y, vx, vy, surface, facing, selected, crumbling, broken low, broken high,
     * respawns, exit tick, over]`. A flat array because this is read for every runner, every tick.
     * `surface` is 0 in the air, 1 on a star, 2 on a bridge; missing bridges are -1.
     */
    state(): Int32Array;
    step(input: number): void;
}

/**
 * The overlaid sky everyone runs on. `drawings` has one entry per seat, empty for a forfeit.
 */
export class Sky {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Geometry only: which bridges are real stays out of the render path until the round ends.
     */
    bridges(): any;
    constructor(map: Uint8Array | number[], drawings: Uint8Array[]);
    /**
     * Scores the round from each seat's packed input log.
     */
    score(logs: Uint8Array[]): any;
    /**
     * For the results screen: which bridges held, and who drew each one (bit per seat).
     */
    truth(): any;
}

export function describe_map(map: Uint8Array | number[]): any;

/**
 * Turns a flat `[a, b, a, b, ...]` list into the canonical bytes that get sealed.
 */
export function encode_drawing(map: Uint8Array | number[], edges: Uint8Array | number[]): Uint8Array;

/**
 * Derives a round's map from its seed, exactly as the contract does.
 */
export function generate_map(seed: Uint8Array | number[]): Uint8Array;

/**
 * Packs one-byte-per-tick inputs into the run-length form the contract replays.
 */
export function pack_log(inputs: Uint8Array | number[]): Uint8Array;

/**
 * The hash that seals a drawing, byte for byte the contract's `seal_hash`.
 */
export function seal_hash(match_id: number, round: number, seat: number, drawing: Uint8Array | number[], salt: Uint8Array | number[]): Uint8Array;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_botplan_free: (a: number, b: number) => void;
    readonly __wbg_localroom_free: (a: number, b: number) => void;
    readonly __wbg_runner_free: (a: number, b: number) => void;
    readonly __wbg_sky_free: (a: number, b: number) => void;
    readonly botplan_drawing: (a: number) => [number, number];
    readonly botplan_new: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly botplan_run: (a: number, b: number, c: number) => [number, number];
    readonly describe_map: (a: number, b: number) => [number, number, number];
    readonly encode_drawing: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly generate_map: (a: number, b: number) => [number, number, number, number];
    readonly localroom_handle: (a: number, b: number, c: number, d: number) => [number, number];
    readonly localroom_new: (a: number, b: number, c: number) => number;
    readonly localroom_snapshot: (a: number, b: number) => [number, number];
    readonly localroom_tick: (a: number, b: number) => number;
    readonly pack_log: (a: number, b: number) => [number, number];
    readonly runner_hash: (a: number) => [number, number];
    readonly runner_new: (a: number) => number;
    readonly runner_state: (a: number) => [number, number];
    readonly runner_step: (a: number, b: number) => void;
    readonly seal_hash: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
    readonly sky_bridges: (a: number) => [number, number, number];
    readonly sky_new: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly sky_score: (a: number, b: number, c: number) => [number, number, number];
    readonly sky_truth: (a: number) => [number, number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
