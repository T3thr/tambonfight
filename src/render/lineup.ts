import type { MatchConfig } from "../core/schema/match";
import type { RosterEntry } from "../core/schema/roster";

export interface LineupEntry {
  entityId: number;
  teamId: number;
  fighter: RosterEntry;
}

/**
 * Who each fighter in the arena is. A body carries no roster id, but its place in the config fixes its entity
 * id: the first pick is 1, and so on.
 */
export function lineupOf(config: MatchConfig, roster: readonly RosterEntry[]): LineupEntry[] {
  return config.fighters.map(({ fighterId, teamId }, i) => {
    const fighter = roster.find(({ id }) => id === fighterId);
    if (!fighter) throw new Error(`Fighter ${fighterId} is not in the roster`);
    return { entityId: i + 1, teamId, fighter };
  });
}

/** Cards and banners have room for the nickname only: "น้องทอง (เจ้าสระ)" becomes "น้องทอง". */
export const shortName = (nameTh: string) => nameTh.split(" (")[0]!;
