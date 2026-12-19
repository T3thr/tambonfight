import { clamp, length } from "../math/vec2";
import type { RulesetConfig } from "../schema/ruleset";

/** Radius of the safe circle around the arena centre. Until it starts closing it covers every corner. */
export function ringRadius(ring: RulesetConfig["ring"], halfW: number, halfH: number, tick: number): number {
  const open = length(halfW, halfH);
  const closed = clamp((tick - ring.startTick) / ring.shrinkTicks, 0, 1);
  return open + (ring.endRadius - open) * closed;
}
