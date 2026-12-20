import { createRng, nextSigned } from "../core/math/random";

/**
 * Two voices that every sound is built from: a tone and a burst of noise, each with a pitch sweep and a sharp
 * envelope. They only schedule nodes on a BaseAudioContext, so the same calls play live on an AudioContext and
 * render a clip's soundtrack on an OfflineAudioContext.
 */

/** The quietest level an exponential ramp can reach. Silence to the ear. */
const FLOOR = 0.0001;

interface Envelope {
  /** Peak level, from 0 to 1. */
  gain: number;
  /** Seconds from the start to the end of the sound. */
  seconds: number;
  /** Seconds to reach the peak. */
  attack?: number;
  /** Seconds after `atTime` to begin. */
  delay?: number;
}

function envelope(ctx: BaseAudioContext, start: number, { attack = 0.004, gain, seconds }: Envelope): GainNode {
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(FLOOR, start);
  amp.gain.exponentialRampToValueAtTime(Math.max(FLOOR, gain), start + attack);
  amp.gain.exponentialRampToValueAtTime(FLOOR, start + seconds);
  return amp;
}

interface ToneOptions extends Envelope {
  wave?: OscillatorType;
  /** Hz at the start, and at the end of the sound. */
  from: number;
  to?: number;
}

export function tone(ctx: BaseAudioContext, atTime: number, out: AudioNode, { from, to = from, wave = "sine", ...shape }: ToneOptions): void {
  const start = atTime + (shape.delay ?? 0);
  const osc = ctx.createOscillator();
  osc.type = wave;
  osc.frequency.setValueAtTime(from, start);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, start + shape.seconds);
  osc.connect(envelope(ctx, start, shape)).connect(out);
  osc.start(start);
  osc.stop(start + shape.seconds + 0.01);
}

interface NoiseOptions extends Envelope {
  filter: BiquadFilterType;
  /** Filter frequency in Hz at the start, and at the end of the sound. */
  from: number;
  to?: number;
  q?: number;
}

/** One second of white noise for each context, the same on every run: a seeded stream, never Math.random. */
const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseOf(ctx: BaseAudioContext): AudioBuffer {
  let buffer = noiseBuffers.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    const rng = createRng("noise");
    for (let i = 0; i < samples.length; i++) samples[i] = nextSigned(rng);
    noiseBuffers.set(ctx, buffer);
  }
  return buffer;
}

export function noise(ctx: BaseAudioContext, atTime: number, out: AudioNode, { filter, from, q = 1, to = from, ...shape }: NoiseOptions): void {
  const start = atTime + (shape.delay ?? 0);
  const source = ctx.createBufferSource();
  source.buffer = noiseOf(ctx);
  source.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = filter;
  band.Q.value = q;
  band.frequency.setValueAtTime(from, start);
  if (to !== from) band.frequency.exponentialRampToValueAtTime(to, start + shape.seconds);
  source.connect(band).connect(envelope(ctx, start, shape)).connect(out);
  source.start(start);
  source.stop(start + shape.seconds + 0.01);
}

export interface Mix {
  /** Where every sound goes. */
  input: AudioNode;
  /** The overall level after the limiter, from 0 to 1. */
  volume: GainNode;
}

/**
 * A limiter, then the volume. A brawl of eight can stack a dozen hits in one frame: the limiter turns that into
 * loud rather than distorted.
 */
export function createMix(ctx: BaseAudioContext, destination: AudioNode = ctx.destination): Mix {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.15;
  const trim = ctx.createGain();
  trim.gain.value = 0.7;
  const volume = ctx.createGain();
  trim.connect(limiter).connect(volume).connect(destination);
  return { input: trim, volume };
}
