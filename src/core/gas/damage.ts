import { nextInt, type Rng } from "../math/random";
import type { AbilityDef } from "../schema/gas";
import { PITY_BONUS, PITY_ROLLS } from "./constants";
import { factor, share, type HitTags } from "./stats";
import { liveTags } from "./tags";
import type { Unit } from "./types";

export interface Roller {
  rng: Rng;
  /** Where the last few rolls fell in their range, from 0 to 1, so that different ranges share one history. */
  luck: number[];
}

/** Roll a whole number in the range, raised a little after a run of bad luck but never past the top. */
export function rollDamage({ rng, luck }: Roller, { min, max }: { min: number; max: number }): number {
  if (min === max) return min;
  let roll = nextInt(rng, min, max);
  const average = luck.reduce((sum, value) => sum + value, 0) / PITY_ROLLS;
  if (luck.length === PITY_ROLLS && average < 0.5) roll = Math.min(max, Math.round(roll * PITY_BONUS));
  luck.push((roll - min) / (max - min));
  if (luck.length > PITY_ROLLS) luck.shift();
  return roll;
}

export function hitTags(attacker: Unit | null, defender: Unit, ability: AbilityDef | null): HitTags {
  return { attacker: attacker ? liveTags(attacker) : [], defender: liveTags(defender), ability: ability?.tags ?? [] };
}

/**
 * Additive bonuses, then multiplicative ones, then armor. A hit that deals damage deals at least 1.
 * An attacker that has already fallen adds no bonuses to what it left in the air.
 */
export function resolveDamage(base: number, attacker: Unit | null, defender: Unit, ability: AbilityDef | null): number {
  if (base <= 0) return 0;
  const hit = hitTags(attacker, defender, ability);
  const dealt = attacker ? base * factor(attacker, "damage", hit, ability?.modifiers) : base;
  return Math.max(1, Math.round(dealt * (1 - share(defender, "armor", hit))));
}
