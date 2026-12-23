import { Container, Graphics, Matrix, type Sprite, Text } from 'pixi.js';

import type { Bridge, Truth } from '../sim';
import { part, texture } from './atlas';
import type { Effects } from './effects';
import { ICE, ICE_BRIGHT, cssColor } from './palette';

const BAY = 24;
const DEPTH = 24;

interface Truss {
  bridge: Bridge;
  view: Container;
  bays: Sprite[];
  caps: Sprite[];
  glow: Sprite;
  cracks: Graphics;
  matrix: Matrix;
  /** Seconds since it started to crumble, or -1. */
  crumble: number;
  appear: number;
}

/**
 * The overlaid bridges. They are sheared rather than rotated, so both ends stay vertical and
 * meet the ledges cleanly at any angle. Nothing here knows which bridges are real until
 * `reveal` is called.
 */
export class Bridges {
  readonly view = new Container();
  private readonly trusses: Truss[];
  private readonly labels = new Container();
  private readonly pointer = part('arrow');
  private readonly beam = new Graphics();
  private readonly beamHolder = new Container();
  private time = 0;

  constructor(bridges: Bridge[], instant: boolean) {
    this.trusses = bridges.map((bridge, i) =>
      this.build(bridge, instant ? 1 : -i * 0.025),
    );
    this.view.addChild(...this.trusses.map((t) => t.view));
    this.beamHolder.addChild(this.beam, this.pointer);
    this.beamHolder.visible = false;
    this.view.addChild(this.beamHolder, this.labels);
  }

  private build(bridge: Bridge, appear: number): Truss {
    const length = bridge.x2 - bridge.x1;
    const slope = (bridge.y2 - bridge.y1) / length;
    // Steep trusses look thin when sheared, so make them a little deeper.
    const depth = 0.88 * Math.sqrt(1 + slope * slope * 0.75);
    const view = new Container();
    const matrix = new Matrix(1, slope, 0, depth, bridge.x1, bridge.y1);
    view.setFromMatrix(matrix);

    const glow = part('glow');
    glow.tint = 0x2f9be6;
    glow.blendMode = 'add';
    glow.position.set(length / 2, DEPTH / 2);
    glow.width = length * 1.35;
    glow.height = 92;
    glow.alpha = 0.5;
    view.addChild(glow);

    const count = Math.max(3, Math.round(length / BAY));
    const bays = Array.from({ length: count }, (_, i) => {
      const bay = part('truss', 0, 1);
      bay.width = length / count + 0.4;
      bay.position.x = (i * length) / count;
      view.addChild(bay);
      return bay;
    });
    const left = part('trussCap', 1, 1);
    const right = part('trussCap', 6, 1);
    right.position.x = length;
    const cracks = new Graphics();
    view.addChild(left, right, cracks);
    return {
      bridge,
      view,
      bays,
      caps: [left, right],
      glow,
      cracks,
      matrix,
      crumble: -1,
      appear,
    };
  }

  /** Points at the bridge the player will take at the next ledge. */
  select(index: number, facing: number, color: number) {
    const truss = this.trusses[index];
    this.beamHolder.visible = truss !== undefined && truss.view.visible;
    if (!this.beamHolder.visible) return;
    const { bridge, matrix } = truss;
    const length = bridge.x2 - bridge.x1;
    this.beamHolder.setFromMatrix(matrix);
    const reach = Math.min(64, length * 0.5);
    const from = facing > 0 ? 0 : length;
    this.beam.clear();
    for (const [width, alpha] of [
      [13, 0.16],
      [7, 0.35],
      [3, 1],
    ]) {
      this.beam
        .moveTo(from, 3)
        .lineTo(from + facing * reach, 3)
        .stroke({ width, color, alpha, cap: 'round' });
    }
    this.pointer.tint = color;
    this.pointer.position.set(
      from + facing * (reach + 13 + Math.sin(this.time * 9) * 4),
      3,
    );
    this.pointer.scale.x = Math.abs(this.pointer.scale.x) * facing;
  }

  hideSelection() {
    this.beamHolder.visible = false;
  }

