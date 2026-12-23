import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { sound } from '../audio';
import type { Match, MatchView } from '../match/match';
import { BUILD_GRACE_MS } from '../match/protocol';
import { controls } from '../scene/input';
import { cssColor } from '../scene/palette';
import { Input, MAX_DRAWN } from '../sim';
import { Briefing, Keys } from './Briefing';
import { Final } from './Final';
import { ChainChip } from './ChainChip';
import { Arrow, Avatar, Lock, Spinner } from './icons';
import { Lobby } from './Lobby';
import { matchMedia } from './media';
import { Results } from './Results';
import { useCountdown } from './useCountdown';

export interface ScreenProps {
  match: Match;
  view: MatchView;
  onLeave(): void;
}

export function Game({
  match,
  onLeave,
}: {
  match: Match;
  onLeave(reason?: string): void;
}) {
  const view = useSyncExternalStore(match.subscribe, match.current);
  if (!view) {
    return (
      <div className="screen lobby">
        <div className="loading" role="status">
          <Spinner /> Connecting
        </div>
      </div>
    );
  }
  const props = { match, view, onLeave: () => onLeave() };
  return (
    <>
      <Phase {...props} />
      {view.closed && (
        <div className="screen final">
          <div className="panel board" role="alertdialog">
            <h2>{view.closed}</h2>
            <footer>
              <button type="button" className="btn" onClick={() => onLeave()}>
                Back to start
              </button>
            </footer>
          </div>
        </div>
      )}
      {!view.connected && !view.closed && (
        <div className="banner" role="status">
          <Spinner /> Reconnecting
        </div>
      )}
      <TurnPhone />
    </>
  );
}

function Phase(props: ScreenProps) {
  const { snapshot } = props.view;
  switch (snapshot.phase) {
    case 'lobby':
      return snapshot.code === '' ? (
        <Briefing>
          <Spinner /> Opening your match on Stellar
        </Briefing>
      ) : (
        <Lobby {...props} />
      );
    case 'waiting':
      return snapshot.round === 0 ? (
        <Briefing>
          <Spinner /> Drawing the first sky
        </Briefing>
      ) : (
        <div className="screen">
          <Hud {...props} />
          <div className="banner" role="status">
            <Spinner /> Shuffling constellations
          </div>
        </div>
      );
    case 'flash':
      return <Flash {...props} />;
    case 'build':
      return <Build {...props} />;
    case 'shuffle':
    case 'run':
      return <Running {...props} />;
    case 'results':
      return <Results {...props} />;
    case 'final':
      return <Final {...props} />;
  }
}

function Hud({ view, left }: ScreenProps & { left?: number }) {
  const { snapshot, players, scores, live } = view;
  const seconds = Math.ceil((left ?? 0) / 1000);
  return (
    <header className="hud">
      <ChainChip view={view} />
      <div className={`clock ${left && seconds <= 5 ? 'clock--urgent' : ''}`}>
        <span>
          Round {snapshot.round}/{snapshot.rounds}
        </span>
        {left !== undefined && (
          <time>0:{String(seconds).padStart(2, '0')}</time>
        )}
      </div>
      <div className="tags">
        {players.map(({ name, color }, seat) => (
          <div
            key={`${seat}-${name}`}
            className={`tag ${snapshot.seats[seat].connected ? '' : 'tag--gone'}`}
            style={{ '--scarf': cssColor(color) } as React.CSSProperties}
          >
            <span>{seat === view.me ? 'You' : name}</span>
            <b>{scores.reduce((sum, round) => sum + round[seat].total, 0)}</b>
            {live[seat]?.exitTick > 0 && ' ★'}
          </div>
        ))}
      </div>
    </header>
  );
}

