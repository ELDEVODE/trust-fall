import {
  Application,
  Container,
  FillGradient,
  Graphics,
  Text,
  TextStyle,
} from 'pixi.js';

import {
  INPUT_JUMP,
  INPUT_LEFT,
  INPUT_RIGHT,
  getWorld,
  initSim,
  newRound,
  replayLog,
  stepSim,
  type BridgeDto,
  type StateSnapshot,
  type WorldSnapshot,
} from '../simBridge';

export interface HudState {
  tick: number;
  maxTicks: number;
  tickRate: number;
  fakesTriggered: number;
  respawnCount: number;
  stateHash: string;
}

export interface RoundEndSummary {
  exited: boolean;
  timedOut: boolean;
  tick: number;
  exitTick: number;
  tickRate: number;
  inputLogLength: number;
  stateHash: string;
  replayHash: string;
  replayMatches: boolean;
  fakesTriggered: number;
  respawnCount: number;
}

export interface RunSceneCallbacks {
  onHudUpdate: (hud: HudState) => void;
  onRoundEnd: (summary: RoundEndSummary) => void;
}

interface ShardParticle {
  gfx: Graphics;
  vx: number;
  vy: number;
  rotSpeed: number;
  life: number;
  maxLife: number;
}

interface TwinkleStar {
  gfx: Graphics;
  phase: number;
  speed: number;
  baseAlpha: number;
}

const RUNNER_SCARF_COLOR = 0x35d6ff; // Cyan scarf for P1

export class RunScene {
  private readonly host: HTMLElement;
  private readonly callbacks: RunSceneCallbacks;
  private app: Application | null = null;
  private worldContainer = new Container();
  private bridgesLayer = new Container();
  private shardsLayer = new Container();
  private starsLayer = new Container();
  private runnerContainer = new Container();
  private scarfGfx = new Graphics();
  private runnerBodyGfx = new Graphics();
  private portalSwirlContainer = new Container();
  private portalGlowGfx = new Graphics();

  private bridgeNodes: Map<number, Container> = new Map();
  private shards: ShardParticle[] = [];
  private twinkles: TwinkleStar[] = [];

  private world: WorldSnapshot | null = null;
  private state: StateSnapshot | null = null;
  private inputLog: number[] = [];
  private roundEnded = false;
  private destroyed = false;

  private keys = {
    left: false,
    right: false,
    jump: false,
  };

  private accumulatorMs = 0;
  private elapsedSec = 0;
  private lastHudTick = -1;

  constructor(host: HTMLElement, callbacks: RunSceneCallbacks) {
    this.host = host;
    this.callbacks = callbacks;
  }

  async start(): Promise<void> {
    await initSim();
    if (this.destroyed) {
      return;
    }

    const initialState = newRound();
    const world = getWorld();
    this.world = world;
    this.state = initialState;
    this.inputLog = [];
    this.roundEnded = false;

    const app = new Application();
    await app.init({
      resizeTo: this.host,
      backgroundColor: 0x061024,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });

    if (this.destroyed) {
      app.destroy(true, { children: true });
      return;
    }

    this.app = app;
    this.host.appendChild(app.canvas);

    this.buildScene(world);
    this.syncVisuals(initialState);
    this.emitHud(initialState, true);
    this.layoutWorld();

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('resize', this.layoutWorld);

    app.ticker.add(this.handleFrame);
  }

  restart(): void {
    if (!this.world || this.destroyed) {
      return;
    }
    const fresh = newRound();
    this.state = fresh;
    this.inputLog = [];
    this.roundEnded = false;
    this.accumulatorMs = 0;
    this.clearShards();

    for (const node of this.bridgeNodes.values()) {
      node.visible = true;
    }

    this.syncVisuals(fresh);
    this.emitHud(fresh, true);
  }

