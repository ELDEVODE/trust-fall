import { motion } from 'motion/react';

import { txUrl } from '../chain/links';
import { standings } from '../match/match';
import type { ScreenProps } from './Game';
import { Avatar, Check, Offline, Spinner } from './icons';

export function Final({ view, onLeave }: ScreenProps) {
  const { snapshot, players, me } = view;
  const table = standings(view);
  const best = table[0];
  const winners = table.filter(
    (s) =>
      s.points === best.points &&
      s.exits === best.exits &&
      s.time === best.time,
  );
  const names = winners.map((s) =>
    s.seat === me ? 'You' : players[s.seat].name,
  );
  const headline =
    names.length > 1
      ? `${names.join(' and ')} share the win`
      : names[0] === 'You'
        ? 'You win'
        : `${names[0]} wins`;
  const settle = view.steps.findLast((step) => step.kind === 'settle');
  const verified = snapshot.matchId !== null && !snapshot.offline;

  return (
    <div className="screen final">
      <motion.div
        className="panel board"
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
      >
        <header>
          <div className="podium">
            <Avatar color={players[best.seat].color} size={78} />
            <h2>{headline}</h2>
          </div>
        </header>
        <table className="scores">
          <thead>
            <tr>
              <th>Runner</th>
              <th>Exits reached</th>
              <th>Points</th>
            </tr>
          </thead>
          <tbody>
            {table.map(({ seat, points, exits }) => (
              <tr key={seat} className={seat === me ? 'me' : ''}>
                <td>
                  <span className="who">
                    <Avatar color={players[seat].color} size={36} />
                    {seat === me ? 'You' : players[seat].name}
                  </span>
                </td>
                <td>
                  {exits} of {snapshot.rounds}
                </td>
                <td className="sum">{points}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <footer>
          {!verified ? (
            <div className="chip chip--off">
              <Offline /> Practice match, not on Stellar
            </div>
          ) : settle?.status === 'done' ? (
            <a
              className="chip"
              href={
                settle.hash
                  ? txUrl(settle.hash)
                  : `#/verify/${snapshot.matchId}`
              }
              target="_blank"
              rel="noreferrer"
            >
              <Check /> Settled by the contract
            </a>
          ) : settle?.status === 'failed' ? (
            <div className="chip chip--off">
              <Offline /> Not settled yet
            </div>
          ) : (
            <div className="chip chip--busy" role="status">
              <Spinner /> The contract is checking every run
            </div>
          )}
          <div className="row">
            {verified && (
              <a
                className="btn"
                href={`#/verify/${snapshot.matchId}`}
                target="_blank"
                rel="noreferrer"
              >
                Check it yourself
              </a>
            )}
            <button
              type="button"
              className="btn btn--primary"
              onClick={onLeave}
            >
              Play again
            </button>
          </div>
        </footer>
      </motion.div>
    </div>
  );
}
