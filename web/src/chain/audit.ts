import {
  type Edge,
  Runner,
  type Score,
  Sky,
  type SkyMap,
  decodeDrawing,
  mapFromSeed,
  scoresOf,
  unpackLog,
} from '../sim';
import { toHex } from '../match/protocol';
import { seal_hash } from '../sim-wasm/sim_wasm.js';
import { trustFall } from './client';
import type { Match, Run } from './contract';

export interface Check {
  ok: boolean;
  claim: string;
  detail: string;
}

export interface AuditedRound {
  number: number;
  map: SkyMap;
  sky: Sky;
  drawings: Edge[][];
  /** One input per tick, by seat. */
  runs: Uint8Array[];
  scores: Score[];
  checks: Check[];
}

export interface Audit {
  id: number;
  match: Match;
  rounds: AuditedRound[];
  /** Points per seat, computed here. */
  totals: number[];
  checks: Check[];
}

/**
 * Downloads everything the contract stored about a match and recomputes it in this browser:
 * nothing shown on the Verify page comes from the game server.
 */
export async function auditMatch(id: number): Promise<Audit | null> {
  const client = trustFall();
  const match = (await client.get_match({ match_id: id })).result;
  if (!match) return null;
  const numbers = Array.from({ length: match.round }, (_, i) => i + 1);
  const rounds = await Promise.all(
    numbers.map((round) => auditRound(id, match, round)),
  );
  const totals = match.seats.map((_, seat) =>
    rounds.reduce((sum, round) => sum + round.scores[seat].total, 0),
  );
  const checks: Check[] = [];
  if (match.winners.length > 0) {
    checks.push({
      ok: totals.every((points, seat) => points === match.totals[seat]),
      claim: 'The final points add up',
      detail: `Contract: ${match.totals.join(', ')}. This browser: ${totals.join(', ')}.`,
    });
  }
  return { id, match, rounds, totals, checks };
}

async function auditRound(
  id: number,
  match: Match,
  number: number,
): Promise<AuditedRound> {
  const client = trustFall();
  const seats = match.seats.map((_, seat) => seat);
  const [stored, ...runs] = await Promise.all([
    client.get_round({ match_id: id, round: number }).then((tx) => tx.result),
    ...seats.map((seat) =>
      client
        .get_run({ match_id: id, round: number, seat })
        .then((tx) => tx.result),
    ),
  ]);
  if (!stored) throw new Error(`Round ${number} is missing`);

  const map = mapFromSeed(new Uint8Array(stored.seed));
  const drawings = seats.map(
    (seat) => new Uint8Array(stored.drawings[seat] ?? []),
  );
  const sky = new Sky(map.bytes, drawings);
  const logs = runs.map((run) => new Uint8Array(run?.log ?? []));
  const verified = runs.filter((run) => run !== undefined);

  const sealed = seats.filter((seat) => stored.drawings[seat]);
  const sealsMatch = sealed.every((seat) => {
    const salt = new Uint8Array(stored.salts[seat]!);
    const hash = seal_hash(id, number, seat, drawings[seat], salt);
    return same(hash, stored.commits[seat]!);
  });
  const checks: Check[] = [
    {
      ok: same(map.bytes, stored.sky),
      claim: 'The sky grew from its seed',
      detail: `Seed ${toHex(new Uint8Array(stored.seed))}`,
    },
    {
      ok: sealsMatch,
      claim: 'Nobody changed a drawing after sealing it',
      detail: `${sealed.length} of ${seats.length} drawings were sealed and revealed; each matches its hash.`,
    },
    {
      ok: runs.every((run, seat) => !run || sameRun(sky, logs[seat], run)),
      claim: 'Every run replays to the same end',
      detail: `${verified.length} of ${seats.length} runs recorded, ${verified.reduce(
        (sum, run) => sum + run.ticks,
        0,
      )} ticks replayed. The contract did the same before it accepted them.`,
    },
  ];
  return {
    number,
    map,
    sky,
    drawings: drawings.map(decodeDrawing),
    runs: logs.map(unpackLog),
    scores: scoresOf(sky, logs),
    checks,
  };
}

function sameRun(sky: Sky, log: Uint8Array, run: Run): boolean {
  const runner = new Runner(sky);
  for (const input of unpackLog(log)) runner.step(input);
  return runner.hash() === run.state_hash.toString(16).padStart(16, '0');
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}
