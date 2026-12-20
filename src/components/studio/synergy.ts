import { hasTag } from "../../core/gas/tags";
import type { SynergyDef } from "../../core/schema/gas";
import type { RosterEntry } from "../../core/schema/roster";

export interface SynergyStatus {
  id: string;
  name: string;
  /** Different fighters on the team that count toward it. */
  count: number;
  /** Every step the data has, lowest first. */
  steps: number[];
  /** The step the team has reached, or null before the first. */
  active: number | null;
  /** The one after that, or null at the top. */
  next: number | null;
}

/** What a draft earns, by the rule the engine goes by: the same fighter picked twice counts once. The furthest along come first. */
export function teamSynergies(team: readonly RosterEntry[], synergies: readonly SynergyDef[]): SynergyStatus[] {
  const distinct = [...new Map(team.map((fighter) => [fighter.id, fighter])).values()];
  return synergies
    .map(({ breakpoints, id, nameTh, tag }) => {
      const count = distinct.filter(({ tags }) => hasTag(tags, tag)).length;
      const steps = breakpoints.map((step) => step.count);
      return { id, name: nameTh, count, steps, active: steps.filter((step) => step <= count).at(-1) ?? null, next: steps.find((step) => step > count) ?? null };
    })
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);
}
