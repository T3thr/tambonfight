import { TICK_SECONDS } from "../core/sim/constants";
import type { SimulationEvent } from "../core/sim/types";

/** A tab that was in the background must not come back to a burst of missed ticks. */
const LONGEST_FRAME = 0.1;

/**
 * Turns the time between two frames into whole simulation ticks. A hitstop only makes the next tick wait: the
 * ticks themselves, and so the outcome of the match, are the same at any speed and with any number of stops.
 */
export class Playback {
  speed = 1;
  /** Seconds since the last tick, always less than one tick. */
  private carry = 0;
  private hold = 0;

  /**
   * Call `step` for every tick that is due. It returns how many seconds to freeze after that tick.
   * The result is how far the picture is between the last two ticks, from 0 up to but not including 1.
   */
  advance(seconds: number, step: () => number): number {
    let budget = Math.min(seconds, LONGEST_FRAME) * this.speed;
    for (;;) {
      const held = Math.min(this.hold, budget);
      this.hold -= held;
      budget -= held;
      const needed = TICK_SECONDS - this.carry;
      if (budget < needed) {
        this.carry += budget;
        return this.carry / TICK_SECONDS;
      }
      budget -= needed;
      this.carry = 0;
      this.hold = step();
    }
  }
}

/** Seconds to freeze on the hits worth feeling: 40 to 70 ms (docs/03 §6). */
export function hitstop(events: readonly SimulationEvent[]): number {
  let stop = 0;
  for (const event of events) {
    if (event.type === "WALL_SLAM") stop = Math.max(stop, Math.min(0.06, 0.04 + event.damage * 0.001));
    if (event.type === "KO" || (event.type === "ABILITY_TELEGRAPH" && event.cinematic)) stop = 0.07;
  }
  return stop;
}