  crumble(index: number) {
    const truss = this.trusses[index];
    if (!truss || truss.crumble >= 0) return;
    truss.crumble = 0;
    const length = truss.bridge.x2 - truss.bridge.x1;
    for (let i = 0; i < 7; i++) {
      let x = ((i + 0.5) / 7) * length;
      let y = 0;
      truss.cracks.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += (Math.random() - 0.5) * 11;
        y += DEPTH / 4;
        truss.cracks.lineTo(x, y);
      }
    }
    truss.cracks.stroke({ width: 1.8, color: 0x062a4a, alpha: 0.95 });
  }

  shatter(index: number, effects: Effects, atX: number) {
    const truss = this.trusses[index];
    if (!truss || !truss.view.visible) return;
    truss.view.visible = false;
    const { bridge, bays, matrix } = truss;
    const slope = (bridge.y2 - bridge.y1) / (bridge.x2 - bridge.x1);
    for (const bay of bays) {
      const x = matrix.tx + bay.x + BAY / 2;
      const y = matrix.ty + slope * bay.x + DEPTH / 2;
      const push = (x - atX) * 1.1;
      const debris = part('truss');
      debris.position.set(x, y);
      debris.rotation = Math.atan(slope);
      effects.add(debris, {
        vx: push + (Math.random() - 0.5) * 60,
        vy: -30 - Math.random() * 120 + Math.abs(push) * 0.3,
        spin: (Math.random() - 0.5) * 7,
        gravity: 900,
        life: 1.1,
        grow: -0.35,
        alpha: 1,
      });
      effects.burst(x, y, {
        sprites: ['shardA', 'shardB', 'shardC'],
        count: 5,
        spread: 20,
        speed: 190,
        up: 90,
        gravity: 760,
        life: 0.95,
        scale: 0.95,
      });
    }
    const y = bridge.y1 + slope * (atX - bridge.x1);
    effects.flash(atX, y, ICE_BRIGHT, 2.6);
    effects.burst(atX, y, {
      sprites: ['sparkle'],
      count: 12,
      speed: 260,
      life: 0.5,
      scale: 0.6,
      tint: ICE,
      glow: true,
    });
  }

  /** A rival fell here. For the player the bridge still stands, which is a useful hint. */
  shatterGhost(index: number, effects: Effects, atX: number, color: number) {
    const truss = this.trusses[index];
    if (!truss) return;
    const { bridge } = truss;
    const slope = (bridge.y2 - bridge.y1) / (bridge.x2 - bridge.x1);
    const y = bridge.y1 + slope * (atX - bridge.x1);
    effects.flash(atX, y, color, 1.3);
    effects.burst(atX, y + 8, {
      sprites: ['shardA', 'shardB', 'shardC'],
      count: 14,
      spread: 34,
      speed: 160,
      up: 60,
      gravity: 700,
      life: 0.9,
      scale: 0.75,
      tint: color,
    });
  }

  /** End of round: real bridges turn gold, fakes turn red and name whoever drew them. */
  reveal(truth: Truth[], names: { name: string; color: number }[]) {
    this.hideSelection();
    truth.forEach(({ real, owners }, i) => {
      const { view, bays, caps, glow, bridge, cracks } = this.trusses[i];
      view.visible = true;
      cracks.clear();
      view.alpha = real ? 1 : 0.8;
      const suffix = real ? 'Real' : 'Fake';
      for (const bay of bays) bay.texture = texture(`truss${suffix}`);
      for (const cap of caps) cap.texture = texture(`trussCap${suffix}`);
      glow.tint = real ? 0xffa91f : 0xc21f38;
      glow.alpha = real ? 1 : 0.45;
      if (real) return;
      const owner = names.filter((_, seat) => owners & (1 << seat));
      const label = new Text({
        text: owner.map((o) => o.name).join(' + '),
        style: {
          fontFamily: 'Lilita One',
          fontSize: 15,
          fill: cssColor(owner[0]?.color ?? 0xffffff),
          stroke: { color: 0x06122b, width: 5, join: 'round' },
        },
        resolution: 3,
      });
      label.anchor.set(0.5);
      label.position.set(
        (bridge.x1 + bridge.x2) / 2,
        (bridge.y1 + bridge.y2) / 2 + 12,
      );
      this.labels.addChild(label);
    });
  }

  update(dt: number) {
    this.time += dt;
    for (const truss of this.trusses) {
      if (truss.appear < 1) {
        truss.appear += dt * 2.6;
        const t = Math.min(1, Math.max(0, truss.appear));
        truss.view.alpha = t;
        truss.glow.alpha = 0.5 + (1 - t) * 1.2;
      }
      if (truss.crumble >= 0 && truss.view.visible) {
        truss.crumble += dt;
        const m = truss.matrix;
        truss.view.position.set(
          m.tx + (Math.random() - 0.5) * 5,
          m.ty + (Math.random() - 0.5) * 5,
        );
      }
    }
  }
}
