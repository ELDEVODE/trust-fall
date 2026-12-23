// Every sprite in the game, drawn as SVG. `bun run build:art` packs them into one atlas.
// Sizes are world pixels; the packer renders them at 3x.

export interface Part {
  w: number;
  h: number;
  svg: string;
}

const ROCK_LINE = '#24150d';
const line = (width = 1.6) =>
  `stroke="${ROCK_LINE}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"`;

function starPath(cx: number, cy: number, outer: number, inner: number) {
  const points = Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    return `${(cx + Math.cos(a) * r).toFixed(2)},${(cy + Math.sin(a) * r).toFixed(2)}`;
  });
  return `M${points.join('L')}Z`;
}

/** Each facet runs from the star's centre to one arm, lit from the upper left. */
function starFacets(cx: number, cy: number, outer: number, inner: number) {
  let out = '';
  for (let i = 0; i < 5; i++) {
    const at = (step: number, r: number) => {
      const a = -Math.PI / 2 + (step * Math.PI) / 5;
      return `${(cx + Math.cos(a) * r).toFixed(2)} ${(cy + Math.sin(a) * r).toFixed(2)}`;
    };
    const tip = at(i * 2, outer);
    out += `<path d="M${cx} ${cy}L${tip}L${at(i * 2 + 1, inner)}Z" fill="#2f93d6" opacity=".34"/>`;
    out += `<path d="M${cx} ${cy}L${tip}L${at(i * 2 - 1, inner)}Z" fill="#ffffff" opacity=".3"/>`;
  }
  return out;
}

function spiral(turns: number, rx: number, ry: number, phase: number) {
  let d = '';
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const a = phase + t * turns * Math.PI * 2;
    const x = (rx * t * Math.cos(a)).toFixed(2);
    const y = (ry * t * Math.sin(a)).toFixed(2);
    d += `${i === 0 ? 'M' : 'L'}${x} ${y}`;
  }
  return d;
}

/** One bridge bay and its end cap. Real and fake versions only exist for the reveal. */
function trussIn(
  suffix: string,
  [edge, brace, shade, body, shine]: string[],
): Record<string, Part> {
  return {
    [`truss${suffix}`]: {
      // Bays repeat edge to edge, so nothing may touch the left or right border unevenly.
      w: 24,
      h: 24,
      svg: `
      <path d="M0 5L24 19M0 19L24 5" stroke="${edge}" stroke-width="5.2"/>
      <path d="M0 5L24 19M0 19L24 5" stroke="${brace}" stroke-width="2.7"/>
      <rect x="-1" y=".6" width="26" height="6" fill="${edge}"/>
      <rect x="-1" y="1.5" width="26" height="4.2" fill="${body}"/>
      <rect x="-1" y="1.7" width="26" height="1.5" fill="${shine}"/>
      <rect x="-1" y="17.2" width="26" height="6" fill="${edge}"/>
      <rect x="-1" y="18.1" width="26" height="4.2" fill="${shade}"/>
      <rect x="-1" y="18.3" width="26" height="1.3" fill="${body}"/>`,
    },
    [`trussCap${suffix}`]: {
      w: 7,
      h: 24,
      svg: `
      <rect x=".8" y=".6" width="5.4" height="22.6" rx="1.5" fill="${body}" stroke="${edge}" stroke-width="1.2"/>
      <rect x="1.9" y="1.8" width="1.5" height="20" rx=".7" fill="${shine}"/>`,
    },
  };
}

