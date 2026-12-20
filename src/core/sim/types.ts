import type { Registry } from "../gas/registry";
import type { SummonInfo } from "../gas/summons";
import type { Unit } from "../gas/types";
import type { Arena, Solid, Zone } from "../map/loader";
import type { Collider } from "../math/geometry";
import type { Rng } from "../math/random";
import type { Vec2 } from "../math/vec2";
import type { AbilityDef, Modifier } from "../schema/gas";
import type { HazardDef } from "../schema/map";
import type { Combatant } from "../schema/roster";
import type { RulesetConfig } from "../schema/ruleset";

export interface Knockback {
  /** Entity credited with whatever the shove leads to. null for a hazard. */
  sourceId: number | null;
  ticksLeft: number;
  /** Teammates hit so far along this chain. */
  chain: number;
  /** One slam per shove, or an alley of minimum width would pay out on every ricochet. */
  slammed: boolean;
  /** The shover's wall-slam bonus, fixed at the moment of the shove. */
  slamFactor: number;
}

/** One use of an ability. Whatever it leaves in the arena refers back to it, even after the caster falls. */
export interface Cast {
  castId: number;
  ability: AbilityDef;
  casterId: number;
  /** Fighter to credit. */
  ownerId: number;
  teamId: number;
}

export type TriggerEvent = Extract<AbilityDef["trigger"], { kind: "event" }>["on"];

/** Something that happened to a body which one of its abilities answers. Answered in step 4 of the next tick. */
export interface Reaction {
  entityId: number;
  on: TriggerEvent;
  /** The other party, if there is one. */
  otherId: number | null;
}

export interface AbilitySlot {
  ability: AbilityDef;
  charge: number;
  uses: number;
}

/** A cast whose telegraph is showing. */
export interface Windup {
  cast: Cast;
  ticksLeft: number;
  otherId: number | null;
}

/** A fighter or a summon. */
export interface Body extends Unit {
  entityId: number;
  teamId: number;
  /** The fighter it belongs to. A fighter owns itself. */
  ownerId: number;
  /**
   * Which way it turns whenever a rule has to pick a side: flipped for odd spawn slots on mirrored maps,
   * the same for everyone on point-symmetric ones, because half a turn does not reverse left and right.
   */
  chirality: 1 | -1;
  /** Shared with the roster and with every copy of the same fighter: replace it, never write into it. */
  tags: readonly string[];
  stats: Readonly<Combatant>;
  /** null for a fighter. */
  summon: SummonInfo | null;
  hp: number;
  /** Part of a hit point regenerated, or lost, so far. */
  regenCarry: number;
  position: Vec2;
  /** Always along `heading`. Change both through setVelocity. */
  velocity: Vec2;
  /** Unit direction of travel, kept while the body stands still. */
  heading: Vec2;
  /** Every point where this tick's route bent, first to last. path[0] is where the tick began. */
  path: Vec2[];
  rng: Rng;
  luck: number[];
  contactCooldown: number;
  /** Multiplies its cruise speed. Worked out in step 3 of every tick. */
  speedFactor: number;
  /** Hard CC: coasts to a stop and stops steering, yet can still be shoved and slammed. */
  immobileTicks: number;
  /** `cast` lands on the first enemy it touches. */
  dash: { speed: number; ticksLeft: number; cast: Cast | null } | null;
  /** Lays trail nodes for as long as it dashes. */
  trail: { cast: Cast; nextNodeIn: number } | null;
  /** Negates that many hostile attacks. */
  guard: { charges: number; ticksLeft: number } | null;
  abilities: AbilitySlot[];
  windups: Windup[];
  knockback: Knockback | null;
  /** Normal of the last solid it left, and how many in a row were parallel. */
  lane: { nx: number; ny: number; count: number };
  /** Hunting builds up from here: the last enemy contact, or a little later after a stuck escape. */
  idleSince: number;
  /** Where the stuck watchdog last saw progress. */
  anchor: { at: Vec2; tick: number };
  /** The map zones its centre is in. */
  zones: { id: string; tag: string }[];
}

export interface Projectile {
  entityId: number;
  ownerId: number;
  teamId: number;
  position: Vec2;
  velocity: Vec2;
  radius: number;
  damage: number;
  impulse: number;
  ticksLeft: number;
  /** null for a plain shot. */
  cast: Cast | null;
}

/** A deployed zone or one node of a trail. */
export interface Field {
  entityId: number;
  cast: Cast;
  collider: Collider;
  damage: number;
  ticksLeft: number;
  /** Who is in it now. Its effects land on entry, not on every tick spent inside. */
  inside: number[];
}

export type HazardStage = "idle" | "warning" | "active" | "recovery";

export interface Hazard {
  def: HazardDef;
  collider: Collider;
  startTick: number;
  stage: HazardStage;
  /** Entities already hit during this active stage. */
  struck: number[];
}

export type DamageCause = "contact" | "wall_slam" | "pinball" | "projectile" | "ability" | "status" | "hazard" | "ring";

export interface DamageEntry {
  entityId: number;
  /** Fighter to credit, or null for the map itself. */
  sourceId: number | null;
  cause: DamageCause;
  amount: number;
  /** The ability it came from. Left out when there was none, as with a bump, a slam or the ring. */
  abilityId?: string;
}

