import { useState } from 'react';

import { Avatar, Spinner } from './icons';
import type { ScreenProps } from './Game';

const SEATS = 6;

export function Lobby({ match, view, onLeave }: ScreenProps) {
  const { snapshot, me, players } = view;
  const [copied, setCopied] = useState(false);
  const isHost = snapshot.host === me;
  const bots = snapshot.seats.filter((seat) => seat.bot).length;
  const humans = snapshot.seats.length - bots;
  const link = `${location.origin}${location.pathname}#/join/${snapshot.code}`;
  const signingUp = snapshot.seats.some(
    (seat) => !seat.bot && seat.chainSeat === null,
  );

  const unreachable = view.steps.some((step) => step.status === 'failed');

  const share = async () => {
    try {
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: 'Trust Fall', url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // The player closed the share sheet; the code is still on screen.
    }
  };

  return (
    <div className="screen lobby">
      <div className="panel">
        <div className="lobby-code">
          <p className="note">Friends join with this code</p>
          <div className="big-code">{snapshot.code}</div>
          <button type="button" className="btn" onClick={() => void share()}>
            {copied ? 'Link copied' : 'Copy invite link'}
          </button>
          {isHost && (
            <div className="stepper">
              <button
                type="button"
                className="btn btn--small"
                aria-label="Remove a bot"
                disabled={bots === 0}
                onClick={() => match.setBots(bots - 1)}
              >
                &minus;
              </button>
              <output>
                {bots} {bots === 1 ? 'bot' : 'bots'}
              </output>
              <button
                type="button"
                className="btn btn--small"
                aria-label="Add a bot"
                disabled={humans + bots >= SEATS}
                onClick={() => match.setBots(bots + 1)}
              >
                +
              </button>
            </div>
          )}
        </div>
        <ul className="seats">
          {Array.from({ length: SEATS }, (_, i) => {
            const player = players[i];
            const seat = snapshot.seats[i];
            return player ? (
              <li className="seat" key={i}>
                <Avatar color={player.color} />
                <span>
                  {player.name}
                  <small>
                    {i === me ? 'You' : seat.bot ? 'Bot' : 'Player'}
                    {i === snapshot.host && ', host'}
                  </small>
                </span>
              </li>
            ) : (
              <li className="seat seat--empty" key={i}>
                Free seat
              </li>
            );
          })}
        </ul>
        <div className="row">
          {isHost ? (
            <button
              type="button"
              className="btn btn--primary btn--big"
              disabled={snapshot.seats.length < 2}
              onClick={() => match.start()}
            >
              Start
            </button>
          ) : (
            <p>Waiting for {players[snapshot.host]?.name} to start</p>
          )}
          <button type="button" className="link" onClick={onLeave}>
            Leave
          </button>
        </div>
        <p className="loading note" role="status">
          {unreachable ? (
            'Stellar is not answering, so this match would be practice only'
          ) : signingUp ? (
            <>
              <Spinner /> Signing everyone in on Stellar
            </>
          ) : (
            'Everyone is signed in on Stellar'
          )}
        </p>
      </div>
    </div>
  );
}
