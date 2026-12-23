import { Application, Container } from 'pixi.js';

import { sound } from '../audio';
import { Run, type RunEvent, type RunHooks, type Source } from '../match/run';
import {
  type Edge,
  type RunnerState,
  Sky,
  type SkyMap,
  WORLD_H,
  WORLD_W,
  botPlan,
  bridgesOf,
  mapFromSeed,
  randomBytes,
  randomSeed,
  truthOf,
} from '../sim';
import { loadArt } from './atlas';
import { Backdrop } from './backdrop';
import { Bridges } from './bridges';
import { Builder } from './builder';
import { Effects } from './effects';
import { controls } from './input';
import { Lines } from './lines';
import { GOLD, GOLD_BRIGHT, ICE, ICE_BRIGHT, SCARVES } from './palette';
import { Platforms } from './platforms';
import { RunnerSprite } from './runner';

export interface Player {
  name: string;
  color: number;
}

const STEP_EVERY_PX = 34;

/**
 * The one canvas behind every screen. The same star field stays up from the flash to the
 * results, so the round reads as one continuous place.
 */
export class Stage {
  private readonly app = new Application();
  private readonly world = new Container();
  private readonly shaken = new Container();
  private backdrop!: Backdrop;
  private platforms: Platforms | null = null;
  private map: SkyMap | null = null;
  private lines: Lines | null = null;
  private fallingLines: Lines[] = [];
  private builder: Builder | null = null;
  private bridges: Bridges | null = null;
  private runners: RunnerSprite[] = [];
  private readonly runnerLayer = new Container();
  private effects = new Effects();
  private run: Run | null = null;
  private me = 0;
  private colors: number[] = [];
  private lastStates: (RunnerState | undefined)[] = [];
  private walked = 0;
  private goldStep = 0;
  private camera = { x: 0, y: 0, zoom: 1 };
  private shelf = 0;
  private attracting = false;
  private attractPause = 0;
  private startsIn = 0;
  private disposed = false;

  static async create(host: HTMLElement): Promise<Stage> {
    const stage = new Stage();
    await Promise.all([
      stage.app.init({
        resizeTo: host,
        backgroundColor: 0x050c1f,
        antialias: true,
        autoDensity: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        preference: 'webgl',
      }),
      loadArt(),
    ]);
    if (stage.disposed) return stage;
    stage.backdrop = new Backdrop();
    stage.app.stage.addChild(stage.backdrop.view, stage.shaken);
    stage.shaken.addChild(stage.world);
    host.appendChild(stage.app.canvas);
    stage.app.canvas.style.touchAction = 'none';
    stage.app.renderer.on('resize', stage.layout);
    stage.layout();
    stage.app.ticker.add(() => stage.frame(stage.app.ticker.deltaMS / 1000));
    return stage;
  }

  dispose() {
    this.disposed = true;
    this.app.destroy(true, { children: true });
  }

  private readonly layout = () => {
    const { width, height } = this.app.screen;
    this.backdrop.resize(width, height);
  };

  /** Clears the sky and drops in a new set of stars. */
  setMap(map: SkyMap, animateIn = true) {
    this.clear();
    this.map = map;
    this.platforms = new Platforms(map, animateIn);
    this.lines = new Lines(map, GOLD, GOLD_BRIGHT);
    this.effects = new Effects();
    this.world.addChild(
      this.lines.view,
      this.platforms.view,
      this.runnerLayer,
      this.effects.view,
    );
  }

  private clear() {
    for (const child of this.world.removeChildren()) {
      if (child !== this.runnerLayer) child.destroy({ children: true });
    }
    this.endRun();
    this.runnerLayer.removeChildren().forEach((c) => {
      c.destroy({ children: true });
    });
    this.runners = [];
    this.builder = null;
    this.bridges = null;
    this.fallingLines = [];
    this.attracting = false;
  }

  /** Shows the real constellation, one line after another. */
  flash() {
    this.goldStep = 0;
    this.map?.real.forEach((edge, i) => {
      this.lines?.add(edge, 0.9 + i * 0.14);
    });
  }

  endFlash() {
    this.lines?.dissolve();
  }

  startBuilding(onChange: (edges: Edge[]) => void): Builder {
    this.endFlash();
    this.builder = new Builder(this.map!, this.platforms!, onChange);
    // Above the stars, so lines stay visible and taps reach the builder first.
    this.world.addChild(this.builder.view);
    return this.builder;
  }

  /** Everyone's lines drop in from above and set into one web of identical bridges. */
  overlay(sky: Sky, drawings: Edge[][]) {
    this.builder?.dissolve();
    this.lines?.dissolve();
    const map = this.map!;
    this.fallingLines = drawings.map((edges, i) => {
      const lines = new Lines(map, ICE, ICE_BRIGHT);
      for (const edge of edges) lines.add(edge, i * 0.16);
      lines.view.position.y = -760 - i * 90;
      this.world.addChildAt(lines.view, 0);
      return lines;
    });
    sound.whoosh();
    window.setTimeout(() => {
      if (this.map !== map || this.disposed) return;
      for (const lines of this.fallingLines) lines.dissolve();
      this.showBridges(sky, false);
      this.effects.rumble(10);
      sound.seal();
    }, 1500);
  }

