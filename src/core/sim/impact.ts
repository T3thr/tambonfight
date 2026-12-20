import { clamp, length, normalize, type Vec2 } from "../math/vec2";
import {
  KNOCKBACK_TICKS,
  MAX_SPEED_ABSOLUTE,
  MAX_SPEED_FACTOR,
  PINBALL_BASE_DAMAGE,
  PINBALL_MAX_CHAIN,
  WALL_SLAM_BASE_DAMAGE,
  WALL_SLAM_FORCE_MAX,
  WALL_SLAM_FORCE_MIN,
  WALL_SLAM_MIN_SPEED,
  WALL_SLAM_REF_SPEED,
} from "./constants";
import type { SolidHit } from "./solids";
import type { Body, DamageCause, Knockback, MatchState, TriggerEvent } from "./types";

export function bodyById(state: MatchState, entityId: number | null): Body | null {
  return state.bodies.find((body) => body.entityId === entityId) ?? null;
}

/** Note an event for a body that has an ability to answer it. Several at once from the same party count as one. */
export function raise(state: MatchState, entityId: number | null, on: TriggerEvent, otherId: number | null): void {
  const slots = bodyById(state, entityId)?.abilities ?? [];
  const listens = slots.some(({ ability: { trigger } }) => trigger.kind === "event" && trigger.on === on);
  if (entityId === null || !listens) return;
  const known = state.reactions.some((one) => one.entityId === entityId && one.on === on && one.otherId === otherId);
  if (!known) state.reactions.push({ entityId, on, otherId });
}

export function queueDamage(
  state: MatchState,
  target: Body,
  amount: number,
  cause: DamageCause,
  sourceId: number | null,
  abilityId?: string,
): void {
  if (amount <= 0) return;
  state.pendingDamage.push({ entityId: target.entityId, sourceId, cause, amount, ...(abilityId && { abilityId }) });
}

/** Its own pace, with every buff and slow. */
export function cruiseSpeed(body: Body): number {
  return body.stats.cruiseSpeed * body.speedFactor;
}

/** The speed a body is trying to reach. */
export function targetSpeed(body: Body): number {
  if (body.immobileTicks > 0) return 0;
  return body.dash ? body.dash.speed : cruiseSpeed(body);
}

function speedCap(body: Body): number {
  return Math.min(MAX_SPEED_ABSOLUTE, Math.max(targetSpeed(body), body.stats.cruiseSpeed) * MAX_SPEED_FACTOR);
}

/** Set the velocity, held to the body's cap, and point the heading along it. */
export function setVelocity(body: Body, x: number, y: number): void {
  const heading = normalize(x, y, body.heading);
  const speed = Math.min(length(x, y), speedCap(body));
  body.heading = heading;
  body.velocity = { x: heading.x * speed, y: heading.y * speed };
}

export function newKnockback(sourceId: number | null, slamFactor = 1): Knockback {
  return { sourceId, ticksLeft: KNOCKBACK_TICKS, chain: 0, slammed: false, slamFactor };
}

/** Shove a body: lighter ones fly further. Interrupts a dash. */
export function applyKnockback(body: Body, impulse: Vec2, sourceId: number | null, slamFactor = 1): void {
  body.dash = null;
  body.knockback = newKnockback(sourceId, slamFactor);
  setVelocity(body, body.velocity.x + impulse.x / body.stats.mass, body.velocity.y + impulse.y / body.stats.mass);
}

/** Extra damage for a shoved body that meets a wall or obstacle at speed. `inbound` is its speed into the surface. */
export function wallSlam(state: MatchState, body: Body, hit: SolidHit, inbound: number): void {
  const shove = body.knockback;
  if (!shove || shove.slammed || inbound < WALL_SLAM_MIN_SPEED) return;
  shove.slammed = true;
  const force = clamp((inbound - WALL_SLAM_MIN_SPEED) / WALL_SLAM_REF_SPEED, WALL_SLAM_FORCE_MIN, WALL_SLAM_FORCE_MAX);
  // Rounded once, after every multiplier, so hit points stay whole and the ruleset scale is exact.
  const scaled = WALL_SLAM_BASE_DAMAGE * force * body.stats.mass * state.ruleset.impactMultiplier * shove.slamFactor;
  const damage = Math.max(1, Math.floor(scaled));
  queueDamage(state, body, damage, "wall_slam", shove.sourceId);
  raise(state, shove.sourceId, "on_wall_slam", body.entityId);
  state.events.push({
    type: "WALL_SLAM",
    tick: state.tick,
    entityId: body.entityId,
    sourceId: shove.sourceId,
    at: { x: body.position.x - hit.nx * body.stats.radius, y: body.position.y - hit.ny * body.stats.radius },
    normal: { x: hit.nx, y: hit.ny },
    speed: inbound,
    damage,
  });
}

/** A shoved body that ploughs into a teammate hurts it, passes the shove on and raises the chain. */
export function pinball(state: MatchState, a: Body, b: Body, at: Vec2): void {
  const fromA = a.knockback;
  const fromB = b.knockback;
  const chain = Math.max(fromA?.chain ?? 0, fromB?.chain ?? 0) + 1;
  if (chain > PINBALL_MAX_CHAIN) return;
  for (const [carrier, target, shove] of [
    [a, b, fromA],
    [b, a, fromB],
  ] as const) {
    if (!shove) continue;
    const damage = Math.max(1, Math.floor(PINBALL_BASE_DAMAGE * chain * state.ruleset.impactMultiplier));
    queueDamage(state, target, damage, "pinball", shove.sourceId);
    raise(state, shove.sourceId, "on_pinball_bounce", target.entityId);
    shove.chain = chain;
    if (!target.knockback) {
      target.dash = null;
      // The time left carries over, so a chain cannot outlive the shove that started it.
      target.knockback = { ...shove, slammed: false };
    }
    state.events.push({
      type: "PINBALL_BOUNCE",
      tick: state.tick,
      entityId: target.entityId,
      carrierId: carrier.entityId,
      sourceId: shove.sourceId,
      at,
      chain,
      damage,
    });
  }
}