export interface MatchResult {
  /** null is a draw. */
  winnerTeamId: number | null;
  reason: "knockout" | "time_limit";
  endTick: number;
}

interface Impact {
  entityId: number;
  /** Fighter credited with the shove, or null for a hazard. */
  sourceId: number | null;
  at: Vec2;
  damage: number;
}

interface ZoneCrossing {
  entityId: number;
  zoneId: string;
  tag: string;
}

interface StatusChange {
  entityId: number;
  sourceId: number;
  statusId: string;
}

interface FieldChange {
  fieldId: number;
  ownerId: number;
  teamId: number;
  abilityId: string;
  at: Vec2;
  radius: number;
  kind: "zone" | "trail";
}

export type SimulationEvent = { tick: number } & (
  | { type: "WALL_BOUNCE"; entityId: number; at: Vec2; normal: Vec2; speed: number }
  | { type: "BODY_COLLISION"; entityIds: [number, number]; at: Vec2; normal: Vec2; speed: number }
  | ({ type: "WALL_SLAM"; normal: Vec2; speed: number } & Impact)
  | ({ type: "PINBALL_BOUNCE"; carrierId: number; chain: number } & Impact)
  | ({ type: "DAMAGE" } & DamageEntry)
  | { type: "HEAL"; entityId: number; amount: number }
  | { type: "KO"; entityId: number; at: Vec2 }
  | { type: "ABILITY_TELEGRAPH"; entityId: number; abilityId: string; castId: number; ticks: number; cinematic: boolean }
  | { type: "ABILITY_CAST"; entityId: number; abilityId: string; castId: number; at: Vec2; aim: Vec2 }
  | ({ type: "STATUS_APPLIED" } & StatusChange)
  | ({ type: "STATUS_RESISTED" } & StatusChange)
  /** Ran out, or was used up by a hit: one for each instance. A purge reports itself with PURGE. */
  | { type: "STATUS_EXPIRED"; entityId: number; statusId: string }
  | { type: "PURGE"; entityId: number; sourceId: number; count: number }
  | { type: "DODGE"; entityId: number; attackerId: number }
  | { type: "BLINK"; entityId: number; from: Vec2; to: Vec2 }
  | { type: "SPAWN"; entityId: number; ownerId: number; abilityId: string; at: Vec2 }
  | { type: "PROMOTE"; entityId: number; rank: number }
  | { type: "EXPIRE"; entityId: number; at: Vec2 }
  | {
      type: "PROJECTILE_SPAWN";
      projectileId: number;
      ownerId: number;
      teamId: number;
      /** null for a plain shot. */
      abilityId: string | null;
      at: Vec2;
      velocity: Vec2;
      radius: number;
    }
  | { type: "PROJECTILE_HIT"; projectileId: number; entityId: number; at: Vec2 }
  | { type: "PROJECTILE_BLOCKED"; projectileId: number; at: Vec2; normal: Vec2 }
  | ({ type: "FIELD_SPAWN" } & FieldChange)
  | ({ type: "FIELD_EXPIRE" } & FieldChange)
  | { type: "PROP_SHATTER"; propId: string; at: Vec2 }
  | ({ type: "ZONE_ENTER" } & ZoneCrossing)
  | ({ type: "ZONE_EXIT" } & ZoneCrossing)
  | { type: "HAZARD_STAGE"; hazardId: string; stage: HazardStage }
  | { type: "STUCK_ESCAPE"; entityId: number; at: Vec2; heading: Vec2 }
  | { type: "MATCH_END"; winnerTeamId: number | null; reason: MatchResult["reason"] }
);

export interface Checksum {
  tick: number;
  hash: number;
}

/** Plain data only, with no closures or class instances: it is hashed, cloned and posted to workers as it is. */
export interface MatchState {
  engineVersion: string;
  seed: string;
  tick: number;
  ruleset: RulesetConfig;
  arena: Pick<Arena, "halfW" | "halfH">;
  solids: Solid[];
  zones: Zone[];
  hazards: Hazard[];
  ringRadius: number;
  /** Ascending entityId, always: pairs are resolved in this order. Knocked-out bodies are removed. */
  bodies: Body[];
  projectiles: Projectile[];
  nextEntityId: number;
  /** Pairs that touched within the last CONTACT_REARM_TICKS. */
  contacts: { a: number; b: number; tick: number }[];
  /** Lands together at the end of the tick, so two fighters can knock each other out. */
  pendingDamage: DamageEntry[];
  pendingHeals: { entityId: number; amount: number }[];
  fields: Field[];
  /** Whom the casts still in flight have hit, so a burst of pellets stuns once and one dodge avoids all of it. */
  castHits: {
    castId: number;
    entityId: number;
    /** The first pellet landed. Stays true if a later one is dodged, so the caster is rewarded only once. */
    landed: boolean;
    /** The rest of the cast passes this target by. */
    dodged: boolean;
  }[];
  nextCastId: number;
  reactions: Reaction[];
  registry: Registry;
  /** `synergies` are the bonuses the team earned in the draft. They outlast the fighters who earned them. */
  teams: { teamId: number; maxHp: number; synergies: Modifier[] }[];
  result: MatchResult | null;
  /** This tick's events. */
  events: SimulationEvent[];
  checksums: Checksum[];
}
