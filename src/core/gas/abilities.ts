import type { AbilityDef } from "../schema/gas";
import { rollDamage, type Roller } from "./damage";
import { hasAllTags } from "./tags";

/** Whether it does anything to an enemy. Only then can it be dodged, or need somebody to aim at. */
export function isHostile({ effects }: AbilityDef): boolean {
  return effects.some((effect) =>
    effect.kind === "apply_status" ? effect.to === "target" : ["damage", "knockback", "purge"].includes(effect.kind),
  );
}

/** Whether any hostile effect can apply to a target with these tags. If none can, the cast passes it by and is no hit. */
export function affectsTarget({ effects }: AbilityDef, targetTags: readonly string[], withStatuses = true): boolean {
  return effects.some((effect) => {
    switch (effect.kind) {
      case "damage":
      case "knockback":
        return true;
      case "apply_status":
        return withStatuses && effect.to === "target" && hasAllTags(targetTags, effect.requireTargetTags ?? []);
      case "purge":
        return hasAllTags(targetTags, effect.requireTargetTags);
      default:
        return false;
    }
  });
}

/** Whether it has to hit somebody before it rewards its caster. */
export function canMiss(ability: AbilityDef): boolean {
  return isHostile(ability) && ["burst", "projectiles", "dash"].includes(ability.delivery.kind);
}

/** Set off by an event and not by choice. Its hits set off nothing further, so two fighters cannot loop for ever. */
export function isReaction({ trigger }: AbilityDef): boolean {
  return trigger.kind === "event" || trigger.kind === "overflow";
}

export function rollAbility(roller: Roller, { effects }: AbilityDef): number {
  return effects.reduce((sum, effect) => sum + (effect.kind === "damage" ? rollDamage(roller, effect.amount) : 0), 0);
}
