import { parts } from '../../art/parts';
import { cssColor, shade } from '../scene/palette';

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

export const Check = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect
      x="2"
      y="2"
      width="20"
      height="20"
      rx="6"
      fill="#12402f"
      stroke="#5fe38c"
      strokeWidth="2"
    />
    <path
      d="M7 12.5L10.7 16L17 8.5"
      {...stroke}
      stroke="#5fe38c"
      strokeWidth="3"
    />
  </svg>
);

export const Cross = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect
      x="2"
      y="2"
      width="20"
      height="20"
      rx="6"
      fill="#4a1722"
      stroke="#ff5a6a"
      strokeWidth="2"
    />
    <path
      d="M8 8L16 16M16 8L8 16"
      {...stroke}
      stroke="#ff98a3"
      strokeWidth="3"
    />
  </svg>
);

export const Spinner = () => (
  <svg className="spinner" viewBox="0 0 24 24" aria-hidden="true">
    <path
      d="M12 1.5L14.8 8.7L22.5 9.2L16.6 14.1L18.5 21.6L12 17.5L5.5 21.6L7.4 14.1L1.5 9.2L9.2 8.7Z"
      fill="#8fe3ff"
    />
  </svg>
);

export const Offline = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="9" {...stroke} stroke="#7f9cc2" />
    <path d="M6 18L18 6" {...stroke} stroke="#7f9cc2" />
  </svg>
);

export const Lock = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7.5 11V8A4.5 4.5 0 0 1 16.5 8V11" {...stroke} stroke="#e6faff" />
    <rect
      x="4.5"
      y="10.5"
      width="15"
      height="11"
      rx="3"
      fill="#5fe38c"
      stroke="#0b2a1a"
      strokeWidth="1.5"
    />
  </svg>
);

export const Sound = ({ muted }: { muted: boolean }) => (
  <svg viewBox="0 0 24 24" width="24" aria-hidden="true">
    <path d="M4 9.5H7.5L12 5.5V18.5L7.5 14.5H4Z" fill="currentColor" />
    {muted ? (
      <path d="M16 9.5L21 14.5M21 9.5L16 14.5" {...stroke} />
    ) : (
      <path d="M15.5 9Q17.5 12 15.5 15M18.5 6.5Q22 12 18.5 17.5" {...stroke} />
    )}
  </svg>
);

export const Arrow = ({ turn = 0 }: { turn?: number }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" style={{ rotate: `${turn}deg` }}>
    <path d="M5 12H18M12.5 6L18.5 12L12.5 18" {...stroke} strokeWidth="3.4" />
  </svg>
);

/** The runner's head and scarf, built from the same parts as the in-game sprite. */
export function Avatar({ color, size = 44 }: { color: number; size?: number }) {
  const eye = parts.eye.svg;
  return (
    <svg
      viewBox="-3 -2 52 52"
      width={size}
      height={size}
      aria-hidden="true"
      style={{ flex: 'none' }}
    >
      <path
        d="M12 37Q0 34 -1 45Q8 42 15 44Z"
        fill={cssColor(shade(color, 0.75))}
        stroke={cssColor(shade(color, 0.3))}
        strokeWidth="1.6"
      />
      <g dangerouslySetInnerHTML={{ __html: parts.head.svg }} />
      <g
        transform="translate(19 13)"
        dangerouslySetInnerHTML={{ __html: eye }}
      />
      <g
        transform="translate(30 13.5) scale(.92)"
        dangerouslySetInnerHTML={{ __html: eye }}
      />
      <path
        d="M7 34Q23 42 38 33L39.5 40Q23 49 7 41Z"
        fill={cssColor(color)}
        stroke={cssColor(shade(color, 0.3))}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}
