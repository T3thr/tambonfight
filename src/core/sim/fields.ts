import { rollAbility } from "../gas/abilities";
import { factor } from "../gas/stats";
import { liveTags } from "../gas/tags";
import { nearestSurface, pathTouches } from "../math/geometry";
import { normalize } from "../math/vec2";
import { giveFriendly, landCast } from "./combat";
import type { Body, Cast, Field, MatchState } from "./types";

/** Deploy a zone, or one node of a trail, where its caster stands. Its damage is rolled now: it may outlive the caster. */
export function deployField(state: MatchState, caster: Body, cast: Cast, radius: number, ticks: number): void {
  const { x, y } = caster.position;
  const hit = { attacker: liveTags(caster), defender: [], ability: cast.ability.tags };
  const r = radius * factor(caster, "zone_radius", hit, cast.ability.modifiers);
  const field: Field = {
    entityId: state.nextEntityId++,
    cast,
    collider: { x, y, ux: 1, uy: 0, hw: 0, hh: 0, r },
    damage: rollAbility(caster, cast.ability),
    ticksLeft: ticks,
    inside: [],
  };
  state.fields.push(field);
  report(state, "FIELD_SPAWN", field);
}

export function ageFields(state: MatchState): void {
  state.fields = state.fields.filter((field) => {
    if (--field.ticksLeft > 0) return true;
    report(state, "FIELD_EXPIRE", field);
    return false;
  });
}

function report(state: MatchState, type: "FIELD_SPAWN" | "FIELD_EXPIRE", { cast, collider, entityId: fieldId }: Field): void {
  const { ability, ownerId, teamId } = cast;
  const kind = ability.delivery.kind === "trail" ? "trail" : "zone";
  const at = { x: collider.x, y: collider.y };
  state.events.push({ type, tick: state.tick, fieldId, ownerId, teamId, abilityId: ability.id, at, radius: collider.r, kind });
}

/** Drop the trail nodes that are due. A trail lasts exactly as long as the dash it follows. */
export function layTrails(state: MatchState): void {
  for (const body of state.bodies) {
    if (!body.trail) continue;
    const { cast, nextNodeIn } = body.trail;
    const { delivery } = cast.ability;
    if (!body.dash || delivery.kind !== "trail") {
      body.trail = null;
      continue;
    }
    if (nextNodeIn === 0) deployField(state, body, cast, delivery.radius, delivery.nodeLifetimeTicks);
    body.trail.nextNodeIn = (nextNodeIn === 0 ? delivery.nodeIntervalTicks : nextNodeIn) - 1;
  }
}

/** Affect whoever came into a field this tick, anywhere along their way. Leaving and returning counts again. */
export function senseFields(state: MatchState): void {
  for (const field of state.fields) {
    for (const body of state.bodies) senseField(state, field, body);
  }
}

function senseField(state: MatchState, { cast, collider, damage, inside }: Field, body: Body): void {
  if (body.entityId === cast.casterId) return;
  const { heading, path, position, stats } = body;
  const was = inside.indexOf(body.entityId);
  const is = nearestSurface(collider, position.x, position.y).distance < stats.radius;
  if (is && was < 0) inside.push(body.entityId);
  if (!is && was >= 0) inside.splice(was, 1);
  if (was >= 0 || !(is || pathTouches(collider, path, stats.radius))) return;

  if (body.teamId === cast.teamId) giveFriendly(state, cast, body, "allies");
  else {
    const push = normalize(position.x - collider.x, position.y - collider.y, heading);
    landCast(state, cast, body, { base: damage, push, cause: "ability" });
  }
}
