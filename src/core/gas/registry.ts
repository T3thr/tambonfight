import type { AbilityDef, StatusDef, SynergyDef, ZoneEffectDef } from "../schema/gas";
import type { RosterEntry } from "../schema/roster";

/** Everything that entries refer to by id. */
export interface Registry {
  abilities: AbilityDef[];
  statuses: StatusDef[];
  synergies: SynergyDef[];
  zoneEffects: ZoneEffectDef[];
}

export function byId<T extends { id: string }>(entries: readonly T[], id: string): T {
  const entry = entries.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`No definition for ${id}`);
  return entry;
}

/** Every id that is used twice or leads nowhere. Empty means the data holds together. */
export function registryIssues(
  { abilities, statuses, synergies, zoneEffects }: Registry,
  roster: readonly RosterEntry[],
): string[] {
  const issues = duplicateIssues([abilities, statuses, synergies, zoneEffects, roster] as { id: string }[][]);
  const abilityOf = (id: string) => abilities.find((ability) => ability.id === id);

  for (const { id, abilities: owned } of roster) {
    for (const abilityId of owned) if (!abilityOf(abilityId)) issues.push(`${id} has an unknown ability ${abilityId}`);
  }
  for (const { id, effects } of abilities) issues.push(...unknownStatusIssues(id, effects, statuses));
  for (const { id, onOverflow } of statuses) {
    if (onOverflow && abilityOf(onOverflow.abilityId)?.trigger.kind !== "overflow") {
      issues.push(`${id} overflows into ${onOverflow.abilityId}, which is not an overflow ability`);
    }
  }
  return issues;
}

function duplicateIssues(lists: { id: string }[][]): string[] {
  const issues: string[] = [];
  for (const entries of lists) {
    const ids = entries.map((entry) => entry.id);
    for (const id of ids.filter((candidate, i) => ids.indexOf(candidate) !== i)) issues.push(`${id} is defined twice`);
  }
  return issues;
}

function unknownStatusIssues(id: string, effects: AbilityDef["effects"], statuses: readonly StatusDef[]): string[] {
  const issues: string[] = [];
  for (const effect of effects) {
    if (effect.kind === "apply_status" && !statuses.some((status) => status.id === effect.statusId)) {
      issues.push(`${id} applies an unknown status ${effect.statusId}`);
    }
  }
  return issues;
}
