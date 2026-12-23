import { useEffect, useRef, useState } from 'react';

import {
  type Audit,
  type AuditedRound,
  type Check as Finding,
  auditMatch,
} from '../chain/audit';
import { CONTRACT_ID } from '../chain/config';
import { contractUrl } from '../chain/links';
import { SCARVES } from '../scene/palette';
import { type Player, Stage } from '../scene/stage';
import { loadSim } from '../sim';
import { Avatar, Check, Cross, Spinner } from './icons';

type Loaded = Audit | 'loading' | 'missing' | 'unreachable';

/** Recomputes a finished match from what the contract stored. Needs no game server. */
export default function Verify({ matchId }: { matchId: number | null }) {
  const [entry, setEntry] = useState(matchId?.toString() ?? '');
  return (
    <div className="page">
      <main>
        <a href="#/">Back to the game</a>
        <h1>Check a match</h1>
        <p className="lede">
          The contract keeps every sealed drawing, every sky and every
          player&rsquo;s inputs. This page downloads them from Stellar and plays
          the whole match again in your browser. If one number were off, it
          would show here.
        </p>
        <form
          className="row"
          onSubmit={(event) => {
            event.preventDefault();
            location.hash = `#/verify/${entry}`;
          }}
        >
          <input
            className="input"
            aria-label="Match number"
            placeholder="Match number"
            inputMode="numeric"
            pattern="[0-9]+"
            required
            value={entry}
            onChange={(event) => setEntry(event.target.value)}
          />
          <button type="submit" className="btn btn--primary">
            Check
          </button>
        </form>
        {matchId !== null && <Report key={matchId} matchId={matchId} />}
      </main>
    </div>
  );
}

function Report({ matchId }: { matchId: number }) {
  const [audit, setAudit] = useState<Loaded>('loading');
  useEffect(() => {
    let current = true;
    loadSim()
      .then(() => auditMatch(matchId))
      .then((result) => current && setAudit(result ?? 'missing'))
      .catch((error: unknown) => {
        console.error(error);
        if (current) setAudit('unreachable');
      });
    return () => {
      current = false;
    };
  }, [matchId]);

  if (audit === 'loading') {
    return (
      <p className="loading" role="status">
        <Spinner /> Downloading match {matchId} from Stellar
      </p>
    );
  }
  if (audit === 'missing') {
    return <p className="error">The contract has no match {matchId}.</p>;
  }
  if (audit === 'unreachable') {
    return (
      <p className="error">Stellar did not answer. Reload to try again.</p>
    );
  }
  return <Findings audit={audit} />;
}

function Findings({ audit }: { audit: Audit }) {
  const { match, rounds, totals } = audit;
  const settled = match.winners.length > 0;
  const humans = match.seats.filter((seat) => !seat.bot).length;
  const players: Player[] = match.seats.map((seat, i) => ({
    name: seat.bot ? `Bot ${i + 1 - humans}` : `Player ${i + 1}`,
    color: SCARVES[i],
  }));
  const all = [...rounds.flatMap((r) => r.checks), ...audit.checks];
  const passed = all.every((check) => check.ok);
  return (
    <>
      <h2>
        Match {audit.id}
        {': '}
        {!passed
          ? 'something does not add up'
          : settled
            ? 'everything adds up'
            : 'still being played, correct so far'}
      </h2>
      <table className="scores">
        <thead>
          <tr>
            <th>Runner</th>
            <th>Account</th>
            <th>Points</th>
          </tr>
        </thead>
        <tbody>
          {players.map(({ name, color }, seat) => (
            <tr key={name}>
              <td>
                <span className="who">
                  <Avatar color={color} size={36} />
                  {name}
                  {match.winners.includes(seat) && ' ★'}
                </span>
              </td>
              <td title={match.seats[seat].player}>
                {short(match.seats[seat].player)}
              </td>
              <td className="sum">{totals[seat]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <CheckList checks={audit.checks} />
      {rounds.length > 0 && <Rounds rounds={rounds} players={players} />}
      <p className="note">
        <a href={contractUrl(CONTRACT_ID)} target="_blank" rel="noreferrer">
          See the contract on Stellar Expert
        </a>
      </p>
    </>
  );
}

function Rounds({
  rounds,
  players,
}: {
  rounds: AuditedRound[];
  players: Player[];
}) {
  const [index, setIndex] = useState(0);
  const round = rounds[index];
  return (
    <>
      <h2>Round by round</h2>
      <div className="tabs">
        {rounds.map(({ number, checks }, i) => (
          <button
            type="button"
            key={number}
            className="btn btn--small"
            aria-pressed={i === index}
            onClick={() => setIndex(i)}
          >
            Round {number}
            {checks.some((check) => !check.ok) && ' ✕'}
          </button>
        ))}
      </div>
      <Replay key={round.number} round={round} players={players} />
      <CheckList checks={round.checks} />
    </>
  );
}

function CheckList({ checks }: { checks: Finding[] }) {
  return (
    <ul className="checks">
      {checks.map(({ ok, claim, detail }) => (
        <li className="check" key={claim}>
          {ok ? <Check /> : <Cross />}
          <span>
            {claim}
            <small>{detail}</small>
          </span>
          <span>{ok ? 'Correct' : 'Wrong'}</span>
        </li>
      ))}
    </ul>
  );
}

/** Plays the recorded inputs through the game's own renderer. */
function Replay({
  round,
  players,
}: {
  round: AuditedRound;
  players: Player[];
}) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [take, setTake] = useState(0);

  useEffect(() => {
    let created: Stage | null = null;
    let gone = false;
    void Stage.create(host.current!).then((ready) => {
      created = ready;
      if (gone) ready.dispose();
      else setStage(ready);
    });
    return () => {
      gone = true;
      created?.dispose();
    };
  }, []);

  useEffect(() => {
    if (!stage) return;
    stage.setMap(round.map, false);
    const sources = round.runs.map((log) => ({ kind: 'script', log }) as const);
    stage.startRun(round.sky, players, -1, sources, 0, {
      send: () => {},
      finish: () => {},
    });
    const longest = Math.max(...round.runs.map((log) => log.length));
    const timer = window.setTimeout(
      () => stage.showTruth(round.sky, players),
      (longest * 1000) / 60 + 900,
    );
    return () => window.clearTimeout(timer);
    // `take` restarts the replay.
  }, [stage, round, players, take]);

  return (
    <>
      <div className="replay" ref={host} />
      <button type="button" className="link" onClick={() => setTake(take + 1)}>
        Watch again
      </button>
    </>
  );
}

function short(address: string): string {
  return `${address.slice(0, 5)}…${address.slice(-5)}`;
}
