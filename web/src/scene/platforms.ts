import { Container, type Sprite } from 'pixi.js';

import type { SkyMap } from '../sim';
import { part } from './atlas';
import { GOLD } from './palette';

/** Star sprites hang this far below their ledge. Constellation lines join these centres. */
export const STAR_CENTRE = 25;

interface Platform {
  view: Container;
  star: Container;
  glow: Sprite;
  delay: number;
  phase: number;
  gold: number;
  bounce: number;
}

export class Platforms {
  readonly view = new Container();
  private readonly platforms: Platform[] = [];
  private readonly swirl = part('portalSwirl');
  private readonly portalGlow = part('glow');
  private readonly portal = new Container();
  private time = 0;
  private portalBoost = 0;

  constructor(map: SkyMap, animateIn: boolean) {
    map.stars.forEach((star, index) => {
      const view = new Container();
      view.position.set(star.x, star.y);
      const body = new Container();
      body.position.y = STAR_CENTRE;
      const glow = part('glow');
      glow.tint = 0x4fb4ff;
      glow.blendMode = 'add';
      glow.scale.set(glow.scale.x * 1.75);
      body.addChild(glow, part('star', 50, 50));
      const ledge = part('ledge', 50, 2);
      ledge.width = 94;
      view.addChild(body, ledge);
      if (index === map.start) {
        const sign = part('sign', 32, 60);
        sign.position.set(-22, 1);
        view.addChild(sign);
      }
      if (index === map.exit) {
        this.buildPortal();
        view.addChild(this.portal);
      }
      this.view.addChild(view);
      this.platforms.push({
        view,
        star: body,
        glow,
        delay: animateIn ? 0.04 * index : -10,
        phase: index * 1.7,
        gold: 0,
        bounce: 0,
      });
    });
    this.update(0);
  }

  private buildPortal() {
    this.portalGlow.tint = 0xffb52e;
    this.portalGlow.blendMode = 'add';
    this.portalGlow.position.y = -50;
    this.portalGlow.scale.set(this.portalGlow.scale.x * 1.9);
    const disc = part('portalDisc');
    const vortex = new Container();
    vortex.position.y = -50;
    // The swirl spins flat, then gets squashed into the portal's oval.
    const oval = new Container();
    oval.scale.set(0.62, 0.86);
    oval.addChild(this.swirl);
    vortex.addChild(disc, oval);
    vortex.scale.set(0.82);
    const base = part('portalBase', 38, 19);
    base.scale.set(base.scale.x * 0.92);
    this.portal.addChild(this.portalGlow, vortex, base);
  }

  /** Lights a star gold for a moment, as the constellation passes through it. */
  light(star: number) {
    this.platforms[star].gold = 1;
    this.platforms[star].bounce = 1;
  }

  bump(star: number) {
    this.platforms[star].bounce = 1;
  }

  celebrate() {
    this.portalBoost = 1;
  }

  update(dt: number) {
    this.time += dt;
    for (const p of this.platforms) {
      const t = Math.min(1, Math.max(0, (this.time - p.delay) / 0.45));
      // Overshoot, then settle.
      const grow = t === 0 ? 0 : 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
      p.view.scale.set(grow);
      p.gold = Math.max(0, p.gold - dt * 0.45);
      p.bounce = Math.max(0, p.bounce - dt * 3);
      const breathe = Math.sin(this.time * 1.3 + p.phase);
      p.star.rotation = breathe * 0.025;
      p.star.scale.set(1 + p.bounce * 0.12);
      p.glow.tint = p.gold > 0.02 ? GOLD : 0x4fb4ff;
      p.glow.alpha = 0.5 + breathe * 0.08 + Math.max(p.gold, p.bounce) * 0.4;
    }
    this.portalBoost = Math.max(0, this.portalBoost - dt * 0.7);
    this.swirl.rotation -= dt * (2.4 + this.portalBoost * 14);
    this.portalGlow.alpha =
      0.72 + Math.sin(this.time * 2.6) * 0.12 + this.portalBoost * 0.3;
  }
}
