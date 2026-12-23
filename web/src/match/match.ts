import { sound } from '../audio';
import type { Referee, RefereeStep } from '../chain/referee';
import type { Builder } from '../scene/builder';
import { SCARVES } from '../scene/palette';
import type { Player, Stage } from '../scene/stage';
import {
  type BotPlan,
  type Edge,
  type RunnerState,
  type Score,
  Sky,
  type SkyMap,
  botPlan,
  decodeDrawing,
  encodeDrawing,
  mapFromSeed,
  randomBytes,
  randomSeed,
  scoresOf,
  truthOf,
  unpackLog,
} from '../sim';
import { seal_hash } from '../sim-wasm/sim_wasm.js';
import {
  BUILD_GRACE_MS,
  type ClientMsg,
  RUN_AFTER_START_MS,
  type Snapshot,
  fromHex,
  toHex,
} from './protocol';
import { Run, type Source } from './run';
import type { Transport, TransportEvents } from './transport';

/** Each bot has a character: how much it remembers, and how much it likes to mislead. */
const BOTS: Record<string, [memory: number, mischief: number]> = {
  Pebble: [85, 45],
  Moss: [72, 70],
  Flint: [62, 95],
  Gravel: [52, 60],
  Cobble: [42, 100],
};

/** How long a solo match waits for its on-chain record before starting without one. */
const SOLO_TIMEOUT_MS = 25_000;
/** How long a sky may take to come from Stellar before the match carries on without it. */
const SKY_TIMEOUT_MS = 75_000;

const SOLO_BOTS = 3;

interface Sealed {
  drawing: Uint8Array;
  salt: Uint8Array;
  hash: Uint8Array;
}

export interface News {
  id: number;
  kind: 'fooledMe' | 'fooledRival' | 'myOwn';
  /** The rival involved: who drew the fake, or who fell for ours. */
  who: string;
}

export interface Standing {
  seat: number;
  points: number;
  exits: number;
  time: number;
}

/** What the screens render. A new object every time anything changes. */
export interface MatchView {
  snapshot: Snapshot;
  me: number;
  players: Player[];
  /** Local clock time (`performance.now()`) at which the phase ends. */
  endsAt: number | null;
  runStartsAt: number | null;
  edges: Edge[];
  sealed: boolean;
  scores: Score[][];
  /** Exit ticks per round and seat, 0 for no exit. */
  exits: number[][];
  /** How each runner is doing right now. */
  live: RunnerState[];
  steps: RefereeStep[];
  /** Who fooled whom, newest last. */
  news: News[];
  connected: boolean;
  closed: string | null;
}

/**
 * Plays one match from this browser's side: turns room snapshots into scenes, sends back this
 * player's moves (and the bots', for the host), and hands both to the on-chain referee.
 */
export class Match {
  private view: MatchView | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly transport: Transport;
  private map: SkyMap | null = null;
  private sky: Sky | null = null;
  private run: Run | null = null;
  private builder: Builder | null = null;
  private plans = new Map<number, BotPlan>();
  private sealed = new Map<number, Sealed>();
  private logs = new Map<number, Uint8Array>();
  private entered = '';
  private timers: number[] = [];
  private asked = new Set<string>();
  private lastMatchId = 0;
  private unsubscribeReferee: () => void = () => {};

  constructor(
    private readonly stage: Stage,
    private readonly referee: Referee | null,
    open: (events: TransportEvents) => Transport,
  ) {
    this.transport = open({
      state: (snapshot, me) => this.receive(snapshot, me),
      inputs: (seat, tick, data) =>
        this.run?.receive(seat, tick, fromHex(data)),
      online: (connected) => this.patch({ connected }),
      closed: (closed) => {
        if (this.view) this.patch({ closed });
        else this.onRefused?.(closed);
      },
    });
    if (referee) {
      this.unsubscribeReferee = referee.subscribe(() =>
        this.patch({ steps: referee.steps }),
      );
    }
  }

  /** Called when the lobby could not be entered at all. */
  onRefused: ((reason: string) => void) | null = null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  current = () => this.view;

  dispose() {
    this.transport.close();
    this.unsubscribeReferee();
    this.referee?.stop();
    this.clearTimers();
    this.listeners.clear();
  }

  // --- What the screens can do ---

  setBots(count: number) {
    this.send({ type: 'bots', count });
  }

  start() {
    this.send({ type: 'start' });
  }

  ready() {
    this.send({ type: 'ready' });
  }

  undo() {
    this.builder?.undo();
  }

  clearDrawing() {
    this.builder?.set([]);
  }

