import {
  Address,
  BASE_FEE,
  type Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  authorizeEntry,
  hash,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk';
import type { AssembledTransaction } from '@stellar/stellar-sdk/contract';
import { p256 } from '@noble/curves/nist.js';

import { fromHex } from '../match/protocol';
import { randomBytes } from '../sim';
import { server } from './client';
import { NETWORK_PASSPHRASE, PASSKEY_WASM_HASH } from './config';
import { openSession } from './session';

const STORAGE_KEY = 'account';

/**
 * A player's account is a small contract (contracts/passkey) that a passkey controls. The
 * passkey itself remembers the account's address, so signing in on a new device needs no
 * database and no server.
 */
export function currentAccount(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function remember(address: string) {
  try {
    localStorage.setItem(STORAGE_KEY, address);
  } catch {
    // Private window: the player signs in again next time.
  }
}

export function signOut() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing was stored.
  }
}

export function passkeysWork(): boolean {
  return typeof PublicKeyCredential !== 'undefined';
}

/** Makes a new passkey and deploys the account it controls. */
export async function signUp(name: string): Promise<string> {
  // Browsers only show the prompt soon after a tap. The key is normally ready by then.
  const deployer = await openSession();
  const salt = randomBytes(32);
  const address = accountAddress(deployer.publicKey(), salt);
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32) as BufferSource,
      rp: { name: 'Trust Fall' },
      user: {
        id: StrKey.decodeContract(address) as BufferSource,
        name,
        displayName: name,
      },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required',
      },
    },
  })) as PublicKeyCredential | null;
  const response = credential?.response as
    AuthenticatorAttestationResponse | undefined;
  const publicKey = response?.getPublicKey();
  if (!publicKey) throw new Error('No passkey was made');
  // The key comes in a DER wrapper that ends with the 65-byte point.
  await deploy(deployer, salt, new Uint8Array(publicKey).slice(-65));
  remember(address);
  return address;
}

/** Signs in with a passkey made earlier, on this device or a synced one. */
export async function signIn(): Promise<string> {
  const { userHandle } = await ask(randomBytes(32));
  if (!userHandle) throw new Error('This passkey has no account');
  const address = StrKey.encodeContract(new Uint8Array(userHandle));
  remember(address);
  return address;
}

/** Adds the account's approval to a transaction. This is the one prompt per match. */
export async function approve<T>(tx: AssembledTransaction<T>, account: string) {
  await tx.signAuthEntries({
    address: account,
    authorizeEntry: (entry, _signer, until, passphrase) =>
      authorizeEntry(
        entry,
        async (_preimage, payload) => ({
          signatureScVal: assertionScVal(await ask(payload)),
        }),
        until,
        passphrase,
      ),
  });
  // Checking the passkey costs instructions that the first simulation did not see.
  await tx.simulate();
}

async function ask(
  challenge: Uint8Array,
): Promise<AuthenticatorAssertionResponse> {
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: challenge as BufferSource,
      userVerification: 'required',
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error('No passkey was used');
  return credential.response as AuthenticatorAssertionResponse;
}

function assertionScVal(response: AuthenticatorAssertionResponse): xdr.ScVal {
  // Devices sign in DER with either form of `s`; the network only takes raw bytes with a low one.
  const signature = p256.Signature.fromBytes(
    new Uint8Array(response.signature),
    'der',
  );
  const lowS = signature.hasHighS()
    ? new p256.Signature(signature.r, p256.Point.Fn.neg(signature.s))
    : signature;
  const field: ['symbol', 'bytes'] = ['symbol', 'bytes'];
  return nativeToScVal(
    {
      authenticator_data: new Uint8Array(response.authenticatorData),
      client_data_json: new Uint8Array(response.clientDataJSON),
      signature: lowS.toBytes('compact'),
    },
    {
      type: {
        authenticator_data: field,
        client_data_json: field,
        signature: field,
      },
    },
  );
}

/** Where the network will put a contract deployed by `deployer` with `salt`. */
function accountAddress(deployer: string, salt: Uint8Array): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(NETWORK_PASSPHRASE),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: new Address(deployer).toScAddress(),
          salt,
        }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

async function deploy(key: Keypair, salt: Uint8Array, owner: Uint8Array) {
  const operation = Operation.createCustomContract({
    address: new Address(key.publicKey()),
    wasmHash: fromHex(PASSKEY_WASM_HASH),
    salt,
    constructorArgs: [nativeToScVal(owner, { type: 'bytes' })],
  });
  const account = await server.getAccount(key.publicKey());
  const draft = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build();
  const tx = await server.prepareTransaction(draft);
  tx.sign(key);
  const { hash: id } = await server.sendTransaction(tx);
  const result = await server.pollTransaction(id, { attempts: 40 });
  if (result.status !== 'SUCCESS') {
    throw new Error(`The account was not deployed: ${result.status}`);
  }
}
