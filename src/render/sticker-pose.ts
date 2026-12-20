import type { AbilityDef } from "../core/schema/gas";
import type { SimulationEvent } from "../core/sim/types";

/** The six pictures of docs/asset-pipeline.md. */
export const STICKER_STATES = ["idle", "charge", "hit", "skill", "win", "ko"] as const;
export type StickerState = (typeof STICKER_STATES)[number];

const HIT_TICKS = 14;
const SKILL_TICKS = 34;
/** A fighter in a scuffle is hit all the time. Its move still gets this long on screen. */
const SKILL_GUARANTEED_TICKS = 20;

/** Chosen by the fighter, or earned. A reaction such as a rage stack goes off too often to pose for. */
export const isShowpiece = ({ trigger }: AbilityDef) => trigger.kind !== "event" && trigger.kind !== "passive";

/** The last thing that happened to a fighter that deserves a face of its own. */
export interface Moment {
  state: "hit" | "skill";
  tick: number;
}

/** What one fighter's own event changes about its current moment. */
export function nextMoment(now: Moment | null, event: SimulationEvent, abilities: readonly AbilityDef[]): Moment | null {
  if (event.type === "ABILITY_CAST") {
    const ability = abilities.find(({ id }) => id === event.abilityId);
    return ability && isShowpiece(ability) ? { state: "skill", tick: event.tick } : now;
  }
  if (event.type !== "DAMAGE" || event.cause === "status") return now;
  if (now?.state === "skill" && event.tick - now.tick < SKILL_GUARANTEED_TICKS) return now;
  return { state: "hit", tick: event.tick };
}

interface Condition {
  moment: Moment | null;
  tick: number;
  stunned: boolean;
  charging: boolean;
  won: boolean;
  fallen: boolean;
}

export function stickerState({ charging, fallen, moment, stunned, tick, won }: Condition): StickerState {
  if (fallen) return "ko";
  if (won) return "win";
  if (moment && tick - moment.tick < (moment.state === "hit" ? HIT_TICKS : SKILL_TICKS)) return moment.state;
  if (stunned) return "hit";
  return charging ? "charge" : "idle";
}
