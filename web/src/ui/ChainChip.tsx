import type { MatchView } from '../match/match';
import { txUrl } from '../chain/links';
import { Check, Offline, Spinner } from './icons';

/** Tells the player, in plain words, what Stellar knows about this round so far. */
export function ChainChip({ view }: { view: MatchView }) {
  const { matchId, offline, round, phase } = view.snapshot;
  if (matchId === null || offline) {
    return (
      <div className="chip chip--off">
        <Offline /> Practice, not on Stellar
      </div>
    );
  }
  const step = (kind: string) =>
    view.steps.findLast((s) => s.kind === kind && s.round === round);
  const seal = step('seal');
  const runs = step('runs');
  const chip = (busy: boolean, text: string, hash?: string) => (
    <a
      className={`chip ${busy ? 'chip--busy' : ''}`}
      href={hash ? txUrl(hash) : `#/verify/${matchId}`}
      target="_blank"
      rel="noreferrer"
    >
      {busy ? <Spinner /> : <Check />} {text}
    </a>
  );
  if (runs?.status === 'done')
    return chip(false, 'Runs verified on Stellar', runs.hash);
  if (runs?.status === 'pending' && phase === 'results') {
    return chip(true, 'Stellar is replaying the runs');
  }
  if (seal?.status === 'done')
    return chip(false, 'Sealed on Stellar', seal.hash);
  if (seal?.status === 'pending') return chip(true, 'Sealing on Stellar');
  return chip(false, 'Sky drawn by Stellar', step('sky')?.hash);
}
