import type { AbilityDef } from "../core/schema/gas";
import type { SimulationEvent } from "../core/sim/types";
import type { RigBehavior } from "../data/puppets/index";

/** The six pictures of docs/asset-pipeline.md. */
export const STICKER_STATES = ["idle", "charge", "hit", "skill", "win", "ko"] as const;
export type StickerState = (typeof STICKER_STATES)[number];

/** The character's contact point on its canvas (docs/asset-pipeline.md §2). */
export const PIVOT = { x: 0.5, y: 440 / 512 };

/** One sticker as Canvas 2D takes it: the art, and its outline filled in white to go behind it. */
export interface Picture {
  art: CanvasImageSource;
  rim: CanvasImageSource;
}
export type Pictures = (fighterId: string, state: StickerState) => Picture;

const HIT_TICKS = 14;
const SKILL_TICKS = 34;
/** A fighter in a scuffle is hit all the time. Its move still gets this long on screen. */
const SKILL_GUARANTEED_TICKS = 20;

/** How long a jointed body takes to turn round. */
const TURN_TICKS = 10;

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

interface Gait {
  tick: number;
  /** When it last bounced off a wall or faced the other way. */
  turnedAt: number | null;
  walking: boolean;
}

/** What a puppet does: the sticker state, and while that has nothing to say, how the fighter is moving. */
export function rigBehavior(state: StickerState, { tick, turnedAt, walking }: Gait): RigBehavior {
  if (state !== "idle") return state;
  if (turnedAt !== null && tick - turnedAt < TURN_TICKS) return "turn";
  return walking ? "walk" : "idle";
}