  private showBridges(sky: Sky, instant: boolean) {
    this.bridges = new Bridges(bridgesOf(sky), instant);
    this.world.addChildAt(this.bridges.view, 0);
  }

  /** Puts every runner on the start star. The run begins after `startsIn` milliseconds. */
  startRun(
    sky: Sky,
    players: Player[],
    me: number,
    sources: Source[],
    startsIn: number,
    hooks: Omit<RunHooks, 'event'> & { event?: RunHooks['event'] },
  ): Run {
    this.me = me;
    this.colors = players.map((p) => p.color);
    this.startsIn = startsIn;
    this.run = new Run(sky, sources, {
      ...hooks,
      event: (event) => {
        this.onRunEvent(event);
        hooks.event?.(event);
      },
    });
    this.runners = players.map(({ name, color }, seat) => {
      const rival = seat !== me;
      return new RunnerSprite(color, { name, rival });
    });
    // The player is drawn in front of every rival.
    this.runners.forEach((runner, seat) => {
      if (seat !== me) this.runnerLayer.addChild(runner.view);
    });
    if (this.runners[me]) this.runnerLayer.addChild(this.runners[me].view);
    if (startsIn <= 0) this.showBridges(sky, true);
    controls.clear();
    return this.run;
  }

  endRun() {
    this.run = null;
    controls.active = false;
    this.bridges?.hideSelection();
  }

  showTruth(sky: Sky, players: Player[]) {
    this.endRun();
    for (const runner of this.runners) runner.vanish();
    if (!this.bridges) this.showBridges(sky, true);
    this.bridges!.reveal(truthOf(sky), players);
    for (const star of new Set(this.map?.real.flat())) {
      this.platforms?.light(star);
    }
  }

  /** Bots play on their own behind the title screen. */
  attract() {
    const map = mapFromSeed(randomBytes(32));
    this.setMap(map);
    const plans = [90, 75, 60, 40].map((memory) => botPlan(map, memory, 80));
    const sky = new Sky(
      map.bytes,
      plans.map((plan) => plan.drawing()),
    );
    window.setTimeout(() => {
      if (this.map === map && !this.disposed) this.showBridges(sky, false);
    }, 900);
    const sources = plans.map((plan) => Run.script(plan, sky, randomSeed()));
    const players = sources.map((_, i) => ({ name: '', color: SCARVES[i] }));
    this.startRun(sky, players, -1, sources, 1700, {
      send: () => {},
      finish: () => {},
    });
    this.attracting = true;
    this.attractPause = 2.5;
  }

  private onRunEvent(event: RunEvent) {
    const mine = event.seat === this.me;
    const lane = this.run?.lanes[event.seat];
    const sprite = this.runners[event.seat];
    if (!lane || !sprite) return;
    const { x, y } = lane.state;
    const before = lane.prev;
    const volume = this.attracting ? 0 : mine ? 1 : 0.22;
    const color = this.colors[event.seat];
    switch (event.type) {
      case 'jump':
        sprite.leap();
        this.dust(x, y, 4);
        if (volume) sound.jump(volume);
        break;
      case 'land':
        sprite.land(before.vy);
        this.dust(x, y, 6);
        if (volume) sound.land(volume);
        break;
      case 'aim':
        if (mine) sound.aim();
        break;
      case 'crumble':
        if (mine) this.bridges?.crumble(event.bridge);
        if (volume) sound.crack(volume);
        break;
      case 'shatter':
        if (mine) {
          this.bridges?.shatter(event.bridge, this.effects, before.x);
          this.effects.rumble(16);
          sound.shatter();
          sound.fall();
        } else {
          this.bridges?.shatterGhost(
            event.bridge,
            this.effects,
            before.x,
            color,
          );
          if (volume) sound.shatter(volume);
        }
        break;
      case 'respawn': {
        const start = this.map!.stars[this.map!.start];
        this.effects.flash(start.x, start.y - 30, color, 1.5);
        if (mine) sound.respawn();
        break;
      }
      case 'exit':
        sprite.vanish();
        this.platforms?.celebrate();
        this.effects.flash(x, y - 40, GOLD, 3, 0.6);
        this.effects.burst(x, y - 40, {
          sprites: ['sparkle', 'dot'],
          count: mine ? 34 : 14,
          speed: 330,
          up: 60,
          gravity: 260,
          life: 1,
          scale: 0.7,
          tint: mine ? GOLD : color,
          glow: true,
        });
        if (mine) {
          this.effects.rumble(7);
          sound.exit();
        }
        break;
    }
  }

