import { hasTag } from "../core/gas/tags";
import type { AbilityDef } from "../core/schema/gas";
import type { SimulationEvent } from "../core/sim/types";
import { isShowpiece } from "../render/sticker-pose";
import { INTRO, type IntroTimeline } from "../studio/intro";
import { SOUNDS, type SoundName } from "./cues";

/** One sound to play, and how strongly. */
export interface Cue {
  sound: SoundName;
  amount: number;
}

/** Speeds in world units a second. A touch slower than this makes no sound, and from the top one up every hit is as loud. */
const QUIET_SPEED = 1.2;
const LOUD_SPEED = 10;
const force = (speed: number) => Math.min(1, Math.max(0, (speed - QUIET_SPEED) / (LOUD_SPEED - QUIET_SPEED)));

type Delivery = AbilityDef["delivery"]["kind"];

/** What a cast sounds like follows from how it reaches others, and its tags. */
const CAST_SOUNDS: Record<Delivery, ((ability: AbilityDef) => SoundName) | null> = {
  projectiles: ({ tags }) => (hasTag(tags, "trait.weapon") ? "blast" : "beam"),
  dash: () => "dash",
  zone: ({ tags }) => (hasTag(tags, "trait.toxin") ? "splash" : "drop"),
  burst: () => "swing",
  self: ({ effects }) => (effects.some(({ kind }) => kind === "summon") ? "call" : "boost"),
  // A trail follows its dash, which has been heard already.
  trail: null,
};

const cue = (sound: SoundName, amount = 1): Cue => ({ sound, amount });
const cueIf = (heard: boolean, sound: SoundName, amount = 1): Cue | undefined => (heard ? cue(sound, amount) : undefined);

/** A cast is heard only for a showpiece: a reaction such as a rage stack goes off too often to be heard every time. */
function castCue(abilityId: string, abilities: readonly AbilityDef[]): Cue | undefined {
  const ability = abilities.find(({ id }) => id === abilityId);
  if (!ability || !isShowpiece(ability)) return undefined;
  const sound = CAST_SOUNDS[ability.delivery.kind]?.(ability);
  return sound ? cue(sound) : undefined;
}

/** The one sound an event makes, if any. */
function cueOfEvent(event: SimulationEvent, abilities: readonly AbilityDef[], isFighter: (entityId: number) => boolean): Cue | undefined {
  switch (event.type) {
    case "BODY_COLLISION":
    case "WALL_BOUNCE": {
      const amount = force(event.speed);
      return cueIf(amount > 0, event.type === "BODY_COLLISION" ? "bonk" : "knock", amount);
    }
    case "WALL_SLAM":
      return cue("slam", force(event.speed));
    case "PINBALL_BOUNCE":
      return cueIf(event.chain >= 2, "pinball", event.chain);
    case "ABILITY_TELEGRAPH":
      return cueIf(event.cinematic, "charge", event.ticks / 60);
    case "ABILITY_CAST":
      return castCue(event.abilityId, abilities);
    case "DODGE":
      return cue("dodge");
    case "PURGE":
      return cueIf(event.count >= 1, "purge");
    case "BLINK":
      return cue("blink");
    case "PROP_SHATTER":
      return cue("shatter");
    case "HAZARD_STAGE":
      // docs/05 §1: a hazard warns with a sound as well as the floor marking.
      return cueIf(event.stage === "warning", "alarm");
    case "KO":
      return cueIf(isFighter(event.entityId), "ko");
    case "MATCH_END":
      return cue("finish", event.winnerTeamId === null ? 0 : 1);
    default:
      return undefined;
  }
}

/**
 * The sounds of one tick. A tick plays each sound once at most, as strongly as its strongest event: eight fighters
 * piling into each other make one bump, not twenty.
 *
 * `isFighter` tells a fighter's knockout, which gets the gong, from a summon's.
 */
export function cuesOf(events: readonly SimulationEvent[], abilities: readonly AbilityDef[], isFighter: (entityId: number) => boolean): Cue[] {
  const loudest = new Map<SoundName, number>();
  for (const event of events) {
    const heard = cueOfEvent(event, abilities, isFighter);
    if (heard) loudest.set(heard.sound, Math.max(heard.amount, loudest.get(heard.sound) ?? -Infinity));
  }
  return [...loudest].map(([sound, amount]) => ({ sound, amount }));
}

/** The intro's sounds, each at its moment from the start of the intro: a tick for every move of the light, a coin for every lock, and the slam. */
export function introCues({ hops, locks }: IntroTimeline): (Cue & { at: number })[] {
  const lockTimes = [...new Set(locks.map(({ at }) => at))];
  const cues: (Cue & { at: number })[] = [
    ...hops.map(({ at }, i) => ({ at, sound: "hop" as const, amount: i / Math.max(1, hops.length - 1) })),
    ...lockTimes.map((at, i) => ({ at, sound: "lock" as const, amount: i / Math.max(1, lockTimes.length - 1) })),
    { at: INTRO.slam, sound: "versus", amount: 1 },
  ];
  return cues.sort((a, b) => a.at - b.at);
}

export function playCue(ctx: BaseAudioContext, atTime: number, out: AudioNode, { amount, sound }: Cue): void {
  SOUNDS[sound](ctx, atTime, out, amount);
}
