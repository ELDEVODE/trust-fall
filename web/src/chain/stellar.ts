import type { Keypair, rpc } from '@stellar/stellar-sdk';
import type {
  AssembledTransaction,
  Result,
} from '@stellar/stellar-sdk/contract';
import { Buffer } from 'buffer';

import { seal_hash } from '../sim-wasm/sim_wasm.js';
import { trustFall } from './client';
import { type Client, Errors, type Record } from './contract';
import { approve, currentAccount } from './passkey';
import type { Referee, RefereeStep, SealedSeat, StepKind } from './referee';
import { forgetFunding, openSession } from './session';

const RETRY_MS = 1200;
/** Longer than any deadline a step may have to wait for (see the contract's `*_SECONDS`). */
const GIVE_UP_MS = 110_000;

const SETTLE_POLL_MS = 3000;
const SETTLE_POLLS = 12;

/** The contract says "not yet": another player or the next ledger has to come first. */
const NOT_YET = new Set(['WrongPhase', 'TooEarly']);

const bytes = (data: Uint8Array) => Buffer.from(data);
const delay = (ms: number) => new Promise((done) => setTimeout(done, ms));

type Call<T> = (client: Client) => Promise<AssembledTransaction<Result<T>>>;

/** Name of the contract error the simulation ran into, if it did. */
function refusalOf(simulation?: rpc.Api.SimulateTransactionResponse) {
  if (!simulation || !('error' in simulation)) return null;
  const code = /Error\(Contract, #(\d+)\)/.exec(simulation.error)?.[1];
  return (
    Errors[Number(code) as keyof typeof Errors]?.message ?? simulation.error
  );
}

/** Gets the session key ready, so the first match does not wait for Friendbot. */
export function warmUp() {
  openSession().catch(() => {});
}

export async function recordOf(account: string | null): Promise<Record> {
  const player = account ?? (await openSession()).publicKey();
  return (await trustFall().get_record({ player })).result;
}

export function openReferee(): Referee {
  return new StellarReferee(openSession());
}

/**
 * Sends this browser's moves to the contract, one after another. Play never waits for it,
 * except for the next sky, which only the contract can draw.
 */
class StellarReferee implements Referee {
  steps: RefereeStep[] = [];
  private readonly listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private matchId = 0;
  private seat = 0;
  private readonly entrySalt = bytes(
    crypto.getRandomValues(new Uint8Array(32)),
  );
  private readonly sent = new Set<string>();
  private stopped = false;
  private readonly account = currentAccount();

  constructor(private readonly session: Promise<Keypair>) {
    // Reported by whichever step needs the key first.
    session.catch(() => {});
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // --- Opening a match ---

  async solo(rounds: number, bots: number) {
    const id = await this.submit('open', 0, async (client) => {
      return client.solo({
        host: await this.player(),
        session: await this.address(),
        rounds,
        bots,
        salt: this.entrySalt,
      });
    });
    if (id !== null) this.matchId = id;
    return id;
  }

  async create(rounds: number) {
    const id = await this.submit('open', 0, async (client) => {
      return client.create({
        host: await this.player(),
        session: await this.address(),
        rounds,
        seal: this.entrySeal(),
      });
    });
    if (id !== null) this.matchId = id;
    return id;
  }

  async join(matchId: number) {
    this.matchId = matchId;
    const seat = await this.submit('join', 0, async (client) => {
      return client.join({
        match_id: matchId,
        player: await this.player(),
        session: await this.address(),
        seal: this.entrySeal(),
      });
    });
    if (seat !== null) this.seat = seat;
    return seat;
  }

  resume(matchId: number, seat: number) {
    this.matchId = matchId;
    this.seat = seat;
  }

  async enter(bots: number | null) {
    // Queued together, so that nothing else slips in between the two.
    if (bots !== null) {
      void this.submit('enter', 0, async (client) =>
        client.start({
          match_id: this.matchId,
          session: await this.address(),
          bots,
        }),
      );
    }
    const salt = this.entrySalt;
    await this.submit('reveal', 0, async (client) =>
      client.reveal({
        match_id: this.matchId,
        round: 0,
        session: await this.address(),
        reveals: [[this.seat, Buffer.alloc(0), salt]],
      }),
    );
  }

  private entrySeal() {
    return bytes(seal_hash(0, 0, 0, new Uint8Array(), this.entrySalt));
  }

  // --- A round ---

  async drawSky(round: number) {
    // Anyone may draw the sky, so it can already be there.
    const drawn = await this.readSky(round);
    if (drawn) return drawn;
    const seed = await this.submit('sky', round, (client) =>
      client.draw_sky({ match_id: this.matchId }),
    );
    return seed ? new Uint8Array(seed) : this.readSky(round);
  }

  private async readSky(round: number): Promise<Uint8Array | null> {
    try {
      const query = { match_id: this.matchId, round };
      const { result } = await trustFall().get_round(query);
      return result ? new Uint8Array(result.seed) : null;
    } catch {
      return null;
    }
  }

  commit(round: number, seals: SealedSeat[]) {
    const fresh = seals.filter((s) => this.once('commit', round, s.chainSeat));
    if (fresh.length === 0) return;
    void this.submit('seal', round, async (client) =>
      client.commit({
        match_id: this.matchId,
        round,
        session: await this.address(),
        seals: fresh.map((s) => [s.chainSeat, bytes(s.hash)] as const),
      }),
    );
  }

  reveal(round: number, seals: SealedSeat[]) {
    const fresh = seals.filter((s) => this.once('reveal', round, s.chainSeat));
    if (fresh.length === 0) return;
    void this.submit('reveal', round, async (client) =>
      client.reveal({
        match_id: this.matchId,
        round,
        session: await this.address(),
        reveals: fresh.map(
          (s) => [s.chainSeat, bytes(s.drawing), bytes(s.salt)] as const,
        ),
      }),
    );
  }

  submitRuns(round: number, logs: { chainSeat: number; log: Uint8Array }[]) {
    const fresh = logs.filter((l) => this.once('run', round, l.chainSeat));
    if (fresh.length === 0) return;
    void this.submit('runs', round, async (client) =>
      client.submit_runs({
        match_id: this.matchId,
        round,
        session: await this.address(),
        logs: fresh.map((l) => [l.chainSeat, bytes(l.log)] as const),
      }),
    );
  }

  async settle() {
    await this.submit('settle', 0, (client) =>
      client.settle({ match_id: this.matchId }),
    );
  }

  async awaitSettled() {
    const update = this.addStep('settle', 0);
    for (let i = 0; i < SETTLE_POLLS; i++) {
      await delay(SETTLE_POLL_MS);
      const game = await trustFall()
        .get_match({ match_id: this.matchId })
        .then((tx) => tx.result)
        .catch(() => undefined);
      if (game && game.winners.length > 0) {
        update({ status: 'done' });
        return;
      }
    }
    // The host is gone. Settling is open to anyone.
    await this.settle();
  }

  giveUp() {
    this.stopped = true;
  }

  /** The player left. Moves already queued still go out, so rivals can finish. */
  stop() {
    this.listeners.clear();
  }

  // --- Plumbing ---

  private once(step: string, round: number, seat: number): boolean {
    const key = `${step}:${round}:${seat}`;
    if (this.sent.has(key)) return false;
    this.sent.add(key);
    return true;
  }

  /** Who gets the credit: the player's passkey account, or else this browser's own key. */
  private async player() {
    return this.account ?? (await this.address());
  }

  private async address() {
    return (await this.session).publicKey();
  }

  /** Queues one transaction. Resolves with its result, or null if it could not be done. */
  private submit<T>(
    kind: StepKind,
    round: number,
    call: Call<T>,
  ): Promise<T | null> {
    const update = this.addStep(kind, round);
    const job = this.queue.then(async () => {
      try {
        const { value, hash } = await this.send(call);
        update({ status: 'done', hash });
        return value;
      } catch (error) {
        console.warn(`Stellar: ${kind} in round ${round} failed`, error);
        update({ status: 'failed' });
        return null;
      }
    });
    this.queue = job;
    return job;
  }

  /** Shows a step as pending and returns a way to update it. */
  private addStep(kind: StepKind, round: number) {
    const index = this.steps.length;
    this.steps = [...this.steps, { kind, round, status: 'pending' }];
    this.changed();
    return (step: Partial<RefereeStep>) => {
      this.steps = this.steps.map((s, i) =>
        i === index ? { ...s, ...step } : s,
      );
      this.changed();
    };
  }

  private async send<T>(call: Call<T>): Promise<{ value: T; hash: string }> {
    const key = await this.session;
    const client = trustFall(key);
    const deadline = Date.now() + GIVE_UP_MS;
    for (;;) {
      if (this.stopped) throw new Error('Playing on without Stellar');
      const wait = () => {
        if (Date.now() > deadline) throw new Error('Waited too long');
        return delay(RETRY_MS);
      };
      const tx = await call(client).catch((error: unknown) => {
        if (/account not found/i.test(String(error))) forgetFunding(key);
        throw error;
      });
      const refusal = refusalOf(tx.simulation);
      if (refusal) {
        if (!NOT_YET.has(refusal)) throw new Error(refusal);
        await wait();
        continue;
      }
      // Only opening or joining a match needs the player's own approval.
      const { account } = this;
      if (account && tx.needsNonInvokerSigningBy().includes(account)) {
        await approve(tx, account);
      }
      let sent;
      try {
        sent = await tx.signAndSend();
      } catch (error) {
        // The RPC node has not caught up with our previous transaction, or is busy.
        if (!/TRY_AGAIN_LATER|BadSeq/i.test(String(error))) throw error;
        await wait();
        continue;
      }
      if (sent.getTransactionResponse?.status !== 'SUCCESS') {
        // Something changed between the simulation and the ledger. Look again.
        await wait();
        continue;
      }
      // The simulated result can differ from the real one: the sky uses that ledger's randomness.
      return {
        value: sent.result.unwrap(),
        hash: sent.sendTransactionResponse!.hash,
      };
    }
  }

  private changed() {
    for (const listener of this.listeners) listener();
  }
}
