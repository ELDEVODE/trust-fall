/* tslint:disable */
/* eslint-disable */
export const memory: WebAssembly.Memory;
export const __wbg_botplan_free: (a: number, b: number) => void;
export const __wbg_runner_free: (a: number, b: number) => void;
export const __wbg_sky_free: (a: number, b: number) => void;
export const botplan_drawing: (a: number) => [number, number];
export const botplan_new: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
export const botplan_run: (a: number, b: number, c: number) => [number, number];
export const describe_map: (a: number, b: number) => [number, number, number];
export const encode_drawing: (a: number, b: number, c: number, d: number) => [number, number, number, number];
export const generate_map: (a: number, b: number) => [number, number, number, number];
export const pack_log: (a: number, b: number) => [number, number];
export const runner_hash: (a: number) => [number, number];
export const runner_new: (a: number) => number;
export const runner_state: (a: number) => [number, number];
export const runner_step: (a: number, b: number) => void;
export const sky_bridges: (a: number) => [number, number, number];
export const sky_new: (a: number, b: number, c: number, d: number) => [number, number, number];
export const sky_score: (a: number, b: number, c: number) => [number, number, number];
export const sky_truth: (a: number) => [number, number, number];
export const __wbindgen_malloc: (a: number, b: number) => number;
export const __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
export const __wbindgen_free: (a: number, b: number, c: number) => void;
export const __wbindgen_externrefs: WebAssembly.Table;
export const __externref_table_dealloc: (a: number) => void;
export const __externref_table_alloc: () => number;
export const __externref_drop_slice: (a: number, b: number) => void;
export const __wbindgen_start: () => void;
