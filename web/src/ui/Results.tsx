import { motion } from 'motion/react';
import { useEffect, useState } from 'react';

import { ChainChip } from './ChainChip';
import type { ScreenProps } from './Game';
import { Avatar } from './icons';
import { useCountdown } from './useCountdown';

/** Time to look at the unmasked sky before the scores cover it. */
const LOOK_MS = 4200;

export function Results({ match, view }: ScreenProps) {
  const [showScores, setShowScores] = useState(false);
  const left = useCountdown(view.endsAt);
  const { snapshot, players, me } = view;
  const round = view.scores.at(-1);
  const exits = view.exits.at(-1);
  const ready = snapshot.seats[me].ready;
  const last = snapshot.round === snapshot.rounds;

  useEffect(() => {
    const timer = window.setTimeout(() => setShowScores(true), LOOK_MS);
    return () => window.clearTimeout(timer);
  }, []);

  if (!round || !exits) return null;
  if (!showScores) {
    return (
      <div className="screen">
        <header className="hud">
          <ChainChip view={view} />
          <div className="clock">
            Round {snapshot.round}/{snapshot.rounds}
          </div>
          <div className="tags">
            <button
              type="button"
              className="btn btn--small"
              onClick={() => setShowScores(true)}
            >
              Scores
            </button>
          </div>
        </header>
        <div className="banner banner--gold">Gold was real. Red was a lie</div>
      </div>
    );
  }

  const order = round
    .map((_, seat) => seat)
    .sort((a, b) => round[b].total - round[a].total);
  const cell = (points: number) => (
    <td className={points === 0 ? 'zero' : ''}>
      {points === 0 ? '0' : `+${points}`}
    </td>
  );
  return (
    <div className="screen results">
      <motion.div
        className="panel board"
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
      >
        <header>
          <h2>Round {snapshot.round}</h2>
          <button
            type="button"
            className="link"
            onClick={() => setShowScores(false)}
          >
            Look at the sky again
          </button>
        </header>
        <table className="scores">
          <thead>
            <tr>
              <th>Runner</th>
              <th>Exit</th>
              <th>Speed</th>
              <th>Memory</th>
              <th>Fooled others</th>
              <th>Round</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {order.map((seat, i) => {
              const score = round[seat];
              const { name, color } = players[seat];
              return (
                <motion.tr
                  key={seat}
                  className={seat === me ? 'me' : ''}
                  initial={{ x: -26, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  transition={{ delay: 0.12 + i * 0.1 }}
                >
                  <td>
                    <span className="who">
                      <Avatar color={color} size={36} />
                      <span>
                        {seat === me ? 'You' : name}
                        {exits[seat] > 0 && (
                          <small className="note">
                            {' '}
                            {(exits[seat] / 60).toFixed(1)} s
                          </small>
                        )}
                      </span>
                    </span>
                  </td>
                  {cell(score.exit)}
                  {cell(score.speed)}
                  <td
                    className={score.memory + score.exact === 0 ? 'zero' : ''}
                  >
                    {score.memory + score.exact === 0
                      ? '0'
                      : `+${score.memory + score.exact}`}
                    {score.exact > 0 && ' ★'}
                  </td>
                  {cell(score.bluff)}
                  <td>{score.total}</td>
                  <td className="sum">
                    {view.scores.reduce((sum, r) => sum + r[seat].total, 0)}
                  </td>
                </motion.tr>
              );
            })}
          </tbody>
        </table>
        <footer>
          <ChainChip view={view} />
          <button
            type="button"
            className="btn btn--primary"
            disabled={ready}
            onClick={() => match.ready()}
          >
            {ready
              ? 'Waiting for the others'
              : `${last ? 'Final results' : 'Next round'} (${Math.ceil(left / 1000)})`}
          </button>
        </footer>
      </motion.div>
    </div>
  );
}
