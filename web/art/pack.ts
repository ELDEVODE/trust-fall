// Packs art/parts.ts into public/atlas.png + atlas.json (Pixi spritesheet format).
import { writeFileSync } from 'node:fs';

import { Resvg } from '@resvg/resvg-js';

import { parts } from './parts.ts';

const SCALE = 3;
const SHEET_WIDTH = 400;
const GAP = 2;

const frames: Record<string, object> = {};
let body = '';
let x = GAP;
let y = GAP;
let rowHeight = 0;

const tallestFirst = Object.entries(parts).sort(([, a], [, b]) => b.h - a.h);
for (const [name, { w, h, svg }] of tallestFirst) {
  if (x + w + GAP > SHEET_WIDTH) {
    x = GAP;
    y += rowHeight + GAP;
    rowHeight = 0;
  }
  // Gradient ids are only unique within a part.
  const scoped = svg
    .replaceAll(/id="(\w+)"/g, `id="${name}-$1"`)
    .replaceAll(/url\(#(\w+)\)/g, `url(#${name}-$1)`);
  body += `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${scoped}</svg>`;
  frames[name] = {
    frame: { x: x * SCALE, y: y * SCALE, w: w * SCALE, h: h * SCALE },
    sourceSize: { w: w * SCALE, h: h * SCALE },
    spriteSourceSize: { x: 0, y: 0, w: w * SCALE, h: h * SCALE },
  };
  x += w + GAP;
  rowHeight = Math.max(rowHeight, h);
}

const height = y + rowHeight + GAP;
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET_WIDTH} ${height}">${body}</svg>`;
const image = new Resvg(sheet, {
  fitTo: { mode: 'width', value: SHEET_WIDTH * SCALE },
}).render();
const out = new URL('../public/', import.meta.url);
writeFileSync(new URL('atlas.png', out), image.asPng());
const size = { w: image.width, h: image.height };
writeFileSync(
  new URL('atlas.json', out),
  `${JSON.stringify({ frames, meta: { image: 'atlas.png', scale: SCALE, size } }, null, 2)}\n`,
);
console.log(`packed ${tallestFirst.length} parts into ${size.w}x${size.h}`);
