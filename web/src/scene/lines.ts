import { Container, Graphics, type Sprite } from 'pixi.js';

import type { Edge, SkyMap } from '../sim';
import { part } from './atlas';
import { STAR_CENTRE } from './platforms';

interface Line {
  view: Container;
  spark: Sprite;
  edge: Edge;
  progress: number;
  leaving: boolean;
}

const DRAW_SECONDS = 0.28;

/** Glowing constellation lines between star centres: gold in the flash, ice blue when drawn. */
export class Lines {
  readonly view = new Container();
  private lines: Line[] = [];

  constructor(
    private readonly map: SkyMap,
    private readonly color: number,
    private readonly bright: number,
  ) {}

  has(edge: Edge): boolean {
    return this.lines.some((l) => !l.leaving && same(l.edge, edge));
  }

  /** `delay` seconds pass before the line starts to draw itself. */
  add(edge: Edge, delay = 0) {
    if (this.has(edge)) return;
    const view = new Container();
    const spark = part('glow');
    spark.tint = this.bright;
    spark.blendMode = 'add';
    spark.scale.set(spark.scale.x * 0.6);
    view.addChild(new Graphics(), spark);
    this.view.addChild(view);
    this.lines.push({
      view,
      spark,
      edge,
      progress: -delay / DRAW_SECONDS,
      leaving: false,
    });
  }

  remove(edge: Edge) {
    const line = this.lines.find((l) => !l.leaving && same(l.edge, edge));
    if (line) line.leaving = true;
  }

  dissolve() {
    for (const line of this.lines) line.leaving = true;
  }

  /** Calls `onReach` with each star as a line arrives at it. */
  update(dt: number, onReach?: (star: number) => void) {
    this.lines = this.lines.filter((line) => {
      if (line.leaving) {
        line.view.alpha -= dt * 2.6;
        if (line.view.alpha <= 0) {
          line.view.destroy({ children: true });
          return false;
        }
        return true;
      }
      if (line.progress < 1) {
        const before = line.progress;
        line.progress = Math.min(1, line.progress + dt / DRAW_SECONDS);
        if (before <= 0 && line.progress > 0) onReach?.(line.edge[0]);
        if (line.progress === 1) onReach?.(line.edge[1]);
        this.draw(line);
      }
      return true;
    });
  }

  private draw(line: Line) {
    const [a, b] = line.edge.map((star) => this.map.stars[star]);
    const t = Math.max(0, line.progress);
    const eased = 1 - (1 - t) ** 3;
    const x = a.x + (b.x - a.x) * eased;
    const y = a.y + (b.y - a.y) * eased + STAR_CENTRE;
    strokeLine(
      line.view.children[0] as Graphics,
      a.x,
      a.y + STAR_CENTRE,
      x,
      y,
      {
        color: this.color,
        bright: this.bright,
      },
    );
    line.view.visible = t > 0;
    line.spark.position.set(x, y);
    line.spark.visible = t < 1;
  }
}

export function strokeLine(
  g: Graphics,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  { color, bright }: { color: number; bright: number },
) {
  g.clear();
  for (const [width, alpha, tint] of [
    [26, 0.07, color],
    [16, 0.13, color],
    [9, 0.4, color],
    [5, 1, color],
    [2.2, 1, bright],
  ]) {
    g.moveTo(x1, y1)
      .lineTo(x2, y2)
      .stroke({ width, color: tint, alpha, cap: 'round' });
  }
}

function same(a: Edge, b: Edge): boolean {
  return a[0] === b[0] && a[1] === b[1];
}
