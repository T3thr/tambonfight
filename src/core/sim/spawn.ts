import { zoneTraits } from "../gas/stats";
import { freshControl } from "../gas/status";
import { planSummons, promote, type SummonInfo } from "../gas/summons";
import { nearestSurface } from "../math/geometry";
import { createRng } from "../math/random";
import { cosStep, sinStep, TURN_STEPS } from "../math/trig";
import { length, normalize, rotate, type Vec2 } from "../math/vec2";
import type { EffectDef } from "../schema/gas";
import type { Combatant } from "../schema/roster";
import { BLINK_REACHES, SPOT_DIRECTIONS } from "./constants";
import type { Body, Cast, MatchState } from "./types";

type BodySpec = Pick<Body, "teamId" | "chirality" | "tags" | "stats" | "position" | "heading"> &
  Partial<Pick<Body, "ownerId" | "summon" | "abilities" | "traits">>;

/** Put a fighter in the arena, or a summon when `ownerId` is given. */
export function spawnBody(state: MatchState, spec: BodySpec): Body {
  const entityId = state.nextEntityId++;
  const body: Body = {
    ownerId: entityId,
    summon: null,
    abilities: [],
    ...spec,
    traits: [...(spec.traits ?? []), ...zoneTraits(state.registry.zoneEffects)],
    entityId,
    hp: spec.stats.maxHp,
    regenCarry: 0,
    velocity: { x: spec.heading.x * spec.stats.cruiseSpeed, y: spec.heading.y * spec.stats.cruiseSpeed },
    path: [spec.position],
    rng: createRng(`${state.seed}:${entityId}`),
    luck: [],
    contactCooldown: 0,
    speedFactor: 1,
    immobileTicks: 0,
    dash: null,
    trail: null,
    guard: null,
    windups: [],
    knockback: null,
    lane: { nx: 0, ny: 0, count: 0 },
    idleSince: state.tick,
    anchor: { at: spec.position, tick: state.tick },
    zones: [],
    statuses: [],
    control: freshControl(),
    allyHpShare: 1,
  };
  state.bodies.push(body);
  return body;
}

/* ─── Finding room ─────────────────────────────────────────── */

interface Spot {
  at: Vec2;
  direction: Vec2;
}

/**
 * Every place around `from` with room for a circle of `radius`, starting along `facing` and going round to
 * the side the body's chirality picks, so both halves of a mirrored map list them in the same order.
 */
function clearSpots(state: MatchState, from: Vec2, facing: Vec2, chirality: number, distance: number, radius: number): Spot[] {
  const { arena, solids } = state;
  const spots = Array.from({ length: SPOT_DIRECTIONS }, (_, i): Spot => {
    const step = i * (TURN_STEPS / SPOT_DIRECTIONS) * chirality;
    const direction = rotate(facing, cosStep(step), sinStep(step));
    return { at: { x: from.x + direction.x * distance, y: from.y + direction.y * distance }, direction };
  });
  return spots.filter(
    // The walls are one unit thick, so beyond them there would be room again.
    ({ at }) =>
      Math.abs(at.x) < arena.halfW &&
      Math.abs(at.y) < arena.halfH &&
      solids.every(({ collider }) => nearestSurface(collider, at.x, at.y).distance >= radius),
  );
}

/* ─── Summons ──────────────────────────────────────────────── */

function spawnSummon(
  state: MatchState,
  { chirality, ownerId, teamId }: Body,
  stats: Combatant,
  tags: readonly string[],
  summon: SummonInfo,
  spot: Spot,
): void {
  const traits = state.teams.find((team) => team.teamId === teamId)?.synergies ?? [];
  const spec = { ownerId, teamId, chirality, tags, stats, summon, traits };
  const { entityId } = spawnBody(state, { ...spec, position: spot.at, heading: spot.direction });
  state.events.push({ type: "SPAWN", tick: state.tick, entityId, ownerId, abilityId: summon.abilityId, at: spot.at });
}

/** Spawn as many as the caps allow, evenly around the caster. The rest of the cast promotes those already there. */
export function summonUnits(state: MatchState, caster: Body, cast: Cast, effect: Extract<EffectDef, { kind: "summon" }>): void {
  const { count, lifetimeTicks, maxAlive, unit } = effect;
  const order = { ownerId: caster.ownerId, teamId: caster.teamId, abilityId: cast.ability.id, count, maxAlive };
  const { spawn, merge } = planSummons(state.bodies, order, state.ruleset.summons);

  for (const body of merge) {
    promote(body, lifetimeTicks);
    state.events.push({ type: "PROMOTE", tick: state.tick, entityId: body.entityId, rank: body.summon?.rank ?? 0 });
  }
  const { chirality, heading, position, stats } = caster;
  const spots = clearSpots(state, position, heading, chirality, stats.radius + unit.radius, unit.radius);
  for (let i = 0; i < spawn; i++) {
    const spot = spots[Math.floor((i * spots.length) / spawn)] ?? { at: position, direction: heading };
    const summon = { abilityId: cast.ability.id, ticksLeft: lifetimeTicks, decoy: false, rank: 0 };
    spawnSummon(state, caster, unit, effect.tags ?? caster.tags, summon, spot);
  }
}

/** Remove summons whose time is up. Nobody is credited, and no teammate mourns them. */
export function expireSummons(state: MatchState): void {
  state.bodies = state.bodies.filter(({ entityId, position, summon }) => {
    if (!summon || --summon.ticksLeft > 0) return true;
    state.events.push({ type: "EXPIRE", tick: state.tick, entityId, at: position });
    return false;
  });
}

/* ─── Blink ────────────────────────────────────────────────── */

/** Leave a decoy and reappear elsewhere. Without a clear spot the caster stays put, and the decoy still appears. */
export function blink(state: MatchState, caster: Body, cast: Cast, effect: Extract<EffectDef, { kind: "blink_decoy" }>): void {
  const { heading, position: from, tags } = caster;
  const to = safestSpot(state, caster, effect.distance, effect.clearance);
  const summon = { abilityId: cast.ability.id, ticksLeft: effect.lifetimeTicks, decoy: true, rank: 0 };
  spawnSummon(state, caster, effect.unit, tags, summon, { at: from, direction: heading });
  if (!to) return;

  caster.position = to;
  // Not a move: with a path of one point nothing in between is swept, neither walls nor zones.
  caster.path = [to];
  caster.anchor = { at: to, tick: state.tick };
  caster.lane.count = 0;
  caster.dash = null;
  caster.knockback = null;
  state.events.push({ type: "BLINK", tick: state.tick, entityId: caster.entityId, from, to });
}

/** The clear spot furthest from any enemy, inside the ring if possible. The full distance is tried first. */
function safestSpot(state: MatchState, caster: Body, distance: number, clearance: number): Vec2 | null {
  const { chirality, heading, position, stats, teamId } = caster;
  const inward = normalize(-position.x, -position.y, heading);
  const enemies = state.bodies.filter((body) => body.teamId !== teamId);
  const danger = ({ x, y }: Vec2) => Math.min(...enemies.map((enemy) => length(enemy.position.x - x, enemy.position.y - y)));

  for (const reach of BLINK_REACHES) {
    const spots = clearSpots(state, position, inward, chirality, distance * reach, stats.radius + clearance).map(({ at }) => at);
    const inside = spots.filter((at) => length(at.x, at.y) <= state.ringRadius);
    const options = inside.length > 0 ? inside : spots;
    if (options.length > 0) return options.reduce((best, at) => (danger(at) > danger(best) ? at : best), options[0]!);
  }
  return null;
}
