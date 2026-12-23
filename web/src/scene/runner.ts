import { Container, Graphics, Text } from 'pixi.js';

import type { RunnerState } from '../sim';
import { part } from './atlas';
import { cssColor, shade } from './palette';

const SCALE = 1;
const HIP = -25;
const SHOULDER = -39;
/** Ground covered by one full run cycle. */
const STRIDE = 78;

type Pose = 'idle' | 'run' | 'jump' | 'fall' | 'shake' | 'cheer';

interface Limb {
  upper: Container;
  lower: Container;
}

function limb(
  upperName: string,
  upperAnchor: [number, number],
  lowerName: string,
  lowerAnchor: [number, number],
  length: number,
): Limb {
  const upper = new Container();
  const lower = new Container();
  lower.position.y = length;
  lower.addChild(part(lowerName, ...lowerAnchor));
  upper.addChild(lower, part(upperName, ...upperAnchor));
  return { upper, lower };
}

/**
 * The rock runner: separate parts posed in code from the sim state. Purely cosmetic; the sim
 * owns the position and never sees any of this.
 */
export class RunnerSprite {
  /** The scarf trails in world space, so it lives next to the body rather than inside it. */
  readonly view = new Container();
  private readonly body = new Container();
  private readonly upperBody = new Container();
  private readonly head = new Container();
  private readonly eyes = [part('eye'), part('eye')];
  private readonly legs: Limb[];
  private readonly arms: Limb[];
  private readonly scarf = new Graphics();
  /** Where the scarf streams to, eased so that turning round swings it across. */
  private wind = { x: -1, y: 1 };
  private readonly tag: Text | null = null;
  private stride = 0;
  private squash = 0;
  private squashSpeed = 0;
  private time = Math.random() * 10;
  private facing = 1;
  private poseBlend: Record<string, number> = {};
  private hidden = 0;
  private tagLift = 0;

  constructor(
    private readonly color: number,
    options: { name?: string; rival?: boolean } = {},
  ) {
    const leg = () => limb('thigh', [5.5, 2], 'shin', [6.5, 2], 11);
    const arm = () => limb('upperArm', [4.5, 2], 'foreArm', [6, 2.5], 10);
    this.legs = [leg(), leg()];
    this.arms = [arm(), arm()];

    const knot = part('knot', 18, 8);
    knot.tint = color;
    knot.position.set(0, -44);
    this.head.addChild(part('head', 22, 34), ...this.eyes);
    this.head.position.set(1, -43);
    this.eyes.forEach((eye, i) => {
      eye.position.set(3 + i * 11.5, -17);
      eye.scale.set(eye.scale.x * (i ? 0.92 : 1));
    });
    this.arms.forEach((a, i) => a.upper.position.set(i ? 8 : -7, SHOULDER));
    this.legs.forEach((l, i) => l.upper.position.set(i ? 5 : -4, HIP));
    this.upperBody.addChild(
      this.arms[0].upper,
      part('torso', 15, 25),
      this.head,
      knot,
      this.arms[1].upper,
    );
    this.upperBody.children[1].position.y = HIP + 5;
    this.body.addChild(this.legs[0].upper, this.legs[1].upper, this.upperBody);
    this.view.addChild(this.scarf, this.body);

    if (options.name) {
      this.tag = new Text({
        text: options.name,
        style: {
          fontFamily: 'Lilita One',
          fontSize: options.rival ? 13 : 15,
          fill: cssColor(color),
          stroke: { color: 0x06122b, width: 4, join: 'round' },
        },
        resolution: 3,
      });
      this.tag.anchor.set(0.5, 1);
      this.view.addChild(this.tag);
    }
    if (options.rival) {
      // Ghosts sit back a little without going transparent, which would show the joints.
      this.body.tint = 0xb9c6e6;
    }
  }

  /** Raises the name so that names of runners standing together do not overlap. */
  liftTag(lines: number, dt: number) {
    this.tagLift += (lines * 15 - this.tagLift) * Math.min(1, dt * 10);
  }

  land(speed: number) {
    this.squashSpeed = -Math.min(9, 2 + speed * 0.7);
  }

  leap() {
    this.squashSpeed = 5;
  }

  /** Stepping through the portal. */
  vanish() {
    this.hidden = Math.max(this.hidden, 0.001);
  }

  update(dt: number, state: RunnerState, x: number, y: number) {
    this.time += dt;
    this.facing = state.facing;
    const pose = this.poseFor(state);
    for (const name of ['idle', 'run', 'jump', 'fall', 'shake', 'cheer']) {
      const target = name === pose ? 1 : 0;
      const old = this.poseBlend[name] ?? target;
      this.poseBlend[name] = old + (target - old) * Math.min(1, dt * 16);
    }
    this.stride += (Math.abs(state.vx) * 60 * dt * Math.PI * 2) / STRIDE;

    // A damped spring for landing squash and take-off stretch.
    this.squashSpeed += (-this.squash * 420 - this.squashSpeed * 22) * dt;
    this.squash += this.squashSpeed * dt;

    if (this.hidden > 0) this.hidden = Math.min(1, this.hidden + dt * 2.8);
    const size = SCALE * (1 - this.hidden);
    const jitter = pose === 'shake' ? Math.sin(this.time * 90) * 1.6 : 0;
    this.body.position.set(x + jitter, y);
    this.body.scale.set(
      size * this.facing * (1 - this.squash * 0.7),
      size * (1 + this.squash),
    );
    this.body.rotation = this.hidden * 5;
    this.applyPose(state);
    this.updateScarf(dt, state, x + jitter, y, size);

    if (this.tag) {
      this.tag.position.set(x, y - 84 - this.tagLift);
      this.tag.alpha = 1 - this.hidden;
    }
  }

