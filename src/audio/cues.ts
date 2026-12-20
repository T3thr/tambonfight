import { noise, tone } from "./synth";

/**
 * Every sound in the game, as a function of where to start and one number. Nothing is a recording: the sounds
 * are built from tones and noise at the moment they play, so a clip's soundtrack renders offline from the same calls.
 *
 * `amount` is from 0 to 1 unless a sound says otherwise.
 */
export type Sound = (ctx: BaseAudioContext, atTime: number, out: AudioNode, amount: number) => void;

/** Amounts arrive from event data. The sounds that take a share hold it to 0–1, so nothing is ever louder than designed. */
const share = (amount: number) => Math.max(0, Math.min(1, amount));

/** A pentatonic step above a root, so that rising sounds stay in tune with each other. */
const step = (root: number, n: number) => root * 2 ** ([0, 2, 4, 7, 9][n % 5]! / 12 + Math.floor(n / 5));

export const SOUNDS = {
  /** The roulette light moves to the next portrait. It climbs as the light slows. */
  hop: (ctx, at, out, amount) => {
    const progress = share(amount);
    tone(ctx, at, out, { wave: "square", from: 660 * 2 ** progress, seconds: 0.035, gain: 0.07 });
    noise(ctx, at, out, { filter: "highpass", from: 5000, seconds: 0.012, gain: 0.05 });
  },
  /** A pick locks in: the coin drop of an arcade cabinet. */
  lock: (ctx, at, out, amount) => {
    const order = share(amount);
    tone(ctx, at, out, { wave: "square", from: step(988, Math.round(order * 4)), seconds: 0.07, gain: 0.09 });
    tone(ctx, at, out, { wave: "square", from: step(1319, Math.round(order * 4)), seconds: 0.22, gain: 0.08, delay: 0.06 });
  },
  /** The VS card lands: a thud under a struck gong. */
  versus: (ctx, at, out) => {
    tone(ctx, at, out, { from: 150, to: 38, seconds: 0.5, gain: 0.85 });
    noise(ctx, at, out, { filter: "lowpass", from: 3000, to: 200, seconds: 0.28, gain: 0.5 });
    for (const [i, hz] of [196, 293, 415, 539, 781].entries()) tone(ctx, at, out, { from: hz, seconds: 1.1 - i * 0.12, gain: 0.1, attack: 0.008 });
  },

  /** Two bodies bump: a wood block, as hard as they met. */
  bonk: (ctx, at, out, amount) => {
    const force = share(amount);
    tone(ctx, at, out, { wave: "triangle", from: 360 - force * 80, to: 120, seconds: 0.07 + force * 0.05, gain: 0.08 + force * 0.27 });
    noise(ctx, at, out, { filter: "bandpass", from: 1800, q: 2, seconds: 0.018, gain: 0.05 + force * 0.12 });
  },
  /** A bounce off a wall or a solid. */
  knock: (ctx, at, out, amount) => {
    const force = share(amount);
    tone(ctx, at, out, { from: 200, to: 80, seconds: 0.06 + force * 0.04, gain: 0.06 + force * 0.2 });
    noise(ctx, at, out, { filter: "lowpass", from: 900, seconds: 0.03, gain: 0.04 + force * 0.1 });
  },
  /** Thrown into a wall: "โป้ง!". */
  slam: (ctx, at, out, amount) => {
    const force = share(amount);
    tone(ctx, at, out, { from: 140, to: 36, seconds: 0.3 + force * 0.1, gain: 0.6 + force * 0.25 });
    tone(ctx, at, out, { wave: "square", from: 70, to: 33, seconds: 0.12, gain: 0.18 });
    noise(ctx, at, out, { filter: "lowpass", from: 2600, to: 160, seconds: 0.2, gain: 0.45 });
  },
  /** One teammate knocked into another. `amount` is the link of the chain, from 2 up: each one a step higher. */
  pinball: (ctx, at, out, chain) => {
    const hz = step(784, Math.max(0, chain - 2));
    tone(ctx, at, out, { wave: "square", from: hz, seconds: 0.12, gain: 0.1 });
    tone(ctx, at, out, { wave: "triangle", from: hz * 2, seconds: 0.18, gain: 0.08, delay: 0.03 });
  },

  /** A big move winds up. `amount` is how many seconds it takes. */
  charge: (ctx, at, out, seconds) => {
    const length = Math.max(0.3, seconds);
    tone(ctx, at, out, { wave: "sawtooth", from: 90, to: 720, seconds: length, attack: length * 0.85, gain: 0.12 });
    tone(ctx, at, out, { wave: "sine", from: 180, to: 1440, seconds: length, attack: length * 0.85, gain: 0.12 });
    noise(ctx, at, out, { filter: "bandpass", from: 300, to: 4000, q: 3, seconds: length, attack: length * 0.9, gain: 0.12 });
  },
  /** A volley from a weapon. */
  blast: (ctx, at, out) => {
    noise(ctx, at, out, { filter: "lowpass", from: 5000, to: 300, seconds: 0.22, gain: 0.55 });
    tone(ctx, at, out, { from: 160, to: 50, seconds: 0.15, gain: 0.45 });
  },
  /** A volley of anything else: beams. */
  beam: (ctx, at, out) => {
    tone(ctx, at, out, { wave: "sawtooth", from: 1400, to: 180, seconds: 0.26, gain: 0.12 });
    tone(ctx, at, out, { from: 2100, to: 300, seconds: 0.2, gain: 0.14 });
  },
  dash: (ctx, at, out) => {
    noise(ctx, at, out, { filter: "bandpass", from: 500, to: 3200, q: 1.2, seconds: 0.28, attack: 0.08, gain: 0.35 });
    tone(ctx, at, out, { wave: "sawtooth", from: 90, to: 260, seconds: 0.24, attack: 0.05, gain: 0.07 });
  },
  /** A zone is set down: a clank. */
  drop: (ctx, at, out) => {
    tone(ctx, at, out, { from: 220, to: 70, seconds: 0.14, gain: 0.4 });
    tone(ctx, at, out, { wave: "square", from: 540, seconds: 0.09, gain: 0.06, delay: 0.02 });
    tone(ctx, at, out, { wave: "square", from: 812, seconds: 0.11, gain: 0.05, delay: 0.05 });
  },
  /** A zone of something toxic: a splash, then bubbles. */
  splash: (ctx, at, out) => {
    noise(ctx, at, out, { filter: "lowpass", from: 1800, to: 400, seconds: 0.25, gain: 0.3 });
    for (let i = 0; i < 4; i++) tone(ctx, at, out, { from: 240 + i * 60, to: 520 + i * 90, seconds: 0.06, gain: 0.12, delay: 0.06 + i * 0.05 });
  },
  /** A swing that hits all around. */
  swing: (ctx, at, out) => {
    noise(ctx, at, out, { filter: "bandpass", from: 900, to: 300, q: 1.5, seconds: 0.14, attack: 0.04, gain: 0.3 });
    tone(ctx, at, out, { from: 240, to: 60, seconds: 0.2, gain: 0.5, delay: 0.05 });
  },
  /** Help is called in. */
  call: (ctx, at, out) => {
    tone(ctx, at, out, { wave: "triangle", from: 520, to: 880, seconds: 0.09, gain: 0.18 });
    tone(ctx, at, out, { wave: "triangle", from: 620, to: 1040, seconds: 0.11, gain: 0.18, delay: 0.11 });
  },
  /** A fighter powers itself up. */
  boost: (ctx, at, out) => {
    for (let i = 0; i < 3; i++) tone(ctx, at, out, { from: step(440, i * 2), seconds: 0.1, gain: 0.12, delay: i * 0.045 });
  },

  dodge: (ctx, at, out) => {
    noise(ctx, at, out, { filter: "bandpass", from: 1200, to: 4200, q: 2, seconds: 0.12, attack: 0.03, gain: 0.25 });
    tone(ctx, at, out, { from: 900, to: 1500, seconds: 0.08, gain: 0.08 });
  },
  /** Buffs stripped: a falling run and a tear. */
  purge: (ctx, at, out) => {
    for (const [i, hz] of [1760, 1397, 1047, 698].entries()) tone(ctx, at, out, { wave: "square", from: hz, seconds: 0.06, gain: 0.07, delay: i * 0.045 });
    noise(ctx, at, out, { filter: "highpass", from: 2500, to: 900, seconds: 0.2, gain: 0.2 });
  },
  blink: (ctx, at, out) => {
    tone(ctx, at, out, { from: 300, to: 2400, seconds: 0.09, gain: 0.14 });
    tone(ctx, at, out, { from: 2400, to: 500, seconds: 0.12, gain: 0.1, delay: 0.09 });
  },
  shatter: (ctx, at, out) => {
    noise(ctx, at, out, { filter: "highpass", from: 2500, seconds: 0.22, gain: 0.3 });
    for (const [i, hz] of [1240, 930, 1560].entries()) tone(ctx, at, out, { wave: "triangle", from: hz, seconds: 0.05, gain: 0.08, delay: 0.02 + i * 0.04 });
  },
  /** A hazard's warning: two blasts of a bus horn. */
  alarm: (ctx, at, out) => {
    for (const delay of [0, 0.2]) {
      tone(ctx, at, out, { wave: "sawtooth", from: 370, seconds: 0.15, gain: 0.08, delay });
      tone(ctx, at, out, { wave: "sawtooth", from: 466, seconds: 0.15, gain: 0.08, delay });
    }
  },
  /** A fighter is out: the arcade gong. */
  ko: (ctx, at, out) => {
    tone(ctx, at, out, { from: 110, to: 45, seconds: 0.6, gain: 0.6 });
    for (const [i, hz] of [131, 197, 277, 349, 467].entries()) tone(ctx, at, out, { from: hz, seconds: 1.6 - i * 0.2, gain: 0.11, attack: 0.01 });
  },
  /** The match is over: a fanfare for a winner, two falling notes for a draw. */
  finish: (ctx, at, out, won) => {
    const notes = share(won) > 0 ? [523, 659, 784, 1047] : [392, 330];
    for (const [i, hz] of notes.entries()) {
      const last = i === notes.length - 1;
      tone(ctx, at, out, { wave: "square", from: hz, seconds: last ? 0.6 : 0.12, gain: 0.09, delay: i * 0.11 });
      tone(ctx, at, out, { wave: "triangle", from: hz / 2, seconds: last ? 0.7 : 0.12, gain: 0.12, delay: i * 0.11 });
    }
  },
} satisfies Record<string, Sound>;

export type SoundName = keyof typeof SOUNDS;
