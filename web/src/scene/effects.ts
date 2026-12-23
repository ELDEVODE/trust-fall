import { Container, type Sprite } from 'pixi.js';

import { part } from './atlas';

interface Particle {
  sprite: Sprite;
  vx: number;
  vy: number;
  spin: number;
  gravity: number;
  life: number;
  age: number;
  grow: number;
  alpha: number;
}

interface Burst {
  sprites: string[];
  count: number;
  /** Pixels of random offset around the origin. */
  spread?: number;
  speed: number;
  up?: number;
  gravity?: number;
  life: number;
  scale: number;
  grow?: number;
  tint?: number;
  alpha?: number;
  glow?: boolean;
}

/** Short-lived sprites: shards, dust, sparks. */
export class Effects {
  readonly view = new Container();
  private particles: Particle[] = [];
  private shake = 0;

  burst(x: number, y: number, options: Burst) {
    for (let i = 0; i < options.count; i++) {
      const sprite = part(options.sprites[i % options.sprites.length]);
      const angle = Math.random() * Math.PI * 2;
      const speed = options.speed * (0.35 + Math.random() * 0.65);
      const spread = options.spread ?? 0;
      sprite.position.set(
        x + (Math.random() - 0.5) * spread,
        y + (Math.random() - 0.5) * spread,
      );
      sprite.scale.set(
        sprite.scale.x * options.scale * (0.6 + Math.random() * 0.7),
      );
      sprite.rotation = angle;
      if (options.tint !== undefined) sprite.tint = options.tint;
      if (options.glow) sprite.blendMode = 'add';
      this.add(sprite, {
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (options.up ?? 0),
        spin: (Math.random() - 0.5) * 9,
        gravity: options.gravity ?? 0,
        life: options.life * (0.7 + Math.random() * 0.5),
        grow: options.grow ?? 0,
        alpha: options.alpha ?? 1,
      });
    }
  }

  add(sprite: Sprite, motion: Omit<Particle, 'sprite' | 'age'>) {
    this.view.addChild(sprite);
    this.particles.push({ sprite, age: 0, ...motion });
  }

  /** A single flash of light. */
  flash(x: number, y: number, tint: number, scale: number, life = 0.35) {
    const sprite = part('glow');
    sprite.position.set(x, y);
    sprite.scale.set(sprite.scale.x * scale);
    sprite.tint = tint;
    sprite.blendMode = 'add';
    this.add(sprite, {
      vx: 0,
      vy: 0,
      spin: 0,
      gravity: 0,
      life,
      grow: 1.2,
      alpha: 1,
    });
  }

  rumble(amount: number) {
    this.shake = Math.max(this.shake, amount);
  }

  shakeOffset(): [number, number] {
    return [
      (Math.random() - 0.5) * this.shake,
      (Math.random() - 0.5) * this.shake,
    ];
  }

  update(dt: number) {
    this.shake *= Math.exp(-dt * 9);
    if (this.shake < 0.2) this.shake = 0;
    this.particles = this.particles.filter((p) => {
      p.age += dt;
      if (p.age >= p.life) {
        p.sprite.destroy();
        return false;
      }
      p.vy += p.gravity * dt;
      p.sprite.x += p.vx * dt;
      p.sprite.y += p.vy * dt;
      p.sprite.rotation += p.spin * dt;
      const scale = 1 + p.grow * dt;
      p.sprite.scale.set(p.sprite.scale.x * scale, p.sprite.scale.y * scale);
      p.sprite.alpha = p.alpha * Math.min(1, 2 * (1 - p.age / p.life));
      return true;
    });
  }
}
