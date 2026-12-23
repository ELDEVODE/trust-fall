import {
  Container,
  type FederatedPointerEvent,
  Graphics,
  Rectangle,
} from 'pixi.js';

import { sound } from '../audio';
import { type Edge, MAX_DRAWN, type SkyMap, WORLD_H, WORLD_W } from '../sim';
import { Lines, strokeLine } from './lines';
import { ICE, ICE_BRIGHT } from './palette';
import { type Platforms, STAR_CENTRE } from './platforms';

const REACH = 72;
const LINE_REACH = 20;

/** Lets the player draw bridges: drag or tap from star to star, tap a line to remove it. */
export class Builder {
  readonly view = new Container();
  private readonly lines: Lines;
  private readonly preview = new Graphics();
  private readonly rings = new Graphics();
  private readonly area = new Container();
  private edges: Edge[] = [];
  private from: number | null = null;
  private pointer = { x: 0, y: 0 };
  private dragging = false;
  private time = 0;

  constructor(
    private readonly map: SkyMap,
    private readonly platforms: Platforms,
    private readonly onChange: (edges: Edge[]) => void,
  ) {
    this.lines = new Lines(map, ICE, ICE_BRIGHT);
    this.area.eventMode = 'static';
    this.area.cursor = 'crosshair';
    this.area.hitArea = new Rectangle(
      -900,
      -500,
      WORLD_W + 1800,
      WORLD_H + 1000,
    );
    this.area.on('pointerdown', this.press);
    this.area.on('globalpointermove', this.move);
    this.area.on('pointerup', this.release);
    this.area.on('pointerupoutside', this.release);
    this.view.addChild(this.lines.view, this.preview, this.rings, this.area);
  }

  set(edges: Edge[]) {
    for (const edge of this.edges) this.lines.remove(edge);
    this.edges = edges;
    for (const edge of edges) this.lines.add(edge);
    this.onChange(edges);
  }

  undo() {
    const last = this.edges.at(-1);
    if (last) this.toggle(last);
  }

  /** After sealing the drawing stays visible but can no longer change. */
  lock() {
    this.area.eventMode = 'none';
    this.from = null;
  }

  dissolve() {
    this.lock();
    this.lines.dissolve();
  }

  private readonly press = (event: FederatedPointerEvent) => {
    this.track(event);
    const star = this.starAt(REACH);
    if (this.from !== null && star !== null && this.connect(star)) return;
    if (star !== null) {
      this.from = star;
      this.dragging = true;
      this.platforms.bump(star);
      sound.click();
      return;
    }
    this.from = null;
    const line = this.lineAt();
    if (line) this.toggle(line);
  };

  private readonly move = (event: FederatedPointerEvent) => {
    this.track(event);
  };

  private readonly release = (event: FederatedPointerEvent) => {
    if (!this.dragging) return;
    this.dragging = false;
    this.track(event);
    const star = this.starAt(REACH);
    // Letting go on the first star keeps it picked, so tapping star by star works too.
    if (star === this.from) return;
    if (star === null || !this.connect(star)) this.from = null;
  };

  private connect(star: number): boolean {
    if (this.from === null || star === this.from) return false;
    const edge = sorted(this.from, star);
    if (!this.map.legal.some((l) => same(l, edge))) return false;
    this.toggle(edge);
    this.from = null;
    this.dragging = false;
    return true;
  }

  private toggle(edge: Edge) {
    const index = this.edges.findIndex((e) => same(e, edge));
    if (index >= 0) {
      this.edges = this.edges.filter((_, i) => i !== index);
      this.lines.remove(edge);
      sound.erase();
    } else {
      if (this.edges.length >= MAX_DRAWN) {
        sound.erase();
        return;
      }
      this.edges = [...this.edges, edge];
      this.lines.add(edge);
      sound.line();
    }
    this.onChange(this.edges);
  }

  private track(event: FederatedPointerEvent) {
    this.pointer = event.getLocalPosition(this.view);
  }

  private starAt(reach: number): number | null {
    let best: number | null = null;
    let distance = reach;
    this.map.stars.forEach((star, i) => {
      const d = Math.hypot(
        star.x - this.pointer.x,
        star.y + STAR_CENTRE - this.pointer.y,
      );
      if (d < distance) [best, distance] = [i, d];
    });
    return best;
  }

  private lineAt(): Edge | undefined {
    return this.edges.find(([a, b]) => {
      const [p, q] = [this.map.stars[a], this.map.stars[b]];
      const [dx, dy] = [q.x - p.x, q.y - p.y];
      const [px, py] = [
        this.pointer.x - p.x,
        this.pointer.y - p.y - STAR_CENTRE,
      ];
      const t = Math.min(
        1,
        Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy)),
      );
      return Math.hypot(px - dx * t, py - dy * t) < LINE_REACH;
    });
  }

  update(dt: number) {
    this.time += dt;
    this.lines.update(dt, (star) => this.platforms.bump(star));
    this.preview.clear();
    this.rings.clear();
    if (this.from === null) return;
    const start = this.map.stars[this.from];
    const hover = this.starAt(REACH);
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 6);
    this.rings
      .circle(start.x, start.y + STAR_CENTRE, 52)
      .stroke({ width: 4, color: ICE_BRIGHT, alpha: 0.95 });
    let snap: number | null = null;
    for (const edge of this.map.legal) {
      if (!edge.includes(this.from)) continue;
      const other = edge[0] === this.from ? edge[1] : edge[0];
      const star = this.map.stars[other];
      if (hover === other) snap = other;
      this.rings
        .circle(
          star.x,
          star.y + STAR_CENTRE,
          hover === other ? 54 : 46 + pulse * 5,
        )
        .stroke({
          width: hover === other ? 5 : 2.5,
          color: ICE,
          alpha: hover === other ? 1 : 0.35 + pulse * 0.35,
        });
    }
    if (!this.dragging) return;
    const end =
      snap === null
        ? this.pointer
        : {
            x: this.map.stars[snap].x,
            y: this.map.stars[snap].y + STAR_CENTRE,
          };
    strokeLine(this.preview, start.x, start.y + STAR_CENTRE, end.x, end.y, {
      color: ICE,
      bright: ICE_BRIGHT,
    });
    this.preview.alpha = snap === null ? 0.45 : 1;
  }
}

function sorted(a: number, b: number): Edge {
  return a < b ? [a, b] : [b, a];
}

function same(a: Edge, b: Edge): boolean {
  return a[0] === b[0] && a[1] === b[1];
}
