const DECAY_PER_SECOND = 1.7;
const MAX_OFFSET = 26;
const MAX_TURN = 0.014;

/** Smooth noise between -1 and 1. It depends only on time, so an exported clip shakes exactly as the preview did. */
const sway = (t: number, phase: number) => (Math.sin(t * 47 + phase) + Math.sin(t * 71 + phase * 2.3)) / 2;

/** Camera shake from trauma: hits add up to 1, and the shake follows its square, so small knocks stay small. */
export class Shake {
  private trauma = 0;
  private time = 0;

  add(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  advance(seconds: number): { x: number; y: number; turn: number } {
    this.time += seconds;
    this.trauma = Math.max(0, this.trauma - DECAY_PER_SECOND * seconds);
    const power = this.trauma * this.trauma;
    return {
      x: power * MAX_OFFSET * sway(this.time, 0),
      y: power * MAX_OFFSET * sway(this.time, 2),
      turn: power * MAX_TURN * sway(this.time, 4),
    };
  }
}
