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

/**
 * The sounds of one tick. A tick plays each sound once at most, as strongly as its strongest event: eight fighters
 * piling into each other make one bump, not twenty.
 *
 * `isFighter` tells a fighter's knockout, which gets the gong, from a summon's.
 */
export function cuesOf(events: readonly SimulationEvent[], abilities: readonly AbilityDef[], isFighter: (entityId: number) => boolean): Cue[] {
  const loudest = new Map<SoundName, number>();
  const add = (sound: SoundName, amount = 1) => loudest.set(sound, Math.max(amount, loudest.get(sound) ?? -Infinity));

  for (const event of events) {
    switch (event.type) {
      case "BODY_COLLISION":
      case "WALL_BOUNCE": {
        const amount = force(event.speed);
        if (amount > 0) add(event.type === "BODY_COLLISION" ? "bonk" : "knock", amount);
        break;
      }
      case "WALL_SLAM":
        add("slam", force(event.speed));
        break;
      case "PINBALL_BOUNCE":
        if (event.chain >= 2) add("pinball", event.chain);
        break;
      case "ABILITY_TELEGRAPH":
        if (event.cinematic) add("charge", event.ticks / 60);
        break;
      case "ABILITY_CAST": {
        const ability = abilities.find(({ id }) => id === event.abilityId);
        // A reaction such as a rage stack goes off too often to be heard every time.
        const sound = ability && isShowpiece(ability) ? CAST_SOUNDS[ability.delivery.kind]?.(ability) : undefined;
        if (sound) add(sound);
        break;
      }
      case "DODGE":
        add("dodge");
        break;
      case "PURGE":
        if (event.count >= 1) add("purge");
        break;
      case "BLINK":
        add("blink");
        break;
      case "PROP_SHATTER":
        add("shatter");
        break;
      case "HAZARD_STAGE":
        // docs/05 §1: a hazard warns with a sound as well as the floor marking.
        if (event.stage === "warning") add("alarm");
        break;
      case "KO":
        if (isFighter(event.entityId)) add("ko");
        break;
      case "MATCH_END":
        add("finish", event.winnerTeamId === null ? 0 : 1);
        break;
    }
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
