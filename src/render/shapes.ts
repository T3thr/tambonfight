import { Graphics } from "pixi.js";
import type { Collider } from "../core/math/geometry";
import { createRng, nextFloat } from "../core/math/random";
import type { Vec2 } from "../core/math/vec2";
import { COLORS } from "./theme";

/** Trace a collider around (0, 0), unrotated and in stage pixels. `grow` widens it on every side. */
export function traceCollider(g: Graphics, { hh, hw, r }: Collider, unit: number, grow = 0): Graphics {
  const radius = r * unit + grow;
  const [w, h] = [hw * unit + radius, hh * unit + radius];
  return hw === 0 && hh === 0 ? g.circle(0, 0, radius) : g.roundRect(-w, -h, 2 * w, 2 * h, radius);
}

export const angleOf = ({ ux, uy }: Collider) => Math.atan2(uy, ux);

/** Add a dashed line along `points` to the current path. Stroke it afterwards. */
export function dashes(g: Graphics, points: readonly Vec2[], dash: number, gap: number, offset = 0): Graphics {
  const cycle = dash + gap;
  let at = ((offset % cycle) + cycle) % cycle;
  // A dash that bends around a corner stays one line. Cut at the corner, its round ends would show as beads.
  let drawing = false;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const span = Math.hypot(b.x - a.x, b.y - a.y);
    const spot = (d: number) => [a.x + ((b.x - a.x) * d) / span, a.y + ((b.y - a.y) * d) / span] as const;
    let d = 0;
    while (d < span) {
      const inDash = at < dash;
      const next = Math.min(span, d + (inDash ? dash : cycle) - at);
      if (inDash) (drawing ? g : g.moveTo(...spot(d))).lineTo(...spot(next));
      drawing = inDash;
      at = (at + next - d) % cycle;
      // Rounding can leave a sliver that would never advance.
      d = next + 1e-6;
    }
  }
  return g;
}

export function ellipsePoints(rx: number, ry = rx, count = 48): Vec2[] {
  return Array.from({ length: count + 1 }, (_, i) => {
    const angle = (i / count) * 2 * Math.PI;
    return { x: Math.cos(angle) * rx, y: Math.sin(angle) * ry };
  });
}

export const boxPoints = (w: number, h: number): Vec2[] => [
  { x: -w, y: -h },
  { x: w, y: -h },
  { x: w, y: h },
  { x: -w, y: h },
  { x: -w, y: -h },
];

/** Jagged lines spreading from (0, 0) over `spread` radians around `direction`. The same name always cracks the same way. */
export function cracks(g: Graphics, name: string, count: number, reach: number, direction = 0, spread = 2 * Math.PI): Graphics {
  const rng = createRng(name);
  for (let i = 0; i < count; i++) {
    const heading = direction + ((i + 0.2 + 0.6 * nextFloat(rng)) / count - 0.5) * spread;
    g.moveTo(0, 0);
    for (let step = 1; step <= 3; step++) {
      const angle = heading + (nextFloat(rng) - 0.5) * 0.7;
      const length = (reach * step * (0.75 + 0.25 * nextFloat(rng))) / 3;
      g.lineTo(Math.cos(angle) * length, Math.sin(angle) * length);
    }
  }
  return g;
}

/** The comic flash behind a hard hit. */
export function burst(g: Graphics, radius: number, fill: string, points = 11): Graphics {
  return g.star(0, 0, points, radius, radius * 0.56).fill(fill).stroke({ width: 7, color: COLORS.ink, join: "round" });
}
