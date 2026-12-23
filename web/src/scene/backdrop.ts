import { Container, Graphics, Sprite, Texture } from 'pixi.js';

import { part } from './atlas';

interface Twinkle {
  sprite: Sprite;
  phase: number;
  speed: number;
  alpha: number;
}

/** Deterministic, so the sky does not jump around between resizes. */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

/** Painted near screen size: stretching a small canvas shows its dithering as a grid. */
const NEBULA_SCALE = 3;

function paintNebula(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 640 * NEBULA_SCALE;
  canvas.height = 360 * NEBULA_SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(NEBULA_SCALE, NEBULA_SCALE);
  const base = ctx.createLinearGradient(0, 0, 0, 360);
  base.addColorStop(0, '#040a1c');
  base.addColorStop(0.5, '#0a1d42');
  base.addColorStop(1, '#0b2350');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 640, 360);

  const cloud = (x: number, y: number, r: number, rgb: string, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${a})`);
    g.addColorStop(0.5, `rgba(${rgb},${a * 0.38})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };
  cloud(470, 90, 230, '48,96,190', 0.34);
  cloud(130, 260, 220, '30,110,170', 0.3);
  cloud(330, 330, 260, '58,70,170', 0.26);
  cloud(560, 270, 150, '26,140,170', 0.2);
  cloud(90, 60, 140, '70,64,160', 0.22);
  // A soft milky band of small clouds from the lower left to the upper right.
  const next = random(7);
  for (let i = 0; i < 90; i++) {
    const t = next();
    const x = t * 700 - 30;
    const y = 300 - t * 230 + (next() - 0.5) * 110;
    cloud(x, y, 14 + next() * 40, '120,170,235', 0.03 + next() * 0.035);
  }
  return Texture.from(canvas);
}

/** The night sky behind everything. It fills the window, not just the 16:9 world. */
export class Backdrop {
  readonly view = new Container();
  private readonly nebula = new Sprite(paintNebula());
  private readonly layers = [new Container(), new Container()];
  private readonly twinkles: Twinkle[] = [];
  private time = 0;

  constructor() {
    this.nebula.anchor.set(0.5);
    this.view.addChild(this.nebula, ...this.layers);
    const next = random(42);
    for (let i = 0; i < 190; i++) {
      const near = i % 5 === 0;
      const big = i % 37 === 0;
      const sprite = part(big ? 'sparkle' : 'dot');
      const size = big
        ? 0.55 + next() * 0.35
        : 0.14 + next() * (near ? 0.4 : 0.24);
      sprite.scale.set(sprite.scale.x * size);
      sprite.position.set((next() - 0.5) * 2100, (next() - 0.5) * 1250);
      sprite.tint = [0xffffff, 0xbfe4ff, 0xd8ccff][i % 3];
      this.layers[near ? 1 : 0].addChild(sprite);
      const alpha = big ? 0.85 : 0.35 + next() * 0.5;
      this.twinkles.push({
        sprite,
        phase: next() * 7,
        speed: 0.6 + next() * 2,
        alpha,
      });
    }
    this.layers[0].addChild(this.faintConstellations(next));
  }

  private faintConstellations(next: () => number): Graphics {
    const g = new Graphics();
    for (let c = 0; c < 11; c++) {
      let x = (next() - 0.5) * 1700;
      let y = (next() - 0.5) * 900;
      const points = [[x, y]];
      for (let i = 0; i < 3; i++) {
        x += 30 + next() * 70;
        y += (next() - 0.5) * 120;
        points.push([x, y]);
      }
      g.poly(points.flat(), false).stroke({
        width: 1.2,
        color: 0x9fc9f5,
        alpha: 0.2,
      });
      for (const [px, py] of points) {
        g.circle(px, py, 2.4).fill({ color: 0xcfe9ff, alpha: 0.42 });
      }
    }
    return g;
  }

  resize(width: number, height: number) {
    this.view.position.set(width / 2, height / 2);
    const cover = Math.max(width / 640, height / 360) * 1.08;
    this.nebula.scale.set(cover / NEBULA_SCALE);
    const spread = Math.max(width / 1800, height / 1050, 0.55);
    for (const layer of this.layers) layer.scale.set(spread);
  }

  /** `lookX`/`lookY` is the camera offset; nearer layers move more. */
  update(dt: number, lookX: number, lookY: number) {
    this.time += dt;
    this.nebula.position.set(-lookX * 0.12, -lookY * 0.12);
    this.layers[0].position.set(-lookX * 0.22, -lookY * 0.22);
    this.layers[1].position.set(-lookX * 0.45, -lookY * 0.45);
    for (const t of this.twinkles) {
      t.sprite.alpha =
        t.alpha * (0.62 + 0.38 * Math.sin(this.time * t.speed + t.phase));
    }
  }
}