  /** Seals this player's drawing. It cannot change afterwards. */
  seal() {
    if (!this.view || this.view.sealed || this.view.edges.length === 0) return;
    this.builder?.lock();
    this.sealSeat(this.view.me, encodeDrawing(this.map!, this.view.edges));
    sound.seal();
    this.patch({ sealed: true });
    // Nobody likes waiting for bots.
    this.unsealedBots().forEach((seat, i) => {
      this.later(350 + i * 260, () => this.sealBot(seat));
    });
  }

  // --- Snapshots ---

  private receive(snapshot: Snapshot, me: number) {
    const now = performance.now();
    const rounds = snapshot.history.length;
    const old = this.view;
    const sameHistory = old?.scores.length === rounds;
    const results = sameHistory ? null : this.score(snapshot);
    this.view = {
      snapshot,
      me,
      players: snapshot.seats.map(({ name }, seat) => ({
        name,
        color: SCARVES[seat],
      })),
      endsAt: snapshot.endsIn === null ? null : now + snapshot.endsIn,
      runStartsAt: old?.runStartsAt ?? null,
      edges: old?.edges ?? [],
      sealed: old?.sealed ?? false,
      scores: results?.scores ?? old!.scores,
      exits: results?.exits ?? old!.exits,
      live: old?.live ?? [],
      steps: this.referee?.steps ?? [],
      news: old?.news ?? [],
      connected: true,
      closed: null,
    };

    const key = `${snapshot.phase}:${snapshot.round}`;
    if (key !== this.entered) {
      this.entered = key;
      this.enter(this.view);
    }
    this.consultReferee(this.view);
    this.notify();
  }

  private enter(view: MatchView) {
    const { snapshot } = view;
    this.clearTimers();
    // Joining or reloading in the middle of a round.
    if (snapshot.seed && snapshot.phase !== 'flash' && !this.map) {
      this.map = mapFromSeed(fromHex(snapshot.seed));
      this.stage.setMap(this.map, false);
    }
    switch (snapshot.phase) {
      case 'lobby':
      case 'waiting':
        break;
      case 'flash':
        this.enterFlash(view);
        break;
      case 'build':
        this.enterBuild(view);
        break;
      case 'shuffle':
        this.enterShuffle(view);
        break;
      case 'run':
        this.enterRun(view);
        break;
      case 'results':
        this.enterResults(view);
        break;
      case 'final':
        sound.win();
        break;
    }
  }

  private enterFlash(view: MatchView) {
    this.map = mapFromSeed(fromHex(view.snapshot.seed!));
    this.sky = null;
    this.run = null;
    this.sealed.clear();
    this.logs.clear();
    this.plans.clear();
    view.edges = [];
    view.sealed = false;
    view.runStartsAt = null;
    view.live = [];
    view.news = [];
    this.stage.setMap(this.map);
    this.stage.flash();
  }

  private enterBuild(view: MatchView) {
    const map = this.map!;
    this.builder = this.stage.startBuilding((edges) => this.patch({ edges }));
    const left = (view.snapshot.endsIn ?? 0) - BUILD_GRACE_MS;
    this.later(left - 150, () => this.seal());
    for (const seat of this.unsealedBots()) {
      const [memory, mischief] = BOTS[view.players[seat].name] ?? [60, 60];
      this.plans.set(seat, botPlan(map, memory, mischief));
      const pace = 0.25 + Math.random() * 0.55;
      this.later(left * pace, () => this.sealBot(seat));
    }
  }

  private enterShuffle(view: MatchView) {
    const seals = this.mySeals(view);
    this.referee?.commit(view.snapshot.round, seals);
    for (const [seat, { drawing, salt }] of this.sealed) {
      this.send({
        type: 'reveal',
        seat,
        drawing: toHex(drawing),
        salt: toHex(salt),
      });
    }
    this.referee?.reveal(view.snapshot.round, seals);
  }

  private enterRun(view: MatchView) {
    const { snapshot, me, players } = view;
    const drawings = snapshot.seats.map((seat) =>
      seat.drawing ? fromHex(seat.drawing) : new Uint8Array(),
    );
    const sky = new Sky(this.map!.bytes, drawings);
    this.sky = sky;
    const startsIn = (snapshot.endsIn ?? 0) - RUN_AFTER_START_MS;
    view.runStartsAt = performance.now() + startsIn;
    if (startsIn > 1600) this.stage.overlay(sky, drawings.map(decodeDrawing));

    const sources = snapshot.seats.map((seat, index): Source => {
      if (index === me) return { kind: 'me' };
      const plan = this.plans.get(index);
      if (seat.bot && plan) return Run.script(plan, sky, randomSeed());
      return { kind: 'remote' };
    });
    this.run = this.stage.startRun(sky, players, me, sources, startsIn, {
      send: (seat, inputs) =>
        this.send({ type: 'inputs', seat, data: toHex(inputs) }),
      finish: (seat, log) => {
        this.logs.set(seat, log);
        this.send({ type: 'finish', seat, log: toHex(log) });
        // With only bots left running, there is no reason to make the player wait.
        const alone = snapshot.seats.every((s, i) => s.bot || i === me);
        if (seat === me && alone && this.run) this.run.speed = 3;
        if (this.logs.size === this.controlled().length) this.submitRuns();
      },
      event: (event) => {
        if (event.type === 'shatter') this.report(event.seat, event.bridge);
      },
    });
    this.run.restore(
      snapshot.seats.map((seat) => fromHex(seat.inputs ?? '')),
      -startsIn,
    );
    this.pollLive();
  }

