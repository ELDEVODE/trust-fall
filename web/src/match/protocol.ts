// Messages shared with crates/room, which defines what each one does.

export type Phase =
  | 'lobby'
  | 'waiting'
  | 'flash'
  | 'build'
  | 'shuffle'
  | 'run'
  | 'results'
  | 'final';

export interface SeatView {
  name: string;
  bot: boolean;
  connected: boolean;
  chainSeat: number | null;
  sealed: boolean;
  ready: boolean;
  drawing: string | null;
  inputs: string | null;
}

export interface PlayedRound {
  seed: string;
  drawings: (string | null)[];
  logs: string[];
}

export interface Snapshot {
  code: string;
  host: number;
  phase: Phase;
  endsIn: number | null;
  round: number;
  rounds: number;
  matchId: number | null;
  offline: boolean;
  seed: string | null;
  seats: SeatView[];
  history: PlayedRound[];
}

export type ClientMsg =
  | { type: 'bots'; count: number }
  | { type: 'chain'; matchId: number }
  | { type: 'chainSeat'; matchId: number; seat: number }
  | { type: 'start' | 'offline' | 'ready' }
  | { type: 'sky'; round: number; seed: string }
  | { type: 'seal'; seat: number; hash: string }
  | { type: 'reveal'; seat: number; drawing: string; salt: string }
  | { type: 'inputs'; seat: number; data: string }
  | { type: 'finish'; seat: number; log: string };

/** Room timings the client needs; keep in step with crates/room. */
export const BUILD_GRACE_MS = 1500;
export const COUNTDOWN_MS = 3000;
export const RUN_AFTER_START_MS = 20_000 + 1500;

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex: string): Uint8Array {
  return Uint8Array.from({ length: hex.length / 2 }, (_, i) =>
    Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16),
  );
}
