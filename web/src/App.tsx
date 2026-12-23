import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { isMuted, setMuted, unlockAudio } from './audio';
import { Match } from './match/match';
import { localTransport, savedSeat, serverTransport } from './match/transport';
import { Stage } from './scene/stage';
import { loadSim } from './sim';
import { Game } from './ui/Game';
import { Sound } from './ui/icons';
import { Landing } from './ui/Landing';

const Verify = lazy(() => import('./ui/Verify'));

const ROUNDS = 5;

type Route =
  { page: 'home'; code: string } | { page: 'verify'; matchId: number | null };

function readRoute(): Route {
  const [page, value = ''] = location.hash.replace(/^#\/?/, '').split('/');
  if (page === 'verify') {
    return { page: 'verify', matchId: Number.parseInt(value, 10) || null };
  }
  return { page: 'home', code: page === 'join' ? value.toUpperCase() : '' };
}

export function App() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const update = () => setRoute(readRoute());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  if (route.page === 'verify') {
    return (
      <Suspense fallback={null}>
        <Verify matchId={route.matchId} />
      </Suspense>
    );
  }
  return <Play code={route.code} />;
}

function Play({ code }: { code: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [match, setMatch] = useState<Match | null>(null);
  const [problem, setProblem] = useState('');
  const [muted, setMutedState] = useState(isMuted);

  useEffect(() => {
    let current: Stage | null = null;
    let gone = false;
    void loadSim()
      .then(() => Stage.create(host.current!))
      .then((created) => {
        current = created;
        if (gone) {
          created.dispose();
          return;
        }
        created.attract();
        setStage(created);
        // The Stellar SDK is large and a new key needs funding, so both start early.
        void import('./chain/stellar').then((chain) => chain.warmUp());
      })
      .catch((error: unknown) => {
        console.error(error);
        setProblem('This browser could not start the game (WebGL is needed).');
      });
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('keydown', unlockAudio);
    return () => {
      gone = true;
      current?.dispose();
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  const leave = useCallback(
    (reason = '') => {
      setMatch((old) => {
        old?.dispose();
        return null;
      });
      setProblem(reason);
      if (location.hash) history.replaceState(null, '', location.pathname);
      stage?.attract();
    },
    [stage],
  );

  const open = async (name: string, lobby: string | null) => {
    if (!stage) return;
    unlockAudio();
    setProblem('');
    const referee = await import('./chain/stellar')
      .then((chain) => chain.openReferee())
      .catch(() => null);
    const created = new Match(stage, referee, (events) =>
      lobby === null
        ? localTransport(name, ROUNDS, events)
        : serverTransport(name, lobby, events),
    );
    created.onRefused = leave;
    setMatch(created);
    // Lets the browser tests read the match. Not present in production builds.
    if (import.meta.env.DEV) Object.assign(window, { match: created, stage });
  };

  // A reload in the middle of an online match goes straight back to it.
  const rejoined = useRef(false);
  useEffect(() => {
    const seat = savedSeat();
    if (!stage || !seat || rejoined.current) return;
    rejoined.current = true;
    void open('', seat.code);
  });

  return (
    <div className="game">
      <div className="stage" ref={host} />
      {match ? (
        <Game match={match} onLeave={leave} />
      ) : (
        <Landing
          ready={stage !== null}
          code={code}
          problem={problem}
          onSolo={(name) => void open(name, null)}
          onLobby={(name, lobby) => void open(name, lobby)}
        />
      )}
      <button
        type="button"
        className="btn btn--icon sound"
        aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
        onClick={() => {
          setMuted(!muted);
          setMutedState(!muted);
        }}
      >
        <Sound muted={muted} />
      </button>
    </div>
  );
}
