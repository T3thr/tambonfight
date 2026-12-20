import { clamp, EPSILON, length, type Vec2 } from "./vec2";

/**
 * The one collision primitive: a box of half extents (hw, hh) centred on (x, y), its long axis along the
 * unit vector (ux, uy), grown outward by `r`. A circle has hw = hh = 0, a capsule has hh = 0, and a
 * rounded AABB has axis (1, 0).
 */
export interface Collider {
  x: number;
  y: number;
  ux: number;
  uy: number;
  hw: number;
  hh: number;
  r: number;
}

/** Surfaces closer than this are touching. It absorbs the rounding left by stopping exactly at a contact. */
export const SKIN = 1e-9;

export interface SurfacePoint {
  /** Signed distance to the surface, negative inside. */
  distance: number;
  /** Outward normal. Zero at a dead centre, where no side is nearer than the other. */
  nx: number;
  ny: number;
}

export function nearestSurface(c: Collider, px: number, py: number): SurfacePoint {
  const ox = px - c.x;
  const oy = py - c.y;
  const lx = ox * c.ux + oy * c.uy;
  const ly = oy * c.ux - ox * c.uy;
  const ex = lx - clamp(lx, -c.hw, c.hw);
  const ey = ly - clamp(ly, -c.hh, c.hh);
  const reach = length(ex, ey);

  let distance = reach - c.r;
  let nx = ex / reach;
  let ny = ey / reach;
  if (reach <= EPSILON) {
    // Inside the core box: the nearest way out is through the closer pair of faces.
    const depthX = c.hw - Math.abs(lx);
    const depthY = c.hh - Math.abs(ly);
    const throughX = depthX < depthY;
    distance = -(throughX ? depthX : depthY) - c.r;
    nx = throughX ? Math.sign(lx) : 0;
    ny = throughX ? 0 : Math.sign(ly);
  }
  return { distance, nx: nx * c.ux - ny * c.uy, ny: nx * c.uy + ny * c.ux };
}

export interface Hit {
  /** Fraction of the move completed at contact, in [0, 1]. */
  t: number;
  nx: number;
  ny: number;
}

/** When a point moving along one axis is inside [-half, half], as [enter, exit] fractions of the move. */
function slab(from: number, move: number, half: number): [number, number] {
  if (move === 0) return Math.abs(from) < half ? [-Infinity, Infinity] : [Infinity, -Infinity];
  const a = (-half - from) / move;
  const b = (half - from) / move;
  return a < b ? [a, b] : [b, a];
}

/**
 * Earliest contact of a circle moving by (dx, dy), or null. A radius of 0 is a raycast.
 *
 * Growing a box by a circle rounds its corners, so a hit in a corner region is settled against the corner
 * arc. Treating the grown box as square would bounce bodies off thin air, up to 0.41 radii from the corner.
 */
export function sweepCircle(c: Collider, px: number, py: number, dx: number, dy: number, radius: number): Hit | null {
  const start = nearestSurface(c, px, py);
  if (start.distance <= radius + SKIN) {
    // Already touching. The shape is convex, so only motion into the surface can hit it.
    return dx * start.nx + dy * start.ny < 0 ? { t: 0, nx: start.nx, ny: start.ny } : null;
  }

  const ox = px - c.x;
  const oy = py - c.y;
  const lx = ox * c.ux + oy * c.uy;
  const ly = oy * c.ux - ox * c.uy;
  const vx = dx * c.ux + dy * c.uy;
  const vy = dy * c.ux - dx * c.uy;
  const r = c.r + radius;

  const [inX, outX] = slab(lx, vx, c.hw + r);
  const [inY, outY] = slab(ly, vy, c.hh + r);
  let t = Math.max(inX, inY, 0);
  if (t > Math.min(outX, outY, 1)) return null;

  let nx = inX > inY ? -Math.sign(vx) : 0;
  let ny = inX > inY ? 0 : -Math.sign(vy);
  const hx = lx + vx * t;
  const hy = ly + vy * t;
  if (Math.abs(hx) > c.hw && Math.abs(hy) > c.hh) {
    const arc = cornerArcHit(lx - (hx > 0 ? c.hw : -c.hw), ly - (hy > 0 ? c.hh : -c.hh), vx, vy, r);
    if (!arc) return null;
    t = arc.t;
    nx = arc.nx;
    ny = arc.ny;
  }
  return { t, nx: nx * c.ux - ny * c.uy, ny: nx * c.uy + ny * c.ux };
}

/** Contact with a corner arc of radius r, from (fx, fy) relative to the corner, in local unrotated axes. */
function cornerArcHit(fx: number, fy: number, vx: number, vy: number, r: number): Hit | null {
  const a = vx * vx + vy * vy;
  const b = fx * vx + fy * vy;
  const discriminant = b * b - a * (fx * fx + fy * fy - r * r);
  if (b >= 0 || discriminant <= 0) return null;
  const t = (-b - Math.sqrt(discriminant)) / a;
  if (t > 1) return null;
  return { t, nx: (fx + vx * t) / r, ny: (fy + vy * t) / r };
}

/** sweepCircle for sensors: solids let an overlapping circle leave, but a sensor has been touched at once. */
export function sweepSensor(c: Collider, px: number, py: number, dx: number, dy: number, radius: number): Hit | null {
  const start = nearestSurface(c, px, py);
  if (start.distance < radius) return { t: 0, nx: start.nx, ny: start.ny };
  return sweepCircle(c, px, py, dx, dy, radius);
}

/**
 * Whether a circle that followed `path` touched the collider anywhere along it, so a body that crossed a
 * thin zone or bounced out of it within one tick still counts.
 */
export function pathTouches(c: Collider, path: readonly Vec2[], radius: number): boolean {
  return path.some((from, i) => {
    const to = path[i + 1] ?? from;
    return sweepSensor(c, from.x, from.y, to.x - from.x, to.y - from.y, radius) !== null;
  });
}