  /** Names names when a fake breaks: that is the whole fun of the game. */
  private report(seat: number, bridge: number) {
    const { me, players, news } = this.view!;
    const { owners } = truthOf(this.sky!)[bridge];
    const mine = (owners & (1 << me)) !== 0;
    let item: Omit<News, 'id'> | null = null;
    if (seat === me) {
      const others = players.filter((_, i) => i !== me && owners & (1 << i));
      item =
        others.length > 0
          ? { kind: 'fooledMe', who: others.map((p) => p.name).join(' + ') }
          : { kind: 'myOwn', who: '' };
    } else if (mine) {
      item = { kind: 'fooledRival', who: players[seat].name };
      sound.point();
    }
    if (item) this.patch({ news: [...news, { id: news.length, ...item }] });
  }

  private pollLive() {
    const live = this.run?.lanes.map((lane) => lane.state) ?? [];
    this.patch({ live });
    if (this.view?.snapshot.phase === 'run') {
      this.later(200, () => this.pollLive());
    }
  }

  private enterResults(view: MatchView) {
    const { snapshot, players } = view;
    const played = snapshot.history.at(-1);
    if (!played || !this.map) return;
    this.sky ??= skyOf(this.map, played.drawings);
    this.run = null;
    // Submitting twice is refused by the contract, so a late run is safe to send here.
    this.submitRuns();
    this.stage.showTruth(this.sky, players);
  }

  // --- Sealing ---

  private controlled(): number[] {
    const { snapshot, me } = this.view!;
    return snapshot.seats
      .map((seat, i) =>
        i === me || (seat.bot && snapshot.host === me) ? i : -1,
      )
      .filter((i) => i >= 0);
  }

  private unsealedBots(): number[] {
    const { snapshot, me } = this.view!;
    return this.controlled().filter(
      (seat) =>
        seat !== me && !snapshot.seats[seat].sealed && !this.sealed.has(seat),
    );
  }

  private sealBot(seat: number) {
    const plan = this.plans.get(seat);
    if (plan && !this.sealed.has(seat)) this.sealSeat(seat, plan.drawing());
  }

  private sealSeat(seat: number, drawing: Uint8Array) {
    const { snapshot } = this.view!;
    const salt = randomBytes(32);
    const { matchId, round } = snapshot;
    const chainSeat = snapshot.seats[seat].chainSeat;
    const hash =
      matchId !== null && chainSeat !== null
        ? seal_hash(matchId, round, chainSeat, drawing, salt)
        : seal_hash(0, round, seat, drawing, salt);
    this.sealed.set(seat, { drawing, salt, hash });
    this.send({ type: 'seal', seat, hash: toHex(hash) });
    if (this.controlled().every((s) => this.sealed.has(s))) {
      this.referee?.commit(round, this.mySeals(this.view!));
    }
  }

  private mySeals(view: MatchView) {
    return [...this.sealed].flatMap(([seat, sealed]) => {
      const chainSeat = view.snapshot.seats[seat].chainSeat;
      return chainSeat === null ? [] : [{ chainSeat, ...sealed }];
    });
  }

  private submitRuns() {
    const { snapshot } = this.view!;
    const logs = [...this.logs].flatMap(([seat, log]) => {
      const chainSeat = snapshot.seats[seat].chainSeat;
      // A seat that never sealed scores nothing, but its run still tests everyone's fakes.
      return chainSeat === null ? [] : [{ chainSeat, log }];
    });
    if (logs.length > 0) this.referee?.submitRuns(snapshot.round, logs);
  }

  // --- Stellar ---