  private poseFor(state: RunnerState): Pose {
    if (state.exitTick > 0) return 'cheer';
    if (state.crumbling >= 0 && state.surface === 'bridge') return 'shake';
    if (state.surface === 'air') return state.vy < 2.5 ? 'jump' : 'fall';
    return Math.abs(state.vx) > 0.4 ? 'run' : 'idle';
  }

  private applyPose(state: RunnerState) {
    const w = this.poseBlend;
    const t = this.time;
    const p = this.stride;
    const mix = (values: Partial<Record<Pose, number>>) =>
      Object.entries(values).reduce(
        (sum, [name, value]) => sum + (w[name] ?? 0) * value,
        0,
      );
    this.legs.forEach((leg, i) => {
      const s = p + i * Math.PI;
      const side = i ? 1 : -1;
      const kick = Math.sin(t * 17 + i * 2.4);
      leg.upper.rotation = mix({
        idle: side * -0.06,
        run: -0.95 * Math.sin(s),
        jump: i ? -1.05 : 0.55,
        fall: side * -0.5 + kick * 0.45,
        shake: side * -0.3,
        cheer: side * -0.2,
      });
      leg.lower.rotation = mix({
        idle: 0.08,
        run: 0.18 + 1.25 * Math.max(0, Math.cos(s)),
        jump: i ? 1.35 : 0.85,
        fall: 0.5 + kick * 0.5,
        shake: 0.4,
        cheer: 0.1,
      });
    });
    this.arms.forEach((arm, i) => {
      const s = p + i * Math.PI;
      const side = i ? 1 : -1;
      const flail = Math.sin(t * 21 + i * 2);
      arm.upper.rotation = mix({
        idle: side * -0.18 + Math.sin(t * 2.2) * 0.05,
        run: 0.25 + 1.05 * Math.sin(s),
        jump: i ? -2.3 : 0.9,
        fall: side * -2.45 + flail * 0.5,
        shake: side * -1.5 + flail * 0.2,
        cheer: side * -2.6 + Math.sin(t * 12) * 0.25,
      });
      arm.lower.rotation = mix({
        idle: -0.25,
        run: -1.25 + 0.3 * Math.sin(s),
        jump: -0.6,
        fall: side * -0.35,
        shake: side * -0.4,
        cheer: side * -0.2,
      });
    });
    const breathe = Math.sin(t * 2.4);
    this.upperBody.position.y = mix({
      idle: breathe * 0.7,
      run: -Math.abs(Math.sin(p)) * 4 + 1,
      shake: 2,
      cheer: -Math.abs(Math.sin(t * 9)) * 3,
    });
    this.upperBody.rotation = mix({
      run: 0.05 + Math.min(0.17, Math.abs(state.vx) * 0.045),
      jump: -0.08,
      fall: 0.22,
      shake: -0.1,
    });
    this.head.rotation = mix({
      idle: breathe * 0.03,
      run: -0.06 + Math.sin(p * 2) * 0.04,
      jump: -0.16,
      fall: -0.3 + Math.sin(t * 14) * 0.08,
      shake: 0.18,
    });
    const scared = (w.fall ?? 0) + (w.shake ?? 0);
    const blink = t % 3.7 < 0.11 && scared < 0.4 ? 0.12 : 1;
    for (const eye of this.eyes) {
      eye.scale.y = Math.abs(eye.scale.x) * blink * (1 + scared * 0.22);
    }
  }

  /** Two ribbons that stream out behind the runner and hang down when it stands still. */
  private updateScarf(
    dt: number,
    state: RunnerState,
    x: number,
    y: number,
    size: number,
  ) {
    this.scarf.clear();
    if (size < 0.1) return;
    const ease = Math.min(1, dt * 9);
    const targetX = -state.facing * 0.55 - state.vx * 0.75;
    const targetY = state.surface === 'air' ? 0.7 - state.vy * 0.55 : 0.95;
    this.wind.x += (targetX - this.wind.x) * ease;
    this.wind.y += (targetY - this.wind.y) * ease;
    const speed = Math.hypot(this.wind.x, this.wind.y);
    const heading = Math.atan2(this.wind.y, this.wind.x);

    const neckX = x - this.facing * 9 * size;
    const neckY = y + (-44 + this.upperBody.position.y) * size;
    // The shorter, darker ribbon goes first so it sits underneath.
    for (const { joints, segment, lag, color } of [
      { joints: 6, segment: 5, lag: 1.7, color: shade(this.color, 0.7) },
      { joints: 7, segment: 6, lag: 0, color: this.color },
    ]) {
      const upper: number[] = [];
      const lower: number[] = [];
      let px = neckX;
      let py = neckY;
      for (let i = 0; i <= joints; i++) {
        const along = i / joints;
        const wave =
          Math.sin(this.time * (5 + speed * 3) - i * 0.95 + lag) *
          (0.12 + along * 0.42);
        const angle = heading + wave + (lag ? 0.16 : -0.06);
        const half = (3.1 + along * 2.4) * size;
        const nx = -Math.sin(angle) * half;
        const ny = Math.cos(angle) * half;
        upper.push(px + nx, py + ny);
        lower.unshift(px - nx, py - ny);
        px += Math.cos(angle) * segment * size;
        py += Math.sin(angle) * segment * size;
      }
      this.scarf
        .poly([...upper, ...lower])
        .fill({ color })
        .stroke({ width: 1.8, color: shade(this.color, 0.28), join: 'round' });
    }
  }
}
