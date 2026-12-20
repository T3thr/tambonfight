import { sweepSensor } from "../math/geometry";
import { normalize } from "../math/vec2";
import { landShot } from "./combat";
import { TICK_SECONDS } from "./constants";
import { firstHit } from "./solids";
import type { Body, MatchState, Projectile } from "./types";

type Shot = Omit<Projectile, "entityId" | "cast"> & Partial<Pick<Projectile, "cast">>;

export function launchProjectile(state: MatchState, shot: Shot): Projectile {
  const projectile: Projectile = { cast: null, ...shot, entityId: state.nextEntityId++ };
  state.projectiles.push(projectile);
  const { cast, entityId: projectileId, ownerId, position: at, radius, teamId, velocity } = projectile;
  const abilityId = cast?.ability.id ?? null;
  state.events.push({ type: "PROJECTILE_SPAWN", tick: state.tick, projectileId, ownerId, teamId, abilityId, at, velocity, radius });
  return projectile;
}

export function moveProjectiles(state: MatchState): void {
  state.projectiles = state.projectiles.filter((shot) => fly(state, shot));
  // Remembered only while more of the same cast is on its way.
  state.castHits = state.castHits.filter(({ castId }) => state.projectiles.some((shot) => shot.cast?.castId === castId));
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
    landShot(state, shot, target, normalize(dx, dy, target.heading));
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
