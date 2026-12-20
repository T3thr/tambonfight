import type { Modifier, SynergyDef } from "../schema/gas";
import { hasTag } from "./tags";

/** Bonuses a team drafted together. The same fighter picked twice counts once, and each synergy gives its highest step. */
export function synergyModifiers(
  synergies: readonly SynergyDef[],
  drafted: readonly { id: string; tags: string[] }[],
): Modifier[] {
  const distinct = drafted.filter((entry, i) => drafted.findIndex((other) => other.id === entry.id) === i);
  return synergies.flatMap(({ tag, breakpoints }) => {
    const count = distinct.filter((entry) => hasTag(entry.tags, tag)).length;
    return breakpoints.filter((step) => step.count <= count).at(-1)?.modifiers ?? [];
  });
}
