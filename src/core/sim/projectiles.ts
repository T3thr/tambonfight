import { sweepSensor } from "../math/geometry";
import { normalize } from "../math/vec2";
import { TICK_SECONDS } from "./constants";
import { applyKnockback, queueDamage } from "./impact";
import { firstHit } from "./solids";
import type { Body, MatchState, Projectile } from "./types";

export function launchProjectile(state: MatchState, shot: Omit<Projectile, "entityId">): Projectile {
  const projectile = { ...shot, entityId: state.nextEntityId++ };
  state.projectiles.push(projectile);
  return projectile;
}

export function moveProjectiles(state: MatchState): void {
  state.projectiles = state.projectiles.filter((shot) => fly(state, shot));
}

/**
 * Fly one projectile for a tick and stop it at the first thing it meets. Returns whether it is still going.
 * The whole step is swept, so no speed carries it through a wall, a crate or a bodyguard, and the speed cap
 * on bodies does not apply to it.
 */
function fly(state: MatchState, shot: Projectile): boolean {
  const dx = shot.velocity.x * TICK_SECONDS;
  const dy = shot.velocity.y * TICK_SECONDS;
  const along = (t: number) => ({ x: shot.position.x + dx * t, y: shot.position.y + dy * t });
  const solid = firstHit(state.solids, shot.position, dx, dy, shot.radius);
  const { target, t } = firstEnemy(state, shot, dx, dy);
  const hit = { tick: state.tick, projectileId: shot.entityId };

  if (target && t <= (solid?.t ?? 1)) {
    state.events.push({ type: "PROJECTILE_HIT", ...hit, entityId: target.entityId, at: along(t) });
    queueDamage(state, target, shot.damage, "projectile", shot.ownerId);
    if (shot.impulse > 0) {
      const push = normalize(dx, dy, target.heading);
      applyKnockback(target, { x: push.x * shot.impulse, y: push.y * shot.impulse }, shot.ownerId);
    }
    return false;
  }
  if (solid) {
    for (const prop of solid.solids) if (prop.kind === "prop") prop.pendingDamage += shot.damage;
    state.events.push({ type: "PROJECTILE_BLOCKED", ...hit, at: along(solid.t), normal: { x: solid.nx, y: solid.ny } });
    return false;
  }
  shot.position = along(1);
  shot.ticksLeft -= 1;
  return shot.ticksLeft > 0;
}

/** First enemy on the way. Swept relative to that enemy's own motion this tick, so neither can skip past the other. */
function firstEnemy(state: MatchState, shot: Projectile, dx: number, dy: number): { target: Body | null; t: number } {
  let target: Body | null = null;
  let t = Infinity;
  for (const body of state.bodies) {
    if (body.teamId === shot.teamId) continue;
    const from = body.path[0]!;
    const circle = { x: from.x, y: from.y, ux: 1, uy: 0, hw: 0, hh: 0, r: body.stats.radius };
    const rx = dx - (body.position.x - from.x);
    const ry = dy - (body.position.y - from.y);
    const hit = sweepSensor(circle, shot.position.x, shot.position.y, rx, ry, shot.radius);
    if (hit && hit.t < t) {
      target = body;
      t = hit.t;
    }
  }
  return { target, t };
}
