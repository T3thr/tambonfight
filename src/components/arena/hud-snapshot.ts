import { hasTag } from "../../core/gas/tags";
import { TICKS_PER_SECOND } from "../../core/sim/constants";
import type { MatchResult, MatchState } from "../../core/sim/types";
import { shortName, type LineupEntry } from "../../render/lineup";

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

type AbilitySlot = MatchState["bodies"][number]["abilities"][number];

/** How full a charged skill is. Any other trigger never charges. */
function chargeOf(slot: AbilitySlot | undefined): number {
  const trigger = slot?.ability.trigger;
  return trigger?.kind === "charged" ? slot!.charge / trigger.chargeTicks : 0;
}

const secondsUntil = (tick: number, now: number) => Math.max(0, Math.ceil((tick - now) / TICKS_PER_SECOND));

/** What the HUD shows, copied out of the state so that React never holds on to anything the kernel changes. */
export function hudSnapshot(state: MatchState, lineup: readonly LineupEntry[]): HudState {
  const { bodies, result, ruleset, tick } = state;
  return {
    fighters: lineup.map(({ entityId, fighter, teamId }) => {
      const body = bodies.find((candidate) => candidate.entityId === entityId);
      const slot = body?.abilities.find(({ ability }) => ability.id === fighter.primaryActiveId);
      const statuses = [...new Map(body?.statuses.map((status) => [status.def.id, status])).values()];
      return {
        entityId,
        teamId,
        fighterId: fighter.id,
        name: shortName(fighter.nameTh),
        hp: body?.hp ?? 0,
        maxHp: fighter.stats.maxHp,
        charge: fighter.primaryActiveId === null ? null : chargeOf(slot),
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

/* ─── Shared by the DOM HUD and the painted one ────────────── */

/** Sizes in logical stage pixels. The cards get 268 of them in height, however many rows there are. */
const DENSITIES = [
  { card: 186, gap: 0, portrait: 150, art: 1.28, name: 34, hp: 36, hpText: 28, charge: 14, chip: 19, chipRows: 2, below: true },
  { card: 129, gap: 10, portrait: 108, art: 1.28, name: 28, hp: 26, hpText: 22, charge: 11, chip: 18, chipRows: 1, below: true },
  { card: 84, gap: 8, portrait: 78, art: 1.1, name: 24, hp: 22, hpText: 19, charge: 9, chip: 16, chipRows: 1, below: false },
  { card: 61, gap: 8, portrait: 58, art: 1.1, name: 19, hp: 18, hpText: 16, charge: 8, chip: 14, chipRows: 1, below: false },
] as const;
export type Density = (typeof DENSITIES)[number];

export const densityOf = (fighters: number): Density => DENSITIES[Math.ceil(fighters / 2) - 1]!;

const TEAM_NAMES = ["ทีมแดง", "ทีมน้ำเงิน"];
/** A challenge link may number its teams as it likes. */
export const teamName = (teamId: number) => TEAM_NAMES[teamId] ?? `ทีม ${teamId + 1} `;

const winnerName = (lead: FighterStatus, solo: boolean) => (solo ? lead.name : teamName(lead.teamId));

/** What the banner says once the match is over. No winners is a draw. */
export function verdictOf({ fighters, result, solo }: HudState) {
  if (!result) return null;
  const winners = fighters.filter(({ teamId }) => teamId === result.winnerTeamId);
  const lead = winners[0];
  const title = lead ? `${winnerName(lead, solo)}ชนะ` : "เสมอ";
  return { reason: result.reason === "time_limit" ? "หมดเวลา" : "น็อก!", title, winners };
}
