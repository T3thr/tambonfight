export interface Vec2 {
  x: number;
  y: number;
}

/** Lengths up to this count as zero. */
export const EPSILON = 1e-9;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Use this and never Math.hypot, whose rounding the language leaves to each engine. */
export function length(x: number, y: number): number {
  return Math.sqrt(x * x + y * y); // NOSONAR S7769: Math.hypot rounding is engine-dependent (docs/03 §1)
}

/** Unit vector along (x, y), or `fallback` when the input has no direction. */
export function normalize(x: number, y: number, fallback: Vec2): Vec2 {
  const len = length(x, y);
  return len > EPSILON ? { x: x / len, y: y / len } : { x: fallback.x, y: fallback.y };
}

export function rotate(v: Vec2, cos: number, sin: number): Vec2 {
  return { x: v.x * cos - v.y * sin, y: v.y * cos + v.x * sin };
}

/** Rotate by the angle whose tangent is `tan`, without trigonometry. Length is preserved. */
export function rotateByTan(v: Vec2, tan: number): Vec2 {
  const cos = 1 / Math.sqrt(1 + tan * tan);
  return rotate(v, cos, tan * cos);
}
