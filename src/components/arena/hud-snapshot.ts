import { hasTag } from "../../core/gas/tags";
import { TICKS_PER_SECOND } from "../../core/sim/constants";
import type { MatchResult, MatchState } from "../../core/sim/types";
import type { LineupEntry } from "../../render/lineup";

export interface FighterStatus {
  entityId: number;
  teamId: number;
  fighterId: string;
  name: string;
  hp: number;
  maxHp: number;
  /** Charge of the primary skill from 0 to 1. null for a fighter without one. */
  charge: number | null;
  /** Statuses that build up, such as merit. */
  stacks: { id: string; name: string; count: number; max: number }[];
  chips: { id: string; name: string; good: boolean }[];
}

export interface HudState {
  fighters: FighterStatus[];
  /** Nobody has a teammate, so a win belongs to the fighter and not to a team. */
  solo: boolean;
  secondsLeft: number;
  /** Seconds until the ring starts to close. 0 once it has. */
  ringIn: number;
  result: MatchResult | null;
}

/** Cards have room for the nickname only: "น้องทอง (เจ้าสระ)" becomes "น้องทอง". */
export const shortName = (nameTh: string) => nameTh.split(" (")[0]!;

const secondsUntil = (tick: number, now: number) => Math.max(0, Math.ceil((tick - now) / TICKS_PER_SECOND));

/** What the HUD shows, copied out of the state so that React never holds on to anything the kernel changes. */
export function hudSnapshot(state: MatchState, lineup: readonly LineupEntry[]): HudState {
  const { bodies, result, ruleset, tick } = state;
  return {
    fighters: lineup.map(({ entityId, fighter, teamId }) => {
      const body = bodies.find((candidate) => candidate.entityId === entityId);
      const slot = body?.abilities.find(({ ability }) => ability.id === fighter.primaryActiveId);
      const trigger = slot?.ability.trigger;
      const statuses = [...new Map(body?.statuses.map((status) => [status.def.id, status])).values()];
      return {
        entityId,
        teamId,
        fighterId: fighter.id,
        name: shortName(fighter.nameTh),
        hp: body?.hp ?? 0,
        maxHp: fighter.stats.maxHp,
        charge: fighter.primaryActiveId === null ? null : trigger?.kind === "charged" ? slot!.charge / trigger.chargeTicks : 0,
        stacks: statuses
          .filter(({ def }) => def.maxStacks > 1)
          .map(({ def, stacks }) => ({ id: def.id, name: def.nameTh, count: Math.floor(stacks), max: def.maxStacks })),
        chips: statuses
          .filter(({ def }) => def.maxStacks === 1)
          .map(({ def }) => ({ id: def.id, name: def.nameTh, good: hasTag(def.tags, "status.buff") })),
      };
    }),
    solo: new Set(lineup.map(({ teamId }) => teamId)).size === lineup.length,
    secondsLeft: secondsUntil(ruleset.maxTicks, tick),
    ringIn: secondsUntil(ruleset.ring.startTick, tick),
    result: result && { ...result },
  };
}
