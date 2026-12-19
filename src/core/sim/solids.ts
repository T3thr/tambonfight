import type { Solid } from "../map/loader";
import { sweepCircle, type Hit } from "../math/geometry";
import { normalize, type Vec2 } from "../math/vec2";

export interface SolidHit extends Hit {
  solids: Solid[];
}

/**
 * First solid a moving circle meets. Surfaces met at the very same instant act as one with their normals
 * combined, so the outcome never depends on list order, which is reversed on the mirrored side of a map.
 */
export function firstHit(solids: Solid[], from: Vec2, dx: number, dy: number, radius: number): SolidHit | null {
  let first: SolidHit | null = null;
  for (const solid of solids) {
    const hit = sweepCircle(solid.collider, from.x, from.y, dx, dy, radius);
    if (!hit || (first && hit.t > first.t)) continue;
    if (first && hit.t === first.t) {
      first.nx += hit.nx;
      first.ny += hit.ny;
      first.solids.push(solid);
    } else {
      first = { ...hit, solids: [solid] };
    }
  }
  if (first && first.solids.length > 1) {
    // Squeezed between opposite faces the normals cancel, and the only way out is back.
    const normal = normalize(first.nx, first.ny, normalize(-dx, -dy, { x: 0, y: 0 }));
    first.nx = normal.x;
    first.ny = normal.y;
  }
  return first;
}

/** Whether a circle of `radius` could travel straight from one point to the other. A radius of 0 is a plain ray. */
export function hasLineOfSight(solids: Solid[], from: Vec2, to: Vec2, radius: number): boolean {
  return solids.every(
    ({ blocksLos, collider }) =>
      !blocksLos || sweepCircle(collider, from.x, from.y, to.x - from.x, to.y - from.y, radius) === null,
  );
}
