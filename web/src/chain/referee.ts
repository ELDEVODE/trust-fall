export type StepKind =
  'open' | 'join' | 'enter' | 'sky' | 'seal' | 'reveal' | 'runs' | 'settle';

export interface RefereeStep {
  kind: StepKind;
  round: number;
  status: 'pending' | 'done' | 'failed';
  hash?: string;
}

export interface SealedSeat {
  chainSeat: number;
  drawing: Uint8Array;
  salt: Uint8Array;
  hash: Uint8Array;
}

/** The on-chain side of a match. Every call queues a transaction and returns without blocking play. */
export interface Referee {
  readonly steps: RefereeStep[];
  subscribe(listener: () => void): () => void;
  create(rounds: number): Promise<number | null>;
  /** Opens and starts a match against bots in one transaction. */
  solo(rounds: number, bots: number): Promise<number | null>;
  join(matchId: number): Promise<number | null>;
  /** Reveals the entry salt. The host also passes the bot count, which locks the seats. */
  enter(bots: number | null): Promise<void>;
  drawSky(round: number): Promise<Uint8Array | null>;
  commit(round: number, seals: SealedSeat[]): void;
  reveal(round: number, seals: SealedSeat[]): void;
  submitRuns(
    round: number,
    logs: { chainSeat: number; log: Uint8Array }[],
  ): void;
  settle(): Promise<void>;
  /** Stop trying: the match continues without Stellar. */
  giveUp(): void;
  stop(): void;
}