function Flash(props: ScreenProps) {
  const left = useCountdown(props.view.endsAt);
  return (
    <div className="screen">
      <Hud {...props} left={left} />
      <motion.div
        className="banner banner--gold"
        initial={{ y: -16, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
      >
        Remember the gold path
      </motion.div>
    </div>
  );
}

function Build(props: ScreenProps) {
  const { match, view } = props;
  const { edges, sealed, snapshot, players } = view;
  const left = useCountdown(view.endsAt && view.endsAt - BUILD_GRACE_MS);
  return (
    <div className="screen">
      <Hud {...props} left={left} />
      <div className="banner">
        {sealed
          ? 'Sealed. Waiting for the others'
          : edges.length === 0
            ? 'Drag from star to star'
            : 'Redraw the path. Plant some fakes'}
      </div>
      <div className="panel tools">
        <div
          className="pips"
          role="img"
          aria-label={`${edges.length} of ${MAX_DRAWN} bridges used`}
        >
          {Array.from({ length: MAX_DRAWN }, (_, i) => (
            <i key={i} className={`pip ${i < edges.length ? 'pip--on' : ''}`} />
          ))}
        </div>
        <p className="tip">
          Real bridge <b>+1</b>, perfect copy <b>+3</b>
          <br />
          Rival falls for a fake <b>+2</b>
        </p>
        <button
          type="button"
          className="btn btn--small"
          disabled={sealed || edges.length === 0}
          onClick={() => match.undo()}
        >
          Undo
        </button>
        <button
          type="button"
          className="btn btn--primary"
          disabled={sealed || edges.length === 0}
          onClick={() => match.seal()}
        >
          {sealed ? 'Sealed' : 'Seal path'}
        </button>
        <div className="locks">
          {players.map(({ name, color }, seat) =>
            seat === view.me ? null : (
              <div
                className="lock"
                key={`${seat}-${name}`}
                title={`${name}${snapshot.seats[seat].sealed ? ' has sealed' : ' is drawing'}`}
              >
                <Avatar color={color} size={36} />
                {snapshot.seats[seat].sealed && <Lock />}
              </div>
            ),
          )}
        </div>
      </div>
    </div>
  );
}

function Running(props: ScreenProps) {
  const { view } = props;
  const toStart = useCountdown(view.runStartsAt);
  const left = useCountdown(view.endsAt && view.endsAt - BUILD_GRACE_MS);
  const touch = matchMedia('(pointer: coarse)');
  const [firstNews, setFirstNews] = useState(0);
  const running = view.runStartsAt !== null && toStart === 0;
  const count = Math.ceil(toStart / 1000);
  const latest = view.news.slice(Math.max(firstNews, view.news.length - 2));

  useEffect(() => {
    if (view.runStartsAt === null) return;
    if (running) sound.go();
    else if (count <= 3) sound.count();
  }, [count, running, view.runStartsAt]);

  useEffect(() => {
    if (view.news.length === 0) return;
    const timer = window.setTimeout(() => setFirstNews(view.news.length), 2200);
    return () => window.clearTimeout(timer);
  }, [view.news.length]);

  return (
    <div className="screen">
      <Hud {...props} left={running ? Math.min(left, 20_000) : 20_000} />
      <AnimatePresence>
        {view.runStartsAt !== null && !running && count <= 3 && (
          <motion.div
            key={count}
            className="countdown"
            initial={{ scale: 1.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.6, opacity: 0 }}
            transition={{ duration: 0.22 }}
            aria-hidden="true"
          >
            {count}
          </motion.div>
        )}
      </AnimatePresence>
      {!running && count > 3 && (
        <div className="banner">Everyone&rsquo;s bridges, one sky</div>
      )}
      {!running && count <= 3 && view.snapshot.round === 1 && !touch && (
        <div className="panel tools">
          <Keys />
        </div>
      )}
      <div className="news" aria-live="polite">
        <AnimatePresence>
          {latest.map((item) => (
            <motion.div
              key={item.id}
              className={item.kind === 'fooledRival' ? 'good' : 'bad'}
              initial={{ y: -18, scale: 0.8, opacity: 0 }}
              animate={{ y: 0, scale: 1, opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              {item.kind === 'fooledRival' &&
                `${item.who} fell for your fake +2`}
              {item.kind === 'fooledMe' && `${item.who} fooled you`}
              {item.kind === 'myOwn' && 'That was your own fake'}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <Pads />
    </div>
  );
}

function Pads() {
  const button = (
    label: string,
    code: number,
    face: React.ReactNode,
    className = '',
  ) => (
    <button
      type="button"
      className={className}
      aria-label={label}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        controls.press(label, code);
      }}
      onPointerUp={() => controls.release(label)}
      onPointerCancel={() => controls.release(label)}
      onContextMenu={(event) => event.preventDefault()}
    >
      {face}
    </button>
  );
  return (
    <>
      <div className="pad pad--left">
        {button('Run left', Input.left, <Arrow turn={180} />)}
        {button('Run right', Input.right, <Arrow />)}
      </div>
      <div className="pad pad--right">
        <div className="stack">
          {button('Higher bridge', Input.up, <Arrow turn={-90} />)}
          {button('Lower bridge', Input.down, <Arrow turn={90} />)}
        </div>
        {button('Jump', Input.jump, 'Jump', 'jump')}
      </div>
    </>
  );
}

function TurnPhone() {
  return (
    <div className="rotate">
      <svg viewBox="0 0 80 80" aria-hidden="true">
        <rect
          x="8"
          y="24"
          width="64"
          height="34"
          rx="7"
          fill="#10244d"
          stroke="#8fe3ff"
          strokeWidth="4"
        />
        <path
          d="M26 14Q40 5 54 14M54 14L46.5 13.5M54 14L52 7"
          fill="none"
          stroke="#8fe3ff"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
      <h2>Turn your phone sideways</h2>
      <p className="note">The sky is wide. It needs the room.</p>
    </div>
  );
}