  /** Keeps the on-chain match moving. Each step is asked for once. */
  private consultReferee({ snapshot, me }: MatchView) {
    const { phase, round, rounds, seats, matchId, host } = snapshot;
    const referee = this.referee;
    const once = (step: string, act: () => Promise<void> | void) => {
      const key = `${matchId}:${step}`;
      if (this.asked.has(key)) return;
      this.asked.add(key);
      void act();
    };
    const isHost = host === me;
    if (matchId !== null) this.lastMatchId = matchId;
    const chainSeat = seats[me].chainSeat;
    if (
      referee &&
      phase !== 'lobby' &&
      matchId !== null &&
      chainSeat !== null
    ) {
      once('resume', () => referee.resume(matchId, chainSeat));
    }
    if (phase === 'lobby') {
      if (snapshot.code === '') {
        once('solo', () => this.openSolo());
        return;
      }
      if (!referee) return;
      if (isHost && matchId === null) {
        // Leaving frees a seat here but not in the contract, so the lobby then needs a new match.
        once(`create-after-${this.lastMatchId}`, async () => {
          const id = await referee.create(rounds);
          if (id !== null) this.send({ type: 'chain', matchId: id });
        });
      } else if (matchId !== null && seats[me].chainSeat === null) {
        once('join', async () => {
          const seat = await referee.join(matchId);
          if (seat !== null) this.send({ type: 'chainSeat', matchId, seat });
        });
      }
      return;
    }

    const online = snapshot.code !== '';
    if (online && phase === 'waiting' && round === 0 && matchId !== null) {
      const bots = seats.filter((seat) => seat.bot).length;
      once('entry', () => referee?.enter(isHost ? bots : null));
    }
    // The next sky is drawn while everyone reads the results, so it is ready when they are.
    const wantsSky =
      phase === 'waiting' || (phase === 'results' && round < rounds);
    if (isHost && wantsSky) {
      once(`sky-${round + 1}`, () => this.fetchSky(round + 1));
    }
    if (phase === 'final' && matchId !== null && !snapshot.offline) {
      once('settle', () =>
        isHost ? referee?.settle() : referee?.awaitSettled(),
      );
    }
  }

  /** Solo matches have no lobby: seat the bots, get a match on Stellar, go. */
  private async openSolo() {
    this.setBots(SOLO_BOTS);
    if (this.referee) {
      const { rounds } = this.view!.snapshot;
      const matchId = await Promise.race([
        this.referee.solo(rounds, SOLO_BOTS),
        wait(SOLO_TIMEOUT_MS),
      ]);
      if (matchId === null) this.referee.giveUp();
      else this.send({ type: 'chain', matchId });
    }
    this.start();
  }

  private async fetchSky(round: number) {
    let seed: Uint8Array | null = null;
    const { matchId, offline } = this.view!.snapshot;
    if (this.referee && matchId !== null && !offline) {
      seed = await Promise.race([
        this.referee.drawSky(round),
        wait(SKY_TIMEOUT_MS),
      ]);
      if (!seed) {
        this.referee.giveUp();
        this.send({ type: 'offline' });
      }
    }
    this.send({ type: 'sky', round, seed: toHex(seed ?? randomBytes(32)) });
  }

  // --- Scores ---

  private score(snapshot: Snapshot) {
    const scores: Score[][] = [];
    const exits: number[][] = [];
    for (const played of snapshot.history) {
      const map = mapFromSeed(fromHex(played.seed));
      const sky = skyOf(map, played.drawings);
      const logs = played.logs.map(fromHex);
      scores.push(scoresOf(sky, logs));
      exits.push(logs.map((log) => Run.replay(sky, unpackLog(log)).exitTick));
    }
    return { scores, exits };
  }

  // --- Plumbing ---

  private send(message: ClientMsg) {
    this.transport.send(message);
  }

  private patch(change: Partial<MatchView>) {
    if (!this.view) return;
    this.view = { ...this.view, ...change };
    this.notify();
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }

  private later(ms: number, act: () => void) {
    this.timers.push(window.setTimeout(act, Math.max(0, ms)));
  }

  private clearTimers() {
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers = [];
  }
}

function wait(ms: number): Promise<null> {
  return new Promise((resolve) => window.setTimeout(() => resolve(null), ms));
}

export function skyOf(map: SkyMap, drawings: (string | null)[]): Sky {
  return new Sky(
    map.bytes,
    drawings.map((d) => (d ? fromHex(d) : new Uint8Array())),
  );
}

/** Ranks seats the way the contract does: points, then exits, then total time. */
export function standings(view: MatchView): Standing[] {
  return view.players
    .map((_, seat) => ({
      seat,
      points: view.scores.reduce((sum, r) => sum + r[seat].total, 0),
      exits: view.exits.filter((r) => r[seat] > 0).length,
      time: view.exits.reduce((sum, r) => sum + r[seat], 0),
    }))
    .sort(
      (a, b) => b.points - a.points || b.exits - a.exits || a.time - b.time,
    );
}
