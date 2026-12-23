import { Keypair } from '@stellar/stellar-sdk';

import { FRIENDBOT_URL } from './config';

const STORAGE_KEY = 'session-key';

/**
 * The key that signs moves. It lives only in this browser, holds nothing but testnet fees, and
 * the contract lets it act only in matches that named it.
 */
function loadKey(): { key: Keypair; funded: boolean } {
  try {
    const [secret, funded] = (localStorage.getItem(STORAGE_KEY) ?? '').split(
      ' ',
    );
    if (secret) {
      return { key: Keypair.fromSecret(secret), funded: funded === 'funded' };
    }
  } catch {
    // Unreadable or blocked storage: play with a key for this page only.
  }
  return { key: Keypair.random(), funded: false };
}

function saveKey(key: Keypair, funded: boolean) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      `${key.secret()}${funded ? ' funded' : ''}`,
    );
  } catch {
    // See loadKey.
  }
}

let session: Promise<Keypair> | null = null;

/** The funded session key. Friendbot pays the first time, so nobody needs a wallet. */
export function openSession(): Promise<Keypair> {
  session ??= fund().catch((error: unknown) => {
    session = null;
    throw error;
  });
  return session;
}

async function fund(): Promise<Keypair> {
  const { key, funded } = loadKey();
  if (funded) return key;
  saveKey(key, false);
  const url = `${FRIENDBOT_URL}?addr=${key.publicKey()}`;
  const response = await fetch(url);
  // 400 means the account already exists.
  if (!response.ok && response.status !== 400) {
    throw new Error(`Friendbot answered ${response.status}`);
  }
  saveKey(key, true);
  return key;
}

/** Testnet is reset every few months, which wipes the account behind a stored key. */
export function forgetFunding(key: Keypair) {
  saveKey(key, false);
  session = null;
}
