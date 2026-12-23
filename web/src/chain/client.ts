import { type Keypair, rpc } from '@stellar/stellar-sdk';
import { basicNodeSigner } from '@stellar/stellar-sdk/contract';

import { CONTRACT_ID, NETWORK_PASSPHRASE, RPC_URL } from './config';
import { Client } from './contract';

/**
 * Asks for more instructions than the simulation used. The real sky comes from a different
 * random seed than the simulated one, and some seeds take more tries to build a good map.
 */
class RoomyServer extends rpc.Server {
  simulateTransaction(
    ...[tx, , ...rest]: Parameters<rpc.Server['simulateTransaction']>
  ) {
    return super.simulateTransaction(
      tx,
      { cpuInstructions: 30_000_000 },
      ...rest,
    );
  }
}

export const server = new RoomyServer(RPC_URL);

/** Without a key the client can only read. */
export function trustFall(key?: Keypair): Client {
  return new Client({
    contractId: CONTRACT_ID,
    networkPassphrase: NETWORK_PASSPHRASE,
    rpcUrl: RPC_URL,
    server,
    ...(key && {
      publicKey: key.publicKey(),
      ...basicNodeSigner(key, NETWORK_PASSPHRASE),
    }),
  });
}
