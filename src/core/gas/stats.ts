import type { Modifier, Stat } from "../schema/gas";
import { RATING_SCALE_K } from "./constants";
import { hasAllTags, liveTags, statusTags } from "./tags";
import type { Unit } from "./types";

/** Who hits whom with what. Conditions on a defender or an ability never match outside a hit. */
export interface HitTags {
  attacker: readonly string[];
  defender: readonly string[];
  ability: readonly string[];
}

function applies({ when }: Modifier, holder: Unit, hit: HitTags): boolean {
  if (!when) return true;
  return (
    hasAllTags(hit.attacker, when.attackerTags ?? []) &&
    hasAllTags(hit.defender, when.defenderTags ?? []) &&
    hasAllTags(hit.ability, when.sourceAbilityTags ?? []) &&
    hasAllTags(
      holder.zones.map((zone) => zone.tag),
      when.zoneTags ?? [],
    ) &&
    hasAllTags(statusTags(holder), when.requiredStatuses ?? []) &&
    (when.allyBelowHpRatio === undefined || holder.allyHpShare < when.allyBelowHpRatio)
  );
}

const alone = (holder: Unit): HitTags => ({ attacker: liveTags(holder), defender: [], ability: [] });

/** Sum of the additive bucket and product of the multiplicative one, over everything the holder carries. */
function buckets(holder: Unit, stat: Stat, hit: HitTags | undefined, extra: readonly Modifier[]) {
  let add = 0;
  let mul = 1;
  let context = hit;
  const collect = (modifiers: readonly Modifier[], stacks: number) => {
    for (const modifier of modifiers) {
      if (modifier.stat !== stat || !applies(modifier, holder, (context ??= alone(holder)))) continue;
      if (modifier.bucket === "add") add += modifier.value * stacks;
      else for (let i = 0; i < stacks; i++) mul *= modifier.value;
    }
  };
  collect(holder.traits, 1);
  collect(extra, 1);
  for (const status of holder.statuses) collect(status.def.modifiers, Math.floor(status.stacks));
  return { add, mul };
}

/** Multiplier for a stat that scales a value of 1. `extra` holds the modifiers of the ability being used. */
export function factor(holder: Unit, stat: Stat, hit?: HitTags, extra: readonly Modifier[] = []): number {
  const { add, mul } = buckets(holder, stat, hit, extra);
  return Math.max(0, 1 + add) * mul;
}

/** Hyperbolic diminishing returns: each point is worth less than the one before, and 100% is out of reach. */
export function diminish(rating: number): number {
  const raw = Math.max(0, rating);
  return raw / (raw + RATING_SCALE_K);
}

/** Effective share, from 0 up to but not including 1, of armor, cdr, lifesteal or tenacity. */
export function share(
  holder: Unit,
  stat: "armor" | "cdr" | "lifesteal" | "tenacity",
  hit?: HitTags,
  extra: readonly Modifier[] = [],
): number {
  const { add, mul } = buckets(holder, stat, hit, extra);
  return diminish(add * mul);
}

/** Hit points gained per second, or lost when negative. */
export function regenPerSecond(holder: Unit): number {
  const { add, mul } = buckets(holder, "regen", undefined, []);
  return add * mul;
}

/** Charge gained per tick: 1 for a plain fighter. */
export function chargeRate(holder: Unit): number {
  return factor(holder, "skill_charge") / (1 - share(holder, "cdr"));
}