  private dust(x: number, y: number, count: number) {
    this.effects.burst(x, y - 2, {
      sprites: ['puff'],
      count,
      spread: 14,
      speed: 55,
      up: 16,
      life: 0.4,
      scale: 0.4,
      grow: 1.6,
      tint: 0xcfe3f7,
      alpha: 0.6,
    });
  }

  private frame(rawDt: number) {
    const dt = Math.min(rawDt, 0.05);
    this.stepRun(rawDt, dt);
    this.platforms?.update(dt);
    this.lines?.update(dt, (star) => {
      this.platforms?.light(star);
      if (this.goldStep % 2 === 0) sound.gold(this.goldStep / 2);
      this.goldStep += 1;
    });
    for (const lines of this.fallingLines) {
      lines.view.position.y *= Math.exp(-dt * 4.6);
      lines.update(dt);
    }
    this.builder?.update(dt);
    this.bridges?.update(dt);
    this.effects.update(dt);
    this.moveCamera(dt);
  }

  private stepRun(rawDt: number, dt: number) {
    const run = this.run;
    if (!run) {
      for (const [seat, runner] of this.runners.entries()) {
        const state = this.lastStates[seat];
        if (state) runner.update(dt, state, state.x, state.y);
      }
      return;
    }
    let ms = rawDt * 1000;
    if (this.startsIn > 0) {
      this.startsIn -= ms;
      ms = Math.max(0, -this.startsIn);
    }
    controls.active = this.startsIn <= 0 && !this.attracting;
    if (ms > 0) run.update(ms, () => controls.read());

    for (const lane of run.lanes) {
      const { prev, state } = lane;
      const t = state.over ? 1 : run.blend;
      const x = prev.x + (state.x - prev.x) * t;
      const y = prev.y + (state.y - prev.y) * t;
      this.runners[lane.seat].update(dt, state, x, y);
      this.lastStates[lane.seat] = state;
      if (lane.seat !== this.me) continue;
      this.bridges?.select(
        this.startsIn > 0 ? -1 : state.selected,
        state.facing,
        this.colors[lane.seat],
      );
      if (state.surface !== 'air') {
        this.walked += Math.abs(state.vx) * 60 * dt;
        if (this.walked > STEP_EVERY_PX) {
          this.walked = 0;
          sound.step();
          if (Math.abs(state.vx) > 3) this.dust(x - state.facing * 8, y, 1);
        }
      }
    }
    this.spreadTags(run, dt);
    if (this.attracting && run.lanes.every((lane) => lane.state.over)) {
      this.attractPause -= dt;
      if (this.attractPause < 0) this.attract();
    }
  }

  /** Stacks the names of runners that stand close together, the player's at the bottom. */
  private spreadTags(run: Run, dt: number) {
    const placed: RunnerState[] = [];
    const order = [this.me, ...run.lanes.keys()].filter(
      (seat, i, all) => run.lanes[seat] && all.indexOf(seat) === i,
    );
    for (const seat of order) {
      const { state } = run.lanes[seat];
      if (state.over) continue;
      const near = placed.filter(
        (o) => Math.abs(o.x - state.x) < 62 && Math.abs(o.y - state.y) < 40,
      );
      this.runners[seat].liftTag(near.length, dt);
      placed.push(state);
    }
  }

  /** Keeps the whole sky in view and leans gently towards the player. */
  private moveCamera(dt: number) {
    const { width, height } = this.app.screen;
    // While drawing, the sky moves up to make room for the tool bar.
    const drawing = this.builder !== null && this.bridges === null;
    const shelf = drawing ? Math.min(92, height * 0.17) : 0;
    this.shelf += (shelf - this.shelf) * (1 - Math.exp(-dt * 7));
    const fit = Math.min(width / WORLD_W, (height - this.shelf) / WORLD_H);
    const mine = this.run?.lanes[this.me]?.state;
    const running = mine && this.startsIn <= 0 && !mine.over;
    const target = running
      ? {
          x: (mine.x - WORLD_W / 2) * 0.04,
          y: (mine.y - WORLD_H / 2) * 0.03,
          zoom: 1.01,
        }
      : { x: 0, y: 0, zoom: 1 };
    const ease = 1 - Math.exp(-dt * 2.4);
    this.camera.x += (target.x - this.camera.x) * ease;
    this.camera.y += (target.y - this.camera.y) * ease;
    this.camera.zoom += (target.zoom - this.camera.zoom) * ease;

    const scale = fit * this.camera.zoom;
    const [shakeX, shakeY] = this.effects.shakeOffset();
    this.world.scale.set(scale);
    this.world.position.set(
      width / 2 - (WORLD_W / 2 + this.camera.x) * scale + shakeX,
      (height - this.shelf) / 2 -
        (WORLD_H / 2 + this.camera.y) * scale +
        shakeY,
    );
    this.backdrop.update(dt, this.camera.x * 2, this.camera.y * 2);
  }
}
