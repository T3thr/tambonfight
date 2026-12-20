import { describe, expect, it } from "vitest";
import { nearestSurface, pathTouches, sweepCircle, type Collider } from "../src/core/math/geometry";
import { createRng, nextFloat, nextInt, nextSigned, type Rng } from "../src/core/math/random";
import { cosStep, sinStep } from "../src/core/math/trig";

const circle: Collider = { x: 0, y: 0, ux: 1, uy: 0, hw: 0, hh: 0, r: 0.5 };
const wall: Collider = { x: 0, y: 0, ux: 1, uy: 0, hw: 0.05, hh: 2, r: 0 };
const roundedBox: Collider = { x: 0, y: 0, ux: 1, uy: 0, hw: 0.8, hh: 0.4, r: 0.2 };

/** A circle (kind 0), capsule (1) or rounded box (2) at a random angle. Draws from `rng` in a fixed order. */
function randomCollider(rng: Rng, kind: number): Collider {
  const axis = nextInt(rng, 0, 1023);
  return {
    x: nextSigned(rng),
    y: nextSigned(rng),
    ux: cosStep(axis),
    uy: sinStep(axis),
    hw: kind === 0 ? 0 : nextFloat(rng) * 1.5,
    hh: kind === 2 ? nextFloat(rng) : 0,
    r: kind === 2 ? nextFloat(rng) * 0.4 : 0.05 + nextFloat(rng),
  };
}

describe("sweepCircle", () => {
  it("stops a circle at the near face of a wall far thinner than its step", () => {
    expect(sweepCircle(wall, -5, 0, 10, 0, 0.1)).toEqual({ t: 0.485, nx: -1, ny: 0 });
  });

  it("does not report a phantom hit where a square-cornered box would", () => {
    // Passes 0.02 outside the corner arc, yet well inside the grown box's square corner.
    const gap = (0.2 + 0.5 + 0.02) * Math.SQRT1_2;
    expect(sweepCircle(roundedBox, 0.8 + gap - 2, 0.4 + gap + 2, 4, -4, 0.5)).toBeNull();
    expect(sweepCircle(roundedBox, 0.8 + gap - 2.04, 0.4 + gap + 1.96, 4, -4, 0.5)).not.toBeNull();
  });

  it("lets a touching circle leave or slide, and blocks it only when it presses in", () => {
    expect(sweepCircle(circle, 1, 0, 1, 0, 0.5)).toBeNull();
    expect(sweepCircle(circle, 1, 0, 0, 1, 0.5)).toBeNull();
    expect(sweepCircle(circle, 1, 0, -1, 0, 0.5)).toEqual({ t: 0, nx: 1, ny: 0 });
  });

  it("agrees with brute-force marching for random circles, capsules and rounded boxes at any angle", () => {
    const rng = createRng("sweep-vs-march");
    let hits = 0;
    let misses = 0;
    for (let trial = 0; trial < 4000; trial++) {
      const c = randomCollider(rng, trial % 3);
      const radius = trial % 5 === 0 ? 0 : nextFloat(rng) * 0.6;
      const [px, py] = [nextSigned(rng) * 4, nextSigned(rng) * 4];
      if (nearestSurface(c, px, py).distance <= radius) continue;
      // Aimed near the collider, so hits, near misses and short moves are all common.
      const [dx, dy] = [(nextSigned(rng) * 2 - px) * 1.5, (nextSigned(rng) * 2 - py) * 1.5];
      const gapAt = (t: number) => nearestSurface(c, px + dx * t, py + dy * t).distance - radius;

      const hit = sweepCircle(c, px, py, dx, dy, radius);
      let closest = Infinity;
      for (let i = 0; i <= 400; i++) closest = Math.min(closest, gapAt((i / 400) * (hit ? hit.t : 1)));
      expect(closest).toBeGreaterThan(-1e-9);
      if (!hit) {
        misses++;
        continue;
      }
      hits++;
      expect(Math.abs(gapAt(hit.t))).toBeLessThan(1e-9);
      expect(gapAt(Math.min(1, hit.t + 1e-6))).toBeLessThan(1e-9);
      expect(hit.nx * hit.nx + hit.ny * hit.ny).toBeCloseTo(1, 9);
      expect(hit.nx * dx + hit.ny * dy).toBeLessThan(0);
    }
    expect(hits).toBeGreaterThan(1000);
    expect(misses).toBeGreaterThan(300);
  });
});

describe("pathTouches", () => {
  it("catches a path that enters and leaves a thin sensor between its endpoints", () => {
    const strip: Collider = { ...wall, hw: 0.01 };
    expect(pathTouches(strip, [{ x: -1, y: 0 }, { x: 1, y: 0 }], 0)).toBe(true);
    // Straight from start to end misses the strip; the bounce in between does not.
    const bounce = [{ x: -1, y: -1 }, { x: 0.5, y: 0 }, { x: -1, y: 1 }];
    expect(pathTouches({ ...strip, x: 0.3 }, bounce, 0)).toBe(true);
    expect(pathTouches({ ...strip, x: 0.3 }, [bounce[0]!, bounce[2]!], 0)).toBe(false);
  });
});
