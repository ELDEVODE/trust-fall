/* tslint:disable */
/* eslint-disable */

/**
 * Returns the current round state snapshot.
 */
export function get_state(): any;

/**
 * Returns the static geometry of the active world for rendering.
 */
export function get_world(): any;

/**
 * Initializes a new round with the hardcoded constellation and returns the initial state.
 */
export function new_round(): any;

/**
 * Replays a recorded per-tick input log from tick 0 on the active world and returns the final state.
 */
export function replay_log(inputs: Uint8Array | number[]): any;

/**
 * Advances the active round by one tick using `input` bitflags and returns the new state.
 */
export function step(input: number): any;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly get_state: () => [number, number, number];
    readonly get_world: () => [number, number, number];
    readonly new_round: () => [number, number, number];
    readonly replay_log: (a: number, b: number) => [number, number, number];
    readonly step: (a: number) => [number, number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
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
