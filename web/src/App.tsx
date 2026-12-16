import { useCallback, useEffect, useRef, useState } from 'react';

import './App.css';
import { RunScene, type HudState, type RoundEndSummary } from './game/RunScene';

function formatCountdown(
  tick: number,
  maxTicks: number,
  tickRate: number,
): string {
  const remainingTicks = Math.max(0, maxTicks - tick);
  const remainingSec = Math.ceil(remainingTicks / tickRate);
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<RunScene | null>(null);

  const [hud, setHud] = useState<HudState>({
    tick: 0,
    maxTicks: 1500,
    tickRate: 60,
    fakesTriggered: 0,
    respawnCount: 0,
    stateHash: '0000000000000000',
  });
  const [summary, setSummary] = useState<RoundEndSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) {
      return;
    }

    const scene = new RunScene(host, {
      onHudUpdate: (nextHud) => {
        setHud(nextHud);
      },
      onRoundEnd: (roundSummary) => {
        setSummary(roundSummary);
      },
    });
    sceneRef.current = scene;

    scene.start().catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
    });

    const handleRestartShortcut = (event: KeyboardEvent) => {
      if (event.code === 'KeyR' && !event.repeat) {
        setSummary(null);
      }
    };
    window.addEventListener('keydown', handleRestartShortcut);

    return () => {
      window.removeEventListener('keydown', handleRestartShortcut);
      scene.destroy();
      sceneRef.current = null;
    };
  }, []);

  const handleRestart = useCallback(() => {
    setSummary(null);
    sceneRef.current?.restart();
  }, []);

  const timerText = formatCountdown(hud.tick, hud.maxTicks, hud.tickRate);
  const isLowTime =
    hud.maxTicks - hud.tick <= 5 * hud.tickRate && !summary?.exited;

  return (
    <main className="game-shell">
      <div ref={canvasHostRef} className="canvas-host" />

      {/* Top HUD matching docs/images/run-phase-target.jpg */}
      <header className="hud-bar">
        <div className="hud-left">
          <div className="status-chip">
            <span className="status-check" aria-hidden="true">
              ✓
            </span>
            <span>Deterministic WASM Sim</span>
          </div>
        </div>

        <div className="hud-center">
          <div
            className={`round-panel ${isLowTime ? 'round-panel--urgent' : ''}`}
          >
            <span className="round-label">ROUND 1/1</span>
            <span className="timer-divider" aria-hidden="true">
              ⏱
            </span>
            <span className="timer-value">{timerText}</span>
          </div>
        </div>

        <div className="hud-right">
          <div className="player-tag player-tag--cyan">
            <span>[P1] CYN</span>
            <span className="tag-stat">FAKES: {hud.fakesTriggered}</span>
            <span className="tag-stat">FALLS: {hud.respawnCount}</span>
          </div>
          <button type="button" className="restart-btn" onClick={handleRestart}>
            Restart (R)
          </button>
        </div>
      </header>

      {/* Bottom subtle controls & live telemetry bar */}
      <footer className="controls-bar">
        <span>
          <kbd>←</kbd> <kbd>→</kbd> or <kbd>A</kbd> <kbd>D</kbd> Run
        </span>
        <span className="controls-dot">·</span>
        <span>
          <kbd>Space</kbd> / <kbd>↑</kbd> / <kbd>W</kbd> Jump
        </span>
        <span className="controls-dot">·</span>
        <span>
          <kbd>R</kbd> Restart
        </span>
        <span className="controls-dot">·</span>
        <span className="telemetry">
          Tick {hud.tick} · <code>0x{hud.stateHash}</code>
        </span>
      </footer>

      {error && (
        <div className="overlay-backdrop">
          <section className="result-card">
            <h2 className="result-title result-title--error">WASM Sim Error</h2>
            <p className="result-subtitle">{error}</p>
          </section>
        </div>
      )}

      {summary && (
        <div className="overlay-backdrop">
          <section
            className="result-card"
            role="dialog"
            aria-label="Round Result"
          >
            <h2
              className={`result-title ${summary.exited ? 'result-title--gold' : ''}`}
            >
              {summary.exited ? 'Exit Reached!' : 'Time Up!'}
            </h2>
            <p className="result-subtitle">
              {summary.exited
                ? `Completed in ${(summary.exitTick / summary.tickRate).toFixed(2)}s (${summary.exitTick} ticks)`
                : 'The 25-second round timer expired before reaching the exit portal.'}
            </p>

            <dl className="result-grid">
              <div className="result-row">
                <dt>Input Log Length</dt>
                <dd className="mono-val">
                  {summary.inputLogLength} ticks (bytes)
                </dd>
              </div>
              <div className="result-row">
                <dt>Final State Hash</dt>
                <dd className="mono-val mono-val--gold">
                  0x{summary.stateHash}
                </dd>
              </div>
              <div className="result-row">
                <dt>Replay Check</dt>
                <dd
                  className={
                    summary.replayMatches ? 'verify-ok' : 'verify-fail'
                  }
                >
                  {summary.replayMatches
                    ? '✓ Bit-identical WASM replay'
                    : `✗ Mismatch (0x${summary.replayHash})`}
                </dd>
              </div>
              <div className="result-row">
                <dt>Fake Bridges Broken</dt>
                <dd>{summary.fakesTriggered}</dd>
              </div>
              <div className="result-row">
                <dt>Respawns</dt>
                <dd>{summary.respawnCount}</dd>
              </div>
            </dl>

            <p className="console-hint">
              Input log length and final hash have also been printed to the
              browser console.
            </p>

            <button
              type="button"
              className="play-again-btn"
              onClick={handleRestart}
            >
              Play Again (R)
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
