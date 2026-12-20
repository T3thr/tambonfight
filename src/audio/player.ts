import type { Cue } from "./score";
import { playCue } from "./score";
import { createMix, type Mix } from "./synth";

/**
 * The sound of the live view. It owns one AudioContext and creates it at the first click or key press, since
 * browsers keep audio from starting any other way. Without Web Audio, on a server or before that first press,
 * every call does nothing: it never throws.
 */
export class SfxPlayer {
  private context: AudioContext | null = null;
  private mix: Mix | null = null;
  /** Each match plays into a bus of its own, so a reset can silence what is still ringing. */
  private bus: GainNode | null = null;
  private muted = false;
  private volume = 0.8;

  constructor(private readonly open: () => AudioContext = () => new AudioContext()) {}

  /** Call from a click or a key press. Safe to call on every one. */
  unlock(): void {
    try {
      if (!this.context) {
        this.context = this.open();
        this.mix = createMix(this.context);
        this.level();
      }
      if (this.context.state !== "running") this.context.resume().catch(() => {});
    } catch {
      // No Web Audio here: the match plays in silence.
      this.context = null;
      this.mix = null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.level();
  }

  /** From 0 to 1. */
  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.level();
  }

  private level(): void {
    if (!this.context || !this.mix) return;
    this.mix.volume.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.context.currentTime, 0.015);
  }

  /** Play cues now: the moment their tick or frame is shown. */
  play(cues: readonly Cue[]): void {
    const { context } = this;
    if (!context || context.state !== "running" || cues.length === 0) return;
    const out = this.out(context);
    for (const cue of cues) playCue(context, context.currentTime, out, cue);
  }

  private out(context: AudioContext): GainNode {
    if (!this.bus) {
      this.bus = context.createGain();
      this.bus.connect(this.mix!.input);
    }
    return this.bus;
  }

  /** Fade out whatever is still ringing, for a pause or a new match. */
  hush(): void {
    if (!this.context || !this.bus) return;
    this.bus.gain.setTargetAtTime(0, this.context.currentTime, 0.01);
    this.bus = null;
  }

  /** Let go of the AudioContext. The next unlock opens a new one. */
  close(): void {
    this.hush();
    this.context?.close().catch(() => {});
    this.context = null;
    this.mix = null;
  }
}
