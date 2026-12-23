import { matchMedia } from './media';

const star = (x: number, y: number, r = 9) => {
  const points = Array.from({ length: 10 }, (_, i) => {
    const radius = i % 2 ? r * 0.48 : r;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    return `${(x + Math.cos(a) * radius).toFixed(1)},${(y + Math.sin(a) * radius).toFixed(1)}`;
  });
  return (
    <polygon
      key={`${x}-${y}`}
      points={points.join(' ')}
      fill="#a9e2ff"
      stroke="#4aa9ea"
      strokeWidth="2"
      strokeLinejoin="round"
    />
  );
};

const STARS = [
  [24, 78],
  [68, 44],
  [72, 96],
  [116, 70],
  [122, 24],
  [176, 40],
] as const;

const line = (a: number, b: number, color: string, extra = {}) => (
  <line
    x1={STARS[a][0]}
    y1={STARS[a][1]}
    x2={STARS[b][0]}
    y2={STARS[b][1]}
    stroke={color}
    strokeWidth="5"
    strokeLinecap="round"
    {...extra}
  />
);

const Sky = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 200 120" aria-hidden="true">
    {children}
    {STARS.map(([x, y]) => star(x, y))}
  </svg>
);

const CARDS = [
  {
    title: '1. Remember',
    text: 'The real path glows gold for four seconds. Only those bridges are safe.',
    art: (
      <Sky>
        {line(0, 1, '#ffcf4a')}
        {line(1, 3, '#ffcf4a')}
        {line(3, 5, '#ffcf4a')}
      </Sky>
    ),
  },
  {
    title: '2. Redraw, and lie',
    text: 'Draw up to 8 bridges. Each real one is +1. Each rival who falls for a fake is +2.',
    art: (
      <Sky>
        {line(0, 1, '#8fe3ff')}
        {line(1, 3, '#8fe3ff')}
        {line(3, 4, '#ff7f8c', { strokeDasharray: '7 8' })}
        {line(0, 2, '#ff7f8c', { strokeDasharray: '7 8' })}
      </Sky>
    ),
  },
  {
    title: '3. Run',
    text: 'Everyone’s bridges look the same. Real ones hold. Fakes drop you back at the start.',
    art: (
      <Sky>
        {line(0, 1, '#8fe3ff')}
        {line(0, 2, '#8fe3ff')}
        {line(1, 3, '#8fe3ff')}
        {line(3, 5, '#8fe3ff')}
        {line(3, 4, '#8fe3ff')}
        <circle
          cx="92"
          cy="47"
          r="8"
          fill="#8c6145"
          stroke="#24150d"
          strokeWidth="2"
        />
        <path
          d="M86 52Q72 46 64 54"
          stroke="#2fd0f7"
          strokeWidth="4"
          fill="none"
          strokeLinecap="round"
        />
        <circle cx="90" cy="46" r="1.8" fill="#4df07c" />
        <circle cx="95" cy="46" r="1.8" fill="#4df07c" />
      </Sky>
    ),
  },
];

/** How to play. Shown while Stellar draws the first sky, so the wait is useful. */
export function Briefing({ children }: { children: React.ReactNode }) {
  const touch = matchMedia('(pointer: coarse)');
  return (
    <div className="screen briefing">
      <h2>How it works</h2>
      <div className="cards">
        {CARDS.map(({ title, text, art }) => (
          <section className="panel card" key={title}>
            {art}
            <h3>{title}</h3>
            <p>{text}</p>
          </section>
        ))}
      </div>
      {!touch && <Keys />}
      <div className="loading" role="status">
        {children}
      </div>
    </div>
  );
}

export function Keys() {
  return (
    <div className="keys">
      <span>
        <kbd>&larr;</kbd>
        <kbd>&rarr;</kbd> run
      </span>
      <span>
        <kbd>&uarr;</kbd>
        <kbd>&darr;</kbd> pick a bridge at a fork
      </span>
      <span>
        <kbd>Space</kbd> jump
      </span>
    </div>
  );
}
