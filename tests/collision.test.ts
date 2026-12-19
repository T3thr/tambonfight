import { describe, expect, it } from "vitest";
import { length } from "../src/core/math/vec2";
import { applyKnockback } from "../src/core/sim/impact";
import { startDash } from "../src/core/sim/movement";
import type { Body, MatchState } from "../src/core/sim/types";
import { obstacle, ofType, place, play, scene } from "./fixtures/scene";

const speedOf = ({ velocity }: Body) => length(velocity.x, velocity.y);

describe("speed relaxation", () => {
  it("closes 8.5% of the gap to cruise speed per tick, 40% in a dash and 3% during a shove", () => {
    const state = scene();
    const body = place(state.bodies[0]!, { x: 0, y: 0 }, { x: 0.5, y: 0 });
    play(state, 1);
    expect(speedOf(body)).toBeCloseTo(0.5 + (3.5 - 0.5) * 0.085, 12);

    startDash(body, { x: 0, y: 1 }, 9, 10);
    const before = speedOf(body);
    play(state, 1);
    expect(speedOf(body)).toBeCloseTo(before + (9 - before) * 0.4, 12);

    applyKnockback(body, { x: 0, y: (9 - speedOf(body)) * body.stats.mass }, null);
    play(state, 1);
    expect(speedOf(body)).toBeCloseTo(9 + (3.5 - 9) * 0.03, 12);
  });

  it("caps every body at 10.5 and at 2.8 times the speed it is after", () => {
    const state = scene();
    const [quick, slow] = state.bodies as [Body, Body];
    quick.stats = { ...quick.stats, cruiseSpeed: 5 };
    slow.stats = { ...slow.stats, cruiseSpeed: 2 };
    for (const body of [quick, slow]) applyKnockback(body, { x: 500, y: 0 }, null);
    expect([speedOf(quick), speedOf(slow)]).toEqual([10.5, 5.6]);
  });
});

describe("body collisions", () => {
  /** Two bodies about to meet on the x axis, `gap` apart. */
  function headOn(massA: number, massB: number, speedA: number, speedB: number, gap = 0.01): [MatchState, Body, Body] {
    const state = scene();
    const [a, b] = state.bodies as [Body, Body];
    a.stats = { ...a.stats, mass: massA };
    b.stats = { ...b.stats, mass: massB };
    place(a, { x: -0.5 - gap / 2, y: 0 }, { x: speedA, y: 0 });
    place(b, { x: 0.5 + gap / 2, y: 0 }, { x: speedB, y: 0 });
    return [state, a, b];
  }

  it("exchange momentum by mass with the pair's restitution", () => {
    const [state, light, heavy] = headOn(1, 2, 3.5, -3.5);
    play(state, 1);
    // Both restitutions are 0.4, so e = 0.6 + 0.4 x 0.4 = 0.76 and the impulse is 1.76 x 7 / (1 + 1/2).
    const impulse = (1.76 * 7) / 1.5;
    expect(speedOf(light)).toBeCloseTo(impulse - 3.5, 9);
    // The heavy body keeps less than its floor of 0.55 x 3.5, so the floor takes over.
    expect(impulse / 2 - 3.5).toBeLessThan(1.925);
    expect(heavy.velocity.x).toBeCloseTo(1.925, 2);
    expect(light.velocity.x).toBeLessThan(0);
  });

  it("always part at 55% of cruise speed or more, even when one merely catches up with the other", () => {
    const [state, chaser, runner] = headOn(1, 1, 3.5, 3.4, -0.01);
    play(state, 1);
    expect(-chaser.velocity.x).toBeGreaterThanOrEqual(1.925 - 1e-9);
    expect(runner.velocity.x).toBeGreaterThanOrEqual(1.925 - 1e-9);
  });

  it("turn each exit by a seeded angle within 5 degrees, never quite the same", () => {
    const turns = Array.from({ length: 50 }, (_, i) => {
      const [state, a] = headOn(1, 1, 3.5, -3.5);
      a.rng.state = i;
      play(state, 1);
      return Math.abs(a.velocity.y / a.velocity.x);
    });
    expect(Math.max(...turns)).toBeLessThanOrEqual(0.0875);
    expect(Math.max(...turns)).toBeGreaterThan(0.06);
    expect(new Set(turns).size).toBe(50);
  });
});

describe("two solids met at the same instant", () => {
  it("act as one surface, whichever the map lists first", () => {
    const pillars = [-0.7, 0.7].map((x) => obstacle(x < 0 ? "left" : "right", { kind: "circle", x, y: 0, radius: 0.4 }));
    for (const obstacles of [pillars, [...pillars].reverse()]) {
      const state = scene({ layers: { obstacles } });
      const body = place(state.bodies[0]!, { x: 0, y: -1.5 }, { x: 0, y: 3.5 });
      body.idleSince = 1e9;
      const bounces = ofType(play(state, 40), "WALL_BOUNCE");
      expect(bounces).toHaveLength(1);
      expect(bounces[0]!.normal).toEqual({ x: 0, y: -1 });
      expect(body.position.x).toBe(0);
    }
  });
});