  destroy(): void {
    this.destroyed = true;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('resize', this.layoutWorld);

    if (this.app) {
      this.app.ticker.remove(this.handleFrame);
      this.app.destroy(true, { children: true });
      this.app = null;
    }
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'KeyR' && !event.repeat) {
      event.preventDefault();
      this.restart();
      return;
    }
    if (this.updateKeyState(event.code, true)) {
      event.preventDefault();
    }
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    if (this.updateKeyState(event.code, false)) {
      event.preventDefault();
    }
  };

  private handleWindowBlur = (): void => {
    this.keys.left = false;
    this.keys.right = false;
    this.keys.jump = false;
  };

  private updateKeyState(code: string, pressed: boolean): boolean {
    switch (code) {
      case 'ArrowLeft':
      case 'KeyA':
        this.keys.left = pressed;
        return true;
      case 'ArrowRight':
      case 'KeyD':
        this.keys.right = pressed;
        return true;
      case 'Space':
      case 'ArrowUp':
      case 'KeyW':
        this.keys.jump = pressed;
        return true;
      default:
        return false;
    }
  }

  private currentInputFlags(): number {
    let flags = 0;
    if (this.keys.left) flags |= INPUT_LEFT;
    if (this.keys.right) flags |= INPUT_RIGHT;
    if (this.keys.jump) flags |= INPUT_JUMP;
    return flags;
  }

  private layoutWorld = (): void => {
    if (!this.app || !this.world) {
      return;
    }
    const vw = this.app.screen.width;
    const vh = this.app.screen.height;
    const scale = Math.min(vw / this.world.widthPx, vh / this.world.heightPx);
    this.worldContainer.scale.set(scale);
    this.worldContainer.position.set(
      (vw - this.world.widthPx * scale) * 0.5,
      (vh - this.world.heightPx * scale) * 0.5,
    );
  };

  private buildScene(world: WorldSnapshot): void {
    if (!this.app) {
      return;
    }
    this.worldContainer = new Container();
    this.app.stage.addChild(this.worldContainer);

    // 1. Deep navy night sky backdrop + subtle background stars & faint constellations.
    const bgLayer = this.buildSkyLayer(world);
    this.worldContainer.addChild(bgLayer);

    // 2. Bridges (all rendered identically as ice-blue trusses until a fake shatters).
    this.bridgesLayer = new Container();
    this.bridgeNodes.clear();
    for (const bridge of world.bridges) {
      const node = this.buildBridgeTruss(bridge, world.fpScale);
      this.bridgeNodes.set(bridge.index, node);
      this.bridgesLayer.addChild(node);
    }
    this.worldContainer.addChild(this.bridgesLayer);

    // 3. Cosmetic shatter shards layer.
    this.shardsLayer = new Container();
    this.worldContainer.addChild(this.shardsLayer);

    // 4. Star platforms with neutral silver ledges, START sign, and gold Exit Portal.
    this.starsLayer = new Container();
    for (let i = 0; i < world.stars.length; i++) {
      const star = world.stars[i];
      const platform = this.buildStarPlatform(
        star.x,
        star.y,
        world.starLedgeHalfWPx,
      );
      this.starsLayer.addChild(platform);

      if (i === world.startStar) {
        const sign = this.buildStartSign(
          star.x - world.starLedgeHalfWPx * 0.42,
          star.y,
        );
        this.starsLayer.addChild(sign);
      }
      if (i === world.exitStar) {
        const portal = this.buildExitPortal(star.x, star.y);
        this.starsLayer.addChild(portal);
      }
    }
    this.worldContainer.addChild(this.starsLayer);

    // 5. Runner (placeholder circle with green eyes and flowing coloured scarf).
    this.runnerContainer = new Container();
    this.scarfGfx = new Graphics();
    this.runnerBodyGfx = new Graphics();
    this.runnerContainer.addChild(this.scarfGfx);
    this.runnerContainer.addChild(this.runnerBodyGfx);
    this.drawRunnerBody(1);
    this.worldContainer.addChild(this.runnerContainer);
  }

  private buildSkyLayer(world: WorldSnapshot): Container {
    const layer = new Container();
    const sky = new Graphics();
    const gradient = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: world.heightPx },
      colorStops: [
        { offset: 0, color: 0x050e22 },
        { offset: 0.55, color: 0x0a1c3b },
        { offset: 1, color: 0x07152e },
      ],
      textureSpace: 'global',
    });
    sky.rect(0, 0, world.widthPx, world.heightPx).fill(gradient);
    layer.addChild(sky);

    // Faint decorative background constellations (matching run-phase-target.jpg mood).
    const faintLines = new Graphics();
    const clusters: Array<Array<[number, number]>> = [
      [
        [375, 78],
        [435, 108],
        [418, 152],
      ],
      [
        [1020, 102],
        [1110, 146],
        [1092, 224],
        [1156, 265],
      ],
      [
        [52, 345],
        [66, 392],
        [112, 434],
      ],
      [
        [278, 636],
        [356, 594],
        [404, 650],
      ],
      [
        [540, 386],
        [605, 342],
        [635, 388],
      ],
      [
        [810, 616],
        [876, 628],
        [914, 594],
      ],
    ];
    for (const cluster of clusters) {
      for (let i = 0; i < cluster.length - 1; i++) {
        faintLines
          .moveTo(cluster[i][0], cluster[i][1])
          .lineTo(cluster[i + 1][0], cluster[i + 1][1])
          .stroke({ width: 1.2, color: 0x6ea6dc, alpha: 0.22 });
      }
      for (const [cx, cy] of cluster) {
        faintLines.circle(cx, cy, 2.2).fill({ color: 0x9ed4ff, alpha: 0.38 });
      }
    }
    layer.addChild(faintLines);

    // Deterministic seeded background twinkle stars.
    this.twinkles = [];
    let seed = 0x1a2b3c4d;
    const nextRand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    for (let i = 0; i < 65; i++) {
      const sx = nextRand() * world.widthPx;
      const sy = nextRand() * world.heightPx;
      const isSparkle = i % 11 === 0;
      const g = new Graphics();
      if (isSparkle) {
        const r = 6 + nextRand() * 4;
        g.poly([
          0,
          -r,
          r * 0.22,
          -r * 0.22,
          r,
          0,
          r * 0.22,
          r * 0.22,
          0,
          r,
          -r * 0.22,
          r * 0.22,
          -r,
          0,
          -r * 0.22,
          -r * 0.22,
        ]).fill({ color: 0xdff5ff, alpha: 0.72 });
      } else {
        const r = 1 + nextRand() * 1.8;
        g.circle(0, 0, r).fill({ color: 0xbce6ff, alpha: 0.55 });
      }
      g.position.set(sx, sy);
      layer.addChild(g);
      this.twinkles.push({
        gfx: g,
        phase: nextRand() * Math.PI * 2,
        speed: 1.2 + nextRand() * 2.1,
        baseAlpha: isSparkle ? 0.65 : 0.45,
      });
    }

    return layer;
  }

  private buildStarPlatform(
    x: number,
    y: number,
    ledgeHalfW: number,
  ): Container {
    const container = new Container();
    container.position.set(x, y);

    // Soft glowing white-blue aura behind the star.
    const glow = new Graphics();
    glow.circle(0, 22, 50).fill({ color: 0x4cc4ff, alpha: 0.12 });
    glow.circle(0, 22, 34).fill({ color: 0x8be2ff, alpha: 0.2 });
    container.addChild(glow);

    // 5-pointed glowing white-blue star shape below/around the silver ledge.
    const starPts = buildFivePointStar(0, 24, 38, 17);
    const starGfx = new Graphics();
    starGfx
      .poly(starPts)
      .fill({ color: 0xcff2ff })
      .stroke({ width: 3, color: 0x62caff, alpha: 0.95 });

    const innerStarPts = buildFivePointStar(0, 24, 24, 11);
    starGfx.poly(innerStarPts).fill({ color: 0xf4fcff, alpha: 0.9 });
    container.addChild(starGfx);

    // Neutral silver flat ledge whose top sits at exact y = 0 (sim star.y).
    const ledgeW = ledgeHalfW * 2;
    const ledgeH = 12;
    const ledge = new Graphics();
    // Main silver slab
    ledge
      .roundRect(-ledgeHalfW, 0, ledgeW, ledgeH, 3)
      .fill({ color: 0xb8c8da })
      .stroke({ width: 1.5, color: 0x3b4d63 });
    // Crisp bright top edge
    ledge
      .roundRect(-ledgeHalfW + 1, 1, ledgeW - 2, 4, 2)
      .fill({ color: 0xeaf3fa });
    // Underside shading
    ledge
      .rect(-ledgeHalfW + 2, ledgeH - 3.5, ledgeW - 4, 2.5)
      .fill({ color: 0x7b8fa6 });
    // Subtle stone/metal seam lines like run-phase-target.jpg
    ledge
      .moveTo(-ledgeHalfW * 0.35, 1)
      .lineTo(-ledgeHalfW * 0.35, ledgeH - 1)
      .moveTo(ledgeHalfW * 0.32, 1)
      .lineTo(ledgeHalfW * 0.32, ledgeH - 1)
      .stroke({ width: 1.2, color: 0x687b92, alpha: 0.6 });
    container.addChild(ledge);

    return container;
  }

  private buildBridgeTruss(bridge: BridgeDto, fpScale: number): Container {
    const x1 = bridge.x1Fp / fpScale;
    const y1 = bridge.y1Fp / fpScale;
    const x2 = bridge.x2Fp / fpScale;
    const y2 = bridge.y2Fp / fpScale;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);

    const container = new Container();
    container.position.set(x1, y1);
    container.rotation = angle;

    const trussH = 22;
    const g = new Graphics();

    // Soft ice-blue beam glow
    g.roundRect(-2, -3, length + 4, trussH + 6, 6).fill({
      color: 0x4cc9ff,
      alpha: 0.16,
    });

    // Cross-bracing X bays along the length
    const bayWidth = 24;
    const bays = Math.max(1, Math.round(length / bayWidth));
    const step = length / bays;
    for (let i = 0; i < bays; i++) {
      const bx0 = i * step;
      const bx1 = (i + 1) * step;
      g.moveTo(bx0, 2)
        .lineTo(bx1, trussH - 2)
        .moveTo(bx0, trussH - 2)
        .lineTo(bx1, 2)
        .stroke({ width: 2.6, color: 0x9de9ff, alpha: 0.92 });
      g.moveTo(bx0, 2)
        .lineTo(bx1, trussH - 2)
        .moveTo(bx0, trussH - 2)
        .lineTo(bx1, 2)
        .stroke({ width: 1, color: 0xeafbff, alpha: 0.85 });
    }

    // Top and bottom ice-blue girder rails (top rail sits flush with walkable y = 0)
    g.roundRect(0, 0, length, 5, 2)
      .fill({ color: 0xaeeeff })
      .stroke({ width: 1.2, color: 0x3b95c4 });
    g.rect(1, 1, Math.max(0, length - 2), 1.8).fill({ color: 0xf0fcff });

    g.roundRect(0, trussH - 5, length, 5, 2)
      .fill({ color: 0x8adfff })
      .stroke({ width: 1.2, color: 0x3686b3 });

    container.addChild(g);
    return container;
  }

  private buildStartSign(x: number, y: number): Container {
    const container = new Container();
    container.position.set(x, y);

    const g = new Graphics();
    // Wooden post
    g.rect(-3, -24, 6, 24)
      .fill({ color: 0x7c4f28 })
      .stroke({ width: 1.5, color: 0x3b220d });
    // Tilted wooden sign board
    g.poly([-24, -44, 24, -48, 25, -24, -23, -20])
      .fill({ color: 0xc2864d })
      .stroke({ width: 2, color: 0x3b220d });
    container.addChild(g);

    const label = new Text({
      text: 'START',
      style: new TextStyle({
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 11,
        fontWeight: '800',
        fill: 0x2b1606,
        letterSpacing: 0.6,
      }),
    });
    label.anchor.set(0.5);
    label.position.set(1, -34);
    label.rotation = -0.07;
    container.addChild(label);

    return container;
  }

  private buildExitPortal(x: number, y: number): Container {
    const container = new Container();
    container.position.set(x, y);

    // Outer golden glow
    this.portalGlowGfx = new Graphics();
    this.portalGlowGfx
      .ellipse(0, -46, 42, 54)
      .fill({ color: 0xffc940, alpha: 0.16 });
    this.portalGlowGfx
      .ellipse(0, -46, 30, 42)
      .fill({ color: 0xffdf70, alpha: 0.24 });
    container.addChild(this.portalGlowGfx);

    // Gold swirling vortex arcs (rotated continuously in handleFrame)
    this.portalSwirlContainer = new Container();
    this.portalSwirlContainer.position.set(0, -48);
    const swirl = new Graphics();
    swirl
      .ellipse(0, 0, 24, 34)
      .fill({ color: 0xf4a922, alpha: 0.52 })
      .stroke({ width: 3.5, color: 0xffe484 });
    swirl
      .ellipse(0, 0, 17, 25)
      .stroke({ width: 2.5, color: 0xfff5be, alpha: 0.9 });
    swirl
      .ellipse(0, 0, 10, 15)
      .fill({ color: 0xfff0a8, alpha: 0.65 })
      .stroke({ width: 2, color: 0xffbc2c });
    swirl
      .moveTo(-14, -8)
      .quadraticCurveTo(0, -24, 15, -6)
      .moveTo(14, 8)
      .quadraticCurveTo(0, 24, -15, 6)
      .stroke({ width: 2.2, color: 0xfff9db, alpha: 0.9 });
    this.portalSwirlContainer.addChild(swirl);
    container.addChild(this.portalSwirlContainer);

    // Golden pedestal base sitting flush on top of the exit star ledge
    const base = new Graphics();
    base
      .roundRect(-28, -9, 56, 9, 2)
      .fill({ color: 0xd99b26 })
      .stroke({ width: 1.5, color: 0x6b4506 });
    base
      .roundRect(-22, -15, 44, 7, 2)
      .fill({ color: 0xf7c948 })
      .stroke({ width: 1.5, color: 0x6b4506 });
    container.addChild(base);

    return container;
  }

  private drawRunnerBody(facing: number): void {
    const g = this.runnerBodyGfx;
    g.clear();

    const radius = 15;
    const centerY = -radius - 2;

    // Subtle ground shadow / feet nubs
    g.circle(-5, -2.5, 3.2).fill({ color: 0x523b2c });
    g.circle(5, -2.5, 3.2).fill({ color: 0x523b2c });

    // Round rock-creature placeholder body
    g.circle(0, centerY, radius)
      .fill({ color: 0x7d614e })
      .stroke({ width: 2.5, color: 0x261a12 });

    // Soft top-left rock highlight
    g.circle(-4, centerY - 5, 5.5).fill({ color: 0x9c7d67, alpha: 0.55 });

    // Scarf collar band wrapped around body
    g.roundRect(-radius + 1, centerY + 4, (radius - 1) * 2, 6, 3)
      .fill({ color: RUNNER_SCARF_COLOR })
      .stroke({ width: 1.5, color: 0x0c4c6b });

    // Bright green eyes looking in facing direction
    const eyeOffsetX = facing >= 0 ? 5 : -5;
    g.circle(eyeOffsetX - 3.5, centerY - 3, 2.6).fill({ color: 0x4eff8b });
    g.circle(eyeOffsetX + 4.5, centerY - 3, 2.6).fill({ color: 0x4eff8b });
  }

  private updateScarf(state: StateSnapshot): void {
    const g = this.scarfGfx;
    g.clear();

    const dir = state.facing >= 0 ? -1 : 1;
    const speedRatio = Math.min(1, Math.abs(state.vxFp) / (state.fpScale * 5));
    const wave = Math.sin(this.elapsedSec * 14) * (2.5 + speedRatio * 4);
    const lift = Math.max(-8, Math.min(8, -(state.vyFp / state.fpScale) * 0.7));

    const tailLen = 22 + speedRatio * 14;
    const anchorY = -12;

    // Upper flowing ribbon
    g.poly([
      dir * 6,
      anchorY - 2,
      dir * (6 + tailLen * 0.55),
      anchorY - 6 + wave * 0.5 + lift * 0.4,
      dir * (6 + tailLen),
      anchorY - 3 + wave + lift,
      dir * (6 + tailLen * 0.85),
      anchorY + 3 + wave + lift,
      dir * 6,
      anchorY + 4,
    ])
      .fill({ color: RUNNER_SCARF_COLOR })
      .stroke({ width: 1.4, color: 0x0c4c6b });

    // Secondary trailing tail
    g.poly([
      dir * 5,
      anchorY + 1,
      dir * (5 + tailLen * 0.6),
      anchorY + 3 - wave * 0.5 + lift * 0.5,
      dir * (5 + tailLen * 0.88),
      anchorY + 8 - wave * 0.7 + lift,
      dir * (5 + tailLen * 0.72),
      anchorY + 11 - wave * 0.5 + lift,
      dir * 5,
      anchorY + 5,
    ])
      .fill({ color: 0x20b7e6 })
      .stroke({ width: 1.2, color: 0x0c4c6b });
  }

  private spawnBridgeShards(bridge: BridgeDto, fpScale: number): void {
    const x1 = bridge.x1Fp / fpScale;
    const y1 = bridge.y1Fp / fpScale;
    const x2 = bridge.x2Fp / fpScale;
    const y2 = bridge.y2Fp / fpScale;

    const shardCount = 18;
    for (let i = 0; i < shardCount; i++) {
      const t = (i + 0.5) / shardCount;
      const px = x1 + (x2 - x1) * t + (Math.random() - 0.5) * 14;
      const py = y1 + (y2 - y1) * t + (Math.random() - 0.5) * 10;

      const size = 5 + Math.random() * 6;
      const gfx = new Graphics();
      gfx
        .poly([0, -size, size * 0.8, 0, 0, size * 0.9, -size * 0.75, 0])
        .fill({ color: i % 2 === 0 ? 0xaef0ff : 0x5ccfff })
        .stroke({ width: 1, color: 0xf0fcff, alpha: 0.9 });
      gfx.position.set(px, py);
      gfx.rotation = Math.random() * Math.PI * 2;
      this.shardsLayer.addChild(gfx);

      this.shards.push({
        gfx,
        vx: (Math.random() - 0.5) * 170,
        vy: -70 - Math.random() * 110,
        rotSpeed: (Math.random() - 0.5) * 10,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.45,
      });
    }
  }

  private clearShards(): void {
    for (const shard of this.shards) {
      shard.gfx.destroy();
    }
    this.shards = [];
  }

  private updateParticles(dtSec: number): void {
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      s.life += dtSec;
      if (s.life >= s.maxLife) {
        s.gfx.destroy();
        this.shards.splice(i, 1);
        continue;
      }
      s.vy += 520 * dtSec;
      s.gfx.x += s.vx * dtSec;
      s.gfx.y += s.vy * dtSec;
      s.gfx.rotation += s.rotSpeed * dtSec;
      s.gfx.alpha = 1 - s.life / s.maxLife;
    }
  }

  private syncVisuals(state: StateSnapshot): void {
    if (!this.world) {
      return;
    }

    // Runner exact position from fixed-point sim coordinates.
    this.runnerContainer.position.set(
      state.xFp / state.fpScale,
      state.yFp / state.fpScale,
    );
    this.drawRunnerBody(state.facing);
    this.updateScarf(state);

    // Hide broken fake bridges (shard bursts are spawned on the exact step tick).
    const brokenSet = new Set(state.brokenBridges);
    for (const [idx, node] of this.bridgeNodes.entries()) {
      node.visible = !brokenSet.has(idx);
    }
  }

  private emitHud(state: StateSnapshot, force = false): void {
    if (!force && state.tick === this.lastHudTick) {
      return;
    }
    this.lastHudTick = state.tick;
    this.callbacks.onHudUpdate({
      tick: state.tick,
      maxTicks: state.maxTicks,
      tickRate: state.tickRate,
      fakesTriggered: state.fakesTriggered,
      respawnCount: state.respawnCount,
      stateHash: state.stateHash,
    });
  }

  private handleFrame = (): void => {
    if (!this.app || !this.world || !this.state || this.destroyed) {
      return;
    }

    const dtMs = Math.min(this.app.ticker.deltaMS, 100);
    const dtSec = dtMs / 1000;
    this.elapsedSec += dtSec;

    // Cosmetic animations (background twinkle, golden exit swirl, falling ice shards).
    for (const star of this.twinkles) {
      star.gfx.alpha =
        star.baseAlpha *
        (0.55 + 0.45 * Math.sin(this.elapsedSec * star.speed + star.phase));
    }
    this.portalSwirlContainer.scale.set(
      0.96 + 0.05 * Math.sin(this.elapsedSec * 4.2),
      0.98 + 0.04 * Math.cos(this.elapsedSec * 3.4),
    );
    this.portalGlowGfx.alpha = 0.78 + 0.22 * Math.sin(this.elapsedSec * 3.1);
    this.updateParticles(dtSec);

    // Fixed-timestep 60 Hz simulation loop.
    if (!this.roundEnded) {
      const fixedDtMs = 1000 / this.world.tickRate;
      this.accumulatorMs += dtMs;

      let stepped = false;
      while (this.accumulatorMs >= fixedDtMs && !this.roundEnded) {
        this.accumulatorMs -= fixedDtMs;
        const input = this.currentInputFlags();
        this.inputLog.push(input);
        const next = stepSim(input);
        this.state = next;
        stepped = true;

        if (next.justBrokenBridges.length > 0) {
          for (const brokenIdx of next.justBrokenBridges) {
            const bridge = this.world.bridges[brokenIdx];
            if (bridge) {
              this.spawnBridgeShards(bridge, this.world.fpScale);
            }
          }
        }

        if (next.exited || next.timedOut) {
          this.roundEnded = true;
          const replayed = replayLog(this.inputLog);
          const summary: RoundEndSummary = {
            exited: next.exited,
            timedOut: next.timedOut,
            tick: next.tick,
            exitTick: next.exitTick,
            tickRate: next.tickRate,
            inputLogLength: this.inputLog.length,
            stateHash: next.stateHash,
            replayHash: replayed.stateHash,
            replayMatches: replayed.stateHash === next.stateHash,
            fakesTriggered: next.fakesTriggered,
            respawnCount: next.respawnCount,
          };

          // Print input log length and final hash to console as requested.
          console.log(
            `[Trust Fall] ${next.exited ? 'Exit reached!' : 'Time up!'} ` +
              `Input log length: ${summary.inputLogLength} ticks | ` +
              `Final hash: 0x${summary.stateHash} | ` +
              `Replay verified: ${summary.replayMatches}`,
          );

          this.callbacks.onRoundEnd(summary);
          break;
        }
      }

      if (stepped && this.state) {
        this.syncVisuals(this.state);
        this.emitHud(this.state);
      }
    } else if (this.state) {
      // Keep scarf gently idling even after reaching exit.
      this.updateScarf(this.state);
    }
  };
}

function buildFivePointStar(
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
): number[] {
  const pts: number[] = [];
  const startAngle = -Math.PI / 2;
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = startAngle + (i * Math.PI) / 5;
    pts.push(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
  }
  return pts;
}
