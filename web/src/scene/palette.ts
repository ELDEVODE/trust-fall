export const ICE = 0x8fe3ff;
export const ICE_BRIGHT = 0xe6faff;
export const GOLD = 0xffcf4a;
export const GOLD_BRIGHT = 0xfff3c4;
export const FAKE_RED = 0xff5a6a;

/** Scarf colours by seat: red, cyan, yellow, pink, green, violet. */
export const SCARVES = [
  0xff4d57, 0x2fd0f7, 0xffd034, 0xff72c0, 0x5fe38c, 0xa58bff,
];

export function cssColor(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

export function shade(color: number, factor: number): number {
  const channel = (shift: number) =>
    Math.min(255, Math.round(((color >> shift) & 255) * factor)) << shift;
  return channel(16) | channel(8) | channel(0);
}
