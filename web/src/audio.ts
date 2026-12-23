// Every sound is synthesised, so there are no audio files to load or license.

type Wave = OscillatorType;

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let muted = false;
try {
  muted = localStorage.getItem('muted') === '1';
} catch {
  // Private windows may block storage; start with sound on.
}

export function isMuted() {
  return muted;
}

export function setMuted(value: boolean) {
  muted = value;
  if (out && ctx)
    out.gain.setTargetAtTime(value ? 0 : 0.5, ctx.currentTime, 0.02);
  try {
    localStorage.setItem('muted', value ? '1' : '0');
  } catch {
    // Not remembered, which is fine.
  }
}

/** Browsers only allow sound after a click or key press. */
export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = muted ? 0 : 0.5;
    const limiter = ctx.createDynamicsCompressor();
    out.connect(limiter).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

function tone(
  wave: Wave,
  from: number,
  to: number,
  seconds: number,
  volume: number,
  delay = 0,
) {
  if (!ctx || !out || muted) return;
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(from, start);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + seconds);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  osc.connect(gain).connect(out);
  osc.start(start);
  osc.stop(start + seconds + 0.02);
}

let noiseBuffer: AudioBuffer | null = null;

function noise(
  type: BiquadFilterType,
  from: number,
  to: number,
  seconds: number,
  volume: number,
  delay = 0,
) {
  if (!ctx || !out || muted) return;
  if (!noiseBuffer) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const start = ctx.currentTime + delay;
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = 1.2;
  filter.frequency.setValueAtTime(from, start);
  filter.frequency.exponentialRampToValueAtTime(to, start + seconds);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  source.connect(filter).connect(gain).connect(out);
  source.start(start, Math.random() * 0.4);
  source.stop(start + seconds + 0.02);
}

const chord = (notes: number[], gap: number, volume: number) =>
  notes.forEach((note, i) => {
    tone('triangle', note, note, 0.55, volume, i * gap);
    tone('sine', note * 2, note * 2, 0.4, volume * 0.35, i * gap);
  });

/** `volume` below 1 is used for rivals. */
export const sound = {
  step: () => noise('bandpass', 900, 500, 0.05, 0.09),
  jump: (volume = 1) => tone('square', 240, 520, 0.13, 0.07 * volume),
  land: (volume = 1) => {
    noise('lowpass', 500, 120, 0.1, 0.3 * volume);
    tone('sine', 150, 70, 0.1, 0.25 * volume);
  },
  aim: () => tone('triangle', 620, 760, 0.06, 0.12),
  crack: (volume = 1) => {
    for (let i = 0; i < 4; i++) {
      noise('highpass', 2600, 1800, 0.045, 0.32 * volume, i * 0.05);
    }
  },
  shatter: (volume = 1) => {
    noise('highpass', 5200, 1500, 0.5, 0.5 * volume);
    noise('lowpass', 700, 90, 0.35, 0.5 * volume);
    for (let i = 0; i < 7; i++) {
      const f = 1500 + Math.random() * 2600;
      tone('sine', f, f * 0.96, 0.28, 0.09 * volume, 0.02 + i * 0.04);
    }
  },
  fall: () => tone('sine', 640, 90, 0.75, 0.16),
  respawn: () => chord([392, 523], 0.07, 0.1),
  line: () => tone('triangle', 520, 780, 0.11, 0.14),
  erase: () => tone('triangle', 520, 260, 0.11, 0.12),
  gold: (step: number) => {
    const scale = [523, 587, 659, 784, 880, 1047, 1175, 1319];
    const note = scale[step % scale.length];
    tone('triangle', note, note, 0.5, 0.13);
    tone('sine', note * 2, note * 2, 0.35, 0.05);
  },
  seal: () => {
    noise('lowpass', 900, 200, 0.09, 0.4);
    tone('sine', 190, 90, 0.16, 0.35);
    chord([659, 988], 0.09, 0.08);
  },
  count: () => tone('square', 440, 440, 0.12, 0.08),
  go: () => {
    tone('square', 880, 880, 0.35, 0.09);
    tone('triangle', 1320, 1320, 0.35, 0.07);
  },
  whoosh: () => noise('bandpass', 300, 2400, 0.6, 0.25),
  exit: () => chord([523, 659, 784, 1047, 1319], 0.075, 0.13),
  point: () => tone('triangle', 900, 1100, 0.07, 0.08),
  win: () => chord([523, 659, 784, 1047, 784, 1047, 1319], 0.12, 0.14),
  click: () => tone('triangle', 700, 520, 0.05, 0.1),
};
