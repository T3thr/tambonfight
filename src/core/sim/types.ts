import type { Arena, Solid, Zone } from "../map/loader";
import type { Collider } from "../math/geometry";
import type { Rng } from "../math/random";
import type { Vec2 } from "../math/vec2";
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
}

/** A fighter or a summon. */
export interface Body {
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
  hp: number;
  position: Vec2;
  /** Always along `heading`. Change both through setVelocity. */
  velocity: Vec2;
  /** Unit direction of travel, kept while the body stands still. */
  heading: Vec2;
  /** Every point where this tick's route bent, first to last. path[0] is where the tick began. */
  path: Vec2[];
  rng: Rng;
  contactCooldown: number;
  /** Hard CC: coasts to a stop and stops steering, yet can still be shoved and slammed. */
  immobileTicks: number;
  dash: { speed: number; ticksLeft: number } | null;
  knockback: Knockback | null;
  /** Normal of the last solid it left, and how many in a row were parallel. */
  lane: { nx: number; ny: number; count: number };
  /** Hunting builds up from here: the last enemy contact, or a little later after a stuck escape. */
  idleSince: number;
  /** Where the stuck watchdog last saw progress. */
  anchor: { at: Vec2; tick: number };
  /** Ids of the zones its centre is in. */
  zones: string[];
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

export type DamageCause = "contact" | "wall_slam" | "pinball" | "projectile" | "hazard" | "ring";

export interface DamageEntry {
  entityId: number;
  /** Fighter to credit, or null for the map itself. */
  sourceId: number | null;
  cause: DamageCause;
  amount: number;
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

export type SimulationEvent = { tick: number } & (
  | { type: "WALL_BOUNCE"; entityId: number; at: Vec2; normal: Vec2; speed: number }
  | { type: "BODY_COLLISION"; entityIds: [number, number]; at: Vec2; normal: Vec2; speed: number }
  | ({ type: "WALL_SLAM"; normal: Vec2; speed: number } & Impact)
  | ({ type: "PINBALL_BOUNCE"; carrierId: number; chain: number } & Impact)
  | ({ type: "DAMAGE" } & DamageEntry)
  | { type: "KO"; entityId: number; at: Vec2 }
  | { type: "PROJECTILE_HIT"; projectileId: number; entityId: number; at: Vec2 }
  | { type: "PROJECTILE_BLOCKED"; projectileId: number; at: Vec2; normal: Vec2 }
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
  teams: { teamId: number; maxHp: number }[];
  result: MatchResult | null;
  /** This tick's events. */
  events: SimulationEvent[];
  checksums: Checksum[];
}
