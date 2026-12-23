export function txUrl(hash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}

export function contractUrl(id: string): string {
  return `https://stellar.expert/explorer/testnet/contract/${id}`;
}
