import { motion } from 'motion/react';
import { useState } from 'react';

import { Account } from './Account';

interface Props {
  ready: boolean;
  /** Lobby code from an invite link. */
  code: string;
  problem: string;
  onSolo(name: string): void;
  onLobby(name: string, code: string): void;
}

function savedName(): string {
  try {
    return localStorage.getItem('name') ?? '';
  } catch {
    return '';
  }
}

export function Landing({ ready, code, problem, onSolo, onLobby }: Props) {
  const [name, setName] = useState(savedName);
  const [lobby, setLobby] = useState(code);
  const [joining, setJoining] = useState(code !== '');

  const remember = () => {
    try {
      localStorage.setItem('name', name);
    } catch {
      // Private window: the name is simply asked for again next time.
    }
    return name.trim() || 'You';
  };

  return (
    <div className="screen landing">
      <h1 className="logo" aria-label="Trust Fall">
        <span>Trust</span>
        <span className="fall" aria-hidden="true">
          {[...'Fall'].map((letter, i) => (
            <motion.span
              key={letter + String(i)}
              initial={{ y: -40, rotate: 0 }}
              animate={{ y: [-40, 0, 0], rotate: [0, 0, [3, -5, 7, 15][i]] }}
              transition={{ delay: 0.5 + i * 0.13, duration: 0.7 }}
            >
              {letter}
            </motion.span>
          ))}
        </span>
      </h1>
      <p className="tagline">
        Memorise the constellation. Draw it from memory, with a few lies. Then
        run across everyone&rsquo;s bridges and find out who you trusted.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          if (joining) onLobby(remember(), lobby.trim().toUpperCase());
          else onSolo(remember());
        }}
      >
        <input
          className="input"
          aria-label="Your name"
          placeholder="Your name"
          maxLength={12}
          autoComplete="nickname"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        {joining ? (
          <>
            <div className="row">
              <input
                className="input code-input grow"
                aria-label="Lobby code"
                placeholder="Code"
                maxLength={4}
                autoComplete="off"
                value={lobby}
                onChange={(event) => setLobby(event.target.value)}
              />
              <button
                type="submit"
                className="btn btn--primary"
                disabled={!ready || lobby.trim().length !== 4}
              >
                Join
              </button>
            </div>
            <button
              type="button"
              className="link"
              onClick={() => setJoining(false)}
            >
              Play something else
            </button>
          </>
        ) : (
          <>
            <button
              type="submit"
              className="btn btn--primary btn--big"
              disabled={!ready}
            >
              Play vs bots
            </button>
            <div className="row">
              <button
                type="button"
                className="btn grow"
                disabled={!ready}
                onClick={() => onLobby(remember(), '')}
              >
                Open a lobby
              </button>
              <button
                type="button"
                className="btn grow"
                onClick={() => setJoining(true)}
              >
                Join friends
              </button>
            </div>
          </>
        )}
      </form>
      {ready && <Account name={name.trim()} />}
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : (
        <p className="note">
          No wallet, no sign-up. Every run is replayed on{' '}
          <a href="#/verify">Stellar</a>.
        </p>
      )}
    </div>
  );
}
