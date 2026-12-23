import { useEffect, useState } from 'react';

import type { Record } from '../chain/contract';
import { Spinner } from './icons';

type Passkey = typeof import('../chain/passkey');

/** Optional sign-in. Without it, wins count for a key that lives only in this browser. */
export function Account({ name }: { name: string }) {
  const [passkey, setPasskey] = useState<Passkey | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [found, setFound] = useState<{
    account: string | null;
    record: Record;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let current = true;
    void import('../chain/passkey').then((module) => {
      if (!current) return;
      setPasskey(module);
      setAccount(module.currentAccount());
    });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    if (!passkey) return;
    let current = true;
    void import('../chain/stellar')
      .then((chain) => chain.recordOf(account))
      .then((record) => current && setFound({ account, record }))
      // The record is a nicety: the game works without it.
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [passkey, account]);

  if (!passkey?.passkeysWork()) return null;

  const attempt = async (act: () => Promise<string>) => {
    setBusy(true);
    setProblem('');
    try {
      setAccount(await act());
    } catch (error) {
      console.warn(error);
      setProblem('That did not work. You can still play without it.');
    } finally {
      setBusy(false);
    }
  };

  const record = found?.account === account ? found.record : null;
  const tally = record && record.matches > 0 && (
    <span>
      {record.wins} {record.wins === 1 ? 'win' : 'wins'} in {record.matches}{' '}
      {record.matches === 1 ? 'match' : 'matches'}
    </span>
  );
  if (busy) {
    return (
      <div className="account" role="status">
        <Spinner /> Setting up your account
      </div>
    );
  }
  return (
    <div className="account">
      {account ? (
        <>
          <span title={account}>Signed in</span>
          {tally}
          <button
            type="button"
            className="link"
            onClick={() => {
              passkey.signOut();
              setAccount(null);
            }}
          >
            Sign out
          </button>
        </>
      ) : (
        <>
          {tally || <span>Keep your wins on any device:</span>}
          <button
            type="button"
            className="link"
            onClick={() => void attempt(() => passkey.signUp(name || 'Player'))}
          >
            Make a passkey
          </button>
          <button
            type="button"
            className="link"
            onClick={() => void attempt(passkey.signIn)}
          >
            Use mine
          </button>
        </>
      )}
      {problem && <span className="error">{problem}</span>}
    </div>
  );
}
