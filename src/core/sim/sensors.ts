import { hasTag } from "../gas/tags";
import { nearestSurface, pathTouches } from "../math/geometry";
import { length, normalize } from "../math/vec2";
import { applyKnockback, queueDamage, raise } from "./impact";
import type { Zone } from "../map/loader";
import type { Body, Hazard, HazardStage, MatchState } from "./types";

/** Tag zones follow a body's centre. A zone crossed within a single tick reports both the entry and the exit. */
export function senseZones(state: MatchState): void {
  for (const body of state.bodies) {
    for (const zone of state.zones) senseZone(state, body, zone);
  }
}

function senseZone(state: MatchState, body: Body, { id, tag, collider }: Zone): void {
  const was = body.zones.some((zone) => zone.id === id);
  const is = nearestSurface(collider, body.position.x, body.position.y).distance < 0;
  const event = { tick: state.tick, entityId: body.entityId, zoneId: id, tag };
  const entered = !was && (is || pathTouches(collider, body.path, 0));
  if (entered) {
    state.events.push({ type: "ZONE_ENTER", ...event });
    raise(state, body.entityId, "on_zone_enter", null);
  }
  if ((was || entered) && !is) state.events.push({ type: "ZONE_EXIT", ...event });
  if (is && !was) body.zones.push({ id, tag });
  if (was && !is) body.zones = body.zones.filter((zone) => zone.id !== id);
}

/* ─── Signature hazards ────────────────────────────────────── */

function stageAt({ def, startTick }: Hazard, tick: number): HazardStage {
  const { warningTicks, activeTicks, recoveryTicks, repeats } = def;
  const cycle = warningTicks + activeTicks + recoveryTicks;
  const since = tick - startTick;
  if (since < 0 || since >= cycle * repeats) return "idle";
  const at = since % cycle;
  if (at < warningTicks) return "warning";
  return at < warningTicks + activeTicks ? "active" : "recovery";
}

export function advanceHazards(state: MatchState): void {
  for (const hazard of state.hazards) {
    const stage = stageAt(hazard, state.tick);
    if (stage === hazard.stage) continue;
    hazard.stage = stage;
    hazard.struck = [];
    state.events.push({ type: "HAZARD_STAGE", tick: state.tick, hazardId: hazard.def.id, stage });
  }
}

/** Hit whoever an active hazard touches, once per active stage. */
export function strikeWithHazards(state: MatchState): void {
  for (const hazard of state.hazards) {
    if (hazard.stage !== "active") continue;
    const { def, collider, startTick, struck } = hazard;
    const { activeTicks, recoveryTicks, travel, warningTicks } = def;
    const done = ((state.tick - startTick) % (warningTicks + activeTicks + recoveryTicks)) - warningTicks;
    const here = {
      ...collider,
      x: collider.x + (travel.x * done) / activeTicks,
      y: collider.y + (travel.y * done) / activeTicks,
    };
    for (const body of state.bodies) {
      if (struck.includes(body.entityId) || def.immuneTags.some((rule) => hasTag(body.tags, rule))) continue;
      // The hazard's own step this tick is the body moving the other way past a still hazard.
      const { x, y } = body.position;
      const route = [...body.path, { x: x - travel.x / activeTicks, y: y - travel.y / activeTicks }];
      if (!pathTouches(here, route, body.stats.radius)) continue;
      struck.push(body.entityId);
      queueDamage(state, body, def.damage, "hazard", null);
      if (def.impulse > 0) {
        const push = normalize(travel.x, travel.y, normalize(x - here.x, y - here.y, body.heading));
        applyKnockback(body, { x: push.x * def.impulse, y: push.y * def.impulse }, null);
      }
    }
  }
}

/* ─── Shrinking ring ───────────────────────────────────────── */

/** The ring is a sensor and not a wall: closing in as a solid would crush bodies against obstacles. */
export function pulseRing(state: MatchState): void {
  const { startTick, pulseTicks, pulseDamage } = state.ruleset.ring;
  if (state.tick < startTick || (state.tick - startTick) % pulseTicks !== 0) return;
  for (const body of state.bodies) {
    if (length(body.position.x, body.position.y) > state.ringRadius) {
      queueDamage(state, body, pulseDamage, "ring", null);
    }
  }
}
