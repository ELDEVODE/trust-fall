import { Input } from '../sim';

const KEYS: Record<string, number> = {
  ArrowLeft: Input.left,
  KeyA: Input.left,
  ArrowRight: Input.right,
  KeyD: Input.right,
  ArrowUp: Input.up,
  KeyW: Input.up,
  ArrowDown: Input.down,
  KeyS: Input.down,
  Space: Input.jump,
};

/** Merges keyboard and touch buttons into the sim's one-byte input. */
class Controls {
  private readonly held = new Map<string, number>();
  /** Buttons tapped and released between two frames still count once. */
  private tapped = 0;
  active = false;

  constructor() {
    window.addEventListener('keydown', (event) => {
      const button = KEYS[event.code];
      if (!this.active || button === undefined) return;
      event.preventDefault();
      if (!event.repeat) this.press(event.code, button);
    });
    window.addEventListener('keyup', (event) => this.release(event.code));
    window.addEventListener('blur', () => this.clear());
  }

  press(source: string, button: number) {
    this.held.set(source, button);
    this.tapped |= button;
  }

  release(source: string) {
    this.held.delete(source);
  }

  clear() {
    this.held.clear();
    this.tapped = 0;
  }

  read(): number {
    let input = this.tapped;
    this.tapped = 0;
    if (!this.active) return 0;
    for (const button of this.held.values()) input |= button;
    return input;
  }
}

export const controls = new Controls();
