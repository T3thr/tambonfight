import { checksum } from "../core/math/checksum";
import type { MatchConfig } from "../core/schema/match";

const SEED_LENGTH = 40;

/**
 * A seed as a file name can carry it. Whatever is lost on the way to ASCII leaves a checksum behind, so two Thai
 * seeds still make two files, and no seed comes out blank.
 */
function seedSlug(seed: string): string {
  const words = seed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const complete = /^[\x20-\x7e]+$/.test(seed) && words !== "" && words.length <= SEED_LENGTH;
  if (complete) return words;
  const mark = checksum(seed).toString(16).padStart(8, "0");
  return [words.slice(0, SEED_LENGTH - 9).replace(/-$/, ""), mark].filter(Boolean).join("-");
}

/** `tambonfight-<team>-vs-<team>-<map>-<seed>.<ext>`, from ids, which are ASCII by schema. Never from Thai names. */
export function exportFileName({ fighters, mapId, seed }: MatchConfig, ext: string): string {
  const teams = new Map<number, string[]>();
  for (const { fighterId, teamId } of fighters) teams.set(teamId, [...(teams.get(teamId) ?? []), fighterId]);
  const sides = [...teams.values()].map((ids) => ids.join("-")).join("-vs-");
  return `tambonfight-${sides}-${mapId}-${seedSlug(seed)}.${ext}`;
}