export const parts: Record<string, Part> = {
  star: {
    w: 100,
    h: 100,
    svg: `
      <defs>
        <radialGradient id="body" cx=".42" cy=".36" r=".72">
          <stop offset="0" stop-color="#e9fbff"/>
          <stop offset=".45" stop-color="#9fdcff"/>
          <stop offset="1" stop-color="#4aa9ea"/>
        </radialGradient>
        <clipPath id="clip"><path d="${starPath(50, 52, 42, 20)}"/></clipPath>
      </defs>
      <path d="${starPath(50, 52, 42, 20)}" fill="url(#body)" stroke="#5cc4ff" stroke-width="9" stroke-linejoin="round"/>
      <g clip-path="url(#clip)">${starFacets(50, 52, 42, 20)}</g>
      <path d="${starPath(50, 52, 42, 20)}" fill="none" stroke="#d9f6ff" stroke-width="4" stroke-linejoin="round"/>
      <path d="M36 44Q42 34 50 32" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" opacity=".9"/>`,
  },
  ledge: {
    w: 100,
    h: 20,
    svg: `
      <defs><linearGradient id="slab" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#eef2f6"/><stop offset=".28" stop-color="#c3ccd6"/>
        <stop offset="1" stop-color="#8592a1"/></linearGradient></defs>
      <path d="M7 1.6H36L38 3V15L35 16.6H8L6 14.6V3.4Z" fill="url(#slab)" stroke="#3c4858" stroke-width="1.7" stroke-linejoin="round"/>
      <path d="M39.5 1.6H70L71 3.4V14L69 16.6H40L38.4 15V3Z" fill="url(#slab)" stroke="#3c4858" stroke-width="1.7" stroke-linejoin="round"/>
      <path d="M72.5 1.6H92L94 3.6V14.4L91.6 16.6H72.6L71.2 14.8V3Z" fill="url(#slab)" stroke="#3c4858" stroke-width="1.7" stroke-linejoin="round"/>
      <path d="M8 3.6H35M41 3.6H69M74 3.6H91" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".85"/>
      <path d="M22 16L24.5 11.500L22.5 9.500M58 4L56 7.500L58.5 9.500M84 16L82.5 12" fill="none" stroke="#5f6d7d" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  ...trussIn('', ['#1d6fa6', '#8fe0ff', '#74cdf5', '#a9ebff', '#f2fdff']),
  ...trussIn('Real', ['#9a5f0a', '#ffd257', '#f7b52c', '#ffdc72', '#fff6cf']),
  ...trussIn('Fake', ['#6b1426', '#ff7281', '#e0485b', '#ff8c98', '#ffd3d8']),
  glow: {
    w: 128,
    h: 128,
    svg: `
      <defs><radialGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity=".95"/>
        <stop offset=".18" stop-color="#fff" stop-opacity=".55"/><stop offset=".42" stop-color="#fff" stop-opacity=".2"/>
        <stop offset=".7" stop-color="#fff" stop-opacity=".055"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
      <circle cx="64" cy="64" r="64" fill="url(#g)"/>`,
  },
  sparkle: {
    w: 32,
    h: 32,
    svg: `<path d="M16 0Q17 14 32 16Q17 18 16 32Q15 18 0 16Q15 14 16 0Z" fill="#fff"/>`,
  },
  dot: { w: 8, h: 8, svg: `<circle cx="4" cy="4" r="3.4" fill="#fff"/>` },
  puff: {
    w: 24,
    h: 24,
    svg: `<circle cx="12" cy="12" r="11" fill="#fff" opacity=".55"/><circle cx="10" cy="10" r="7" fill="#fff" opacity=".5"/>`,
  },
  shardA: {
    w: 20,
    h: 20,
    svg: `<path d="M3 9L10 1.500L18 7L13 18L6 16Z" fill="#8fe0ff" stroke="#eafbff" stroke-width="1.3" stroke-linejoin="round"/><path d="M3 9L10 1.500L11 10Z" fill="#fff" opacity=".6"/><path d="M11 10L18 7L13 18Z" fill="#2f93d6" opacity=".45"/>`,
  },
  shardB: {
    w: 20,
    h: 20,
    svg: `<path d="M9 1.500L17 14L4 18Z" fill="#a9ebff" stroke="#eafbff" stroke-width="1.3" stroke-linejoin="round"/><path d="M9 1.500L10 12L4 18Z" fill="#3fa6e4" opacity=".5"/>`,
  },
  shardC: {
    w: 26,
    h: 12,
    svg: `<path d="M1.5 5L16 1.500L24.5 6L9 10.500Z" fill="#74cdf5" stroke="#eafbff" stroke-width="1.2" stroke-linejoin="round"/><path d="M1.5 5L16 1.500L14 6Z" fill="#fff" opacity=".65"/>`,
  },
  sign: {
    w: 64,
    h: 62,
    svg: `
      <path d="M28 24L35 24L36 61L29 61Z" fill="#8a5a30" stroke="${ROCK_LINE}" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M30 2.500L34 1L35 9L29 9Z" fill="#8a5a30" stroke="${ROCK_LINE}" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M2.5 12L58 5.500L61.5 9L60 29L5 35L2 31Z" fill="#c98b4e" stroke="${ROCK_LINE}" stroke-width="2" stroke-linejoin="round"/>
      <path d="M4 13.500L58 7" stroke="#eab97f" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M6 24L20 22.500M44 26L58 24.500M8 31L30 28.5" stroke="#9c6632" stroke-width="1.3" stroke-linecap="round"/>
      <circle cx="6.5" cy="16.5" r="1.2" fill="${ROCK_LINE}"/><circle cx="57" cy="11" r="1.2" fill="${ROCK_LINE}"/>
      <g transform="translate(31.5 20) rotate(-6.5)" fill="none" stroke="#3a2110" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round">
        <path d="M-16.5 -4Q-22 -6 -22 -2.500Q-22 0 -19 .3Q-16.5 .8 -16.7 3Q-17.5 6 -22.3 4"/>
        <path d="M-13.5 -4.700H-6.500M-10 -4.700V5"/><path d="M-4.5 5L-1 -4.700L2.5 5M-3.3 2H1.3"/>
        <path d="M6 5V-4.500H9Q12.3 -4.3 12 -1.700Q11.7 .7 9 .7H6M9.5 .9L12.6 5"/>
        <path d="M15 -4.700H22M18.5 -4.700V5"/>
      </g>`,
  },
  portalBase: {
    w: 76,
    h: 20,
    svg: `
      <defs><linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe89a"/>
        <stop offset=".45" stop-color="#f1b52e"/><stop offset="1" stop-color="#a86a10"/></linearGradient></defs>
      <path d="M13 9.500L18 1.500H58L63 9.500Z" fill="url(#gold)" stroke="#5e3a06" stroke-width="1.7" stroke-linejoin="round"/>
      <path d="M3 18.500L8 9.500H68L73 18.500Z" fill="url(#gold)" stroke="#5e3a06" stroke-width="1.7" stroke-linejoin="round"/>
      <path d="M20 3.800H56M10.5 12H65" stroke="#fff6cf" stroke-width="1.5" stroke-linecap="round" opacity=".9"/>`,
  },
  portalDisc: {
    w: 76,
    h: 100,
    svg: `
      <defs><radialGradient id="disc"><stop offset="0" stop-color="#fffbe0"/><stop offset=".3" stop-color="#ffdf70"/>
        <stop offset=".72" stop-color="#d98d16"/><stop offset="1" stop-color="#8a4f08"/></radialGradient></defs>
      <ellipse cx="38" cy="50" rx="30" ry="42" fill="url(#disc)" stroke="#fff0ae" stroke-width="3.5"/>
      <ellipse cx="38" cy="50" rx="33.5" ry="45.5" fill="none" stroke="#f3b22c" stroke-width="3"/>`,
  },
  portalSwirl: {
    w: 92,
    h: 92,
    svg: `
      <g transform="translate(46 46)" fill="none" stroke-linecap="round">
        ${[0, 1, 2].map((i) => `<path d="${spiral(1.15, 40, 40, (i * Math.PI * 2) / 3)}" stroke="#8a4f08" stroke-width="6" opacity=".45"/><path d="${spiral(1.15, 40, 40, (i * Math.PI * 2) / 3)}" stroke="${i === 0 ? '#fffbe0' : '#ffe28a'}" stroke-width="${i === 0 ? 4 : 3}"/>`).join('')}
        <circle r="6" fill="#fffef2" stroke="none"/>
      </g>`,
  },
  head: {
    w: 44,
    h: 40,
    svg: `
      <path d="M9 7L20 2L32 4L41 13L42 25L35 35L22 38L9 34L2 23L3 13Z" fill="#7b5339" ${line(2.2)}/>
      <path d="M9 7L20 2L32 4L27 12L13 14L3 13Z" fill="#a87a57"/>
      <path d="M13 14L27 12L32 24L22 30L10 25Z" fill="#8c6145"/>
      <path d="M32 4L41 13L42 25L32 24L27 12Z" fill="#6d4731"/>
      <path d="M10 25L22 30L32 24L35 35L22 38L9 34Z" fill="#5b3a27"/>
      <path d="M9 7L20 2L32 4L41 13L42 25L35 35L22 38L9 34L2 23L3 13Z" fill="none" ${line(2.2)}/>
      <path d="M8 9.500L19 4.6" stroke="#d2a37c" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="8" cy="19" r="1.7" fill="#59c96e"/><circle cx="13" cy="31" r="1.3" fill="#59c96e"/><circle cx="24" cy="7" r="1.4" fill="#59c96e"/>`,
  },
  eye: {
    w: 14,
    h: 14,
    svg: `<circle cx="7" cy="7" r="5.9" fill="#143a1f"/><circle cx="7" cy="7" r="4.6" fill="#4df07c"/><circle cx="7.3" cy="7.3" r="2.3" fill="#0d3318"/><circle cx="5.4" cy="5.2" r="1.5" fill="#eafff0"/>`,
  },
  torso: {
    w: 30,
    h: 28,
    svg: `
      <path d="M6 5L15 2L25 5L28 14L23 24L13 26L4 21L2 12Z" fill="#6d4731" ${line(2)}/>
      <path d="M6 5L15 2L18 11L9 15L2 12Z" fill="#8c6145"/><path d="M9 15L18 11L23 24L13 26L4 21Z" fill="#5b3a27"/>
      <path d="M6 5L15 2L25 5L28 14L23 24L13 26L4 21L2 12Z" fill="none" ${line(2)}/>
      <circle cx="20" cy="16" r="1.5" fill="#59c96e"/><circle cx="10" cy="20" r="1.2" fill="#59c96e"/>`,
  },
  upperArm: {
    w: 9,
    h: 15,
    svg: `<path d="M2 1.500L7 1.500L7.8 12L5 13.700L1.5 12Z" fill="#7b5339" ${line()}/><path d="M3 3V10.5" stroke="#a87a57" stroke-width="1.3" stroke-linecap="round"/>`,
  },
  foreArm: {
    w: 12,
    h: 18,
    svg: `<path d="M4 1.500L8 1.500L8.3 9L3.7 9Z" fill="#6d4731" ${line()}/><path d="M2.5 9.500L6 7.500L10 9.500L10.5 14L7 16.500L2.5 15L1.5 12Z" fill="#8c6145" ${line()}/><path d="M4 10.500L6.5 9.3" stroke="#c0916c" stroke-width="1.2" stroke-linecap="round"/>`,
  },
  thigh: {
    w: 11,
    h: 16,
    svg: `<path d="M2 1.500L9 1.500L9 12L6 14.500L2.3 12.500Z" fill="#6d4731" ${line()}/><path d="M3.6 3.500V11" stroke="#8c6145" stroke-width="1.6" stroke-linecap="round"/>`,
  },
  shin: {
    w: 18,
    h: 19,
    svg: `<path d="M4 1.500L9 1.500L9.5 11L4 11Z" fill="#7b5339" ${line()}/><path d="M3 11L9.5 10L15.5 13L16.5 17L3 17.300Z" fill="#8c6145" ${line()}/><path d="M4.6 12.700L9.5 12" stroke="#c0916c" stroke-width="1.2" stroke-linecap="round"/>`,
  },
  knot: {
    // White so the scarf colour can be tinted in.
    w: 36,
    h: 16,
    svg: `<path d="M3 4.500Q18 11 33 3.500L34 9.500Q19 17 3 11Z" fill="#fff" stroke="#00000088" stroke-width="1.8" stroke-linejoin="round"/><path d="M6 10Q18 15 31 9" fill="none" stroke="#000" stroke-opacity=".22" stroke-width="2.2" stroke-linecap="round"/><path d="M4 4L10 3L10.5 12L3.5 13Z" fill="#fff" stroke="#00000088" stroke-width="1.6" stroke-linejoin="round"/>`,
  },
  arrow: {
    w: 24,
    h: 24,
    svg: `<path d="M4 4L20 12L4 20L9 12Z" fill="#fff" stroke="#06122b" stroke-width="1.8" stroke-linejoin="round"/>`,
  },
};
