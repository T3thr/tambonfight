import { matchesTag } from "../schema/common";
import type { Unit } from "./types";

export { matchesTag };

export function hasTag(tags: readonly string[], rule: string): boolean {
  return tags.some((tag) => matchesTag(tag, rule));
}

export function hasAllTags(tags: readonly string[], rules: readonly string[]): boolean {
  return rules.every((rule) => hasTag(tags, rule));
}

export function statusTags(unit: Pick<Unit, "statuses">): string[] {
  return unit.statuses.flatMap((status) => status.def.tags);
}

/** Its own tags plus those granted in play by its statuses and the zones it stands in. */
export function liveTags(unit: Pick<Unit, "tags" | "statuses" | "zones">): string[] {
  return [...unit.tags, ...statusTags(unit), ...unit.zones.map((zone) => zone.tag)];
}
