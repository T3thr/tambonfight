import type { Modifier } from "../schema/gas";
import type { RulesetConfig } from "../schema/ruleset";
import { MERGE_DAMAGE_BONUS, MERGE_MAX_RANK } from "./constants";

export interface SummonInfo {
  abilityId: string;
  ticksLeft: number;
  /** A decoy never counts toward the caps. */
  decoy: boolean;
  /** Times it was promoted by a cast at the cap. */
  rank: number;
}

export interface Summoned {
  entityId: number;
  ownerId: number;
  teamId: number;
  summon: SummonInfo | null;
}

interface SummonOrder {
  ownerId: number;
  teamId: number;
  abilityId: string;
  count: number;
  maxAlive: number;
}

/** How many to spawn under the three caps. If that is fewer than asked for, `merge` lists who is promoted instead. */
export function planSummons<T extends Summoned>(
  alive: readonly T[],
  { ownerId, teamId, abilityId, count, maxAlive }: SummonOrder,
  caps: RulesetConfig["summons"],
): { spawn: number; merge: T[] } {
  const team = alive.filter((unit) => unit.entityId !== unit.ownerId && !unit.summon?.decoy && unit.teamId === teamId);
  const owned = team.filter((unit) => unit.ownerId === ownerId);
  const same = owned.filter((unit) => unit.summon?.abilityId === abilityId);
  const room = Math.min(maxAlive - same.length, caps.maxPerOwner - owned.length, caps.maxPerTeam - team.length);
  const spawn = Math.max(0, Math.min(count, room));
  if (spawn === count) return { spawn, merge: [] };
  // Its own first. When others filled the cap, their summons benefit, so the cast is never wasted.
  return { spawn, merge: [same, owned, team].find((group) => group.length > 0) ?? [] };
}

const PROMOTION: Modifier = { stat: "damage", bucket: "add", value: MERGE_DAMAGE_BONUS };

/** Heal a summon, restart its lifetime and make it hit a little harder. */
export function promote(
  unit: Summoned & { hp: number; stats: { maxHp: number }; traits: readonly Modifier[] },
  lifetimeTicks: number,
): void {
  unit.hp = unit.stats.maxHp;
  if (!unit.summon) return;
  unit.summon.ticksLeft = Math.max(unit.summon.ticksLeft, lifetimeTicks);
  if (unit.summon.rank >= MERGE_MAX_RANK) return;
  unit.summon.rank += 1;
  unit.traits = [...unit.traits, PROMOTION];
}
