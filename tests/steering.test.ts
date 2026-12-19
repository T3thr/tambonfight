import { describe, expect, it } from "vitest";
import type { Shape } from "../src/core/schema/map";
import type { Body, MatchState } from "../src/core/sim/types";
import { box, obstacle, ofType, place, play, scene } from "./fixtures/scene";

const NEVER = 1e9;

describe("anti-lane rule", () => {
  it("leans repeated bounces further off axis: 12, 16, then 20 degrees, toward the enemy's side", () => {
    const walls = { obstacles: [obstacle("left", box(-2, 0, 0.2, 9)), obstacle("right", box(2, 0, 0.2, 9))] };
    const state = scene({ layers: walls });
    const [runner, enemy] = state.bodies as [Body, Body];
    place(runner, { x: 0, y: 8 }, { x: 3.5, y: 0 });
    place(enemy, { x: 0, y: -8 }, { x: 0, y: 0 }).immobileTicks = NEVER;
    // Switch hunting off, so that only the lane rule can bend the path.
    runner.idleSince = NEVER;
    const leans: number[] = [];
    while (leans.length < 6) {
      if (ofType(play(state, 1), "WALL_BOUNCE").length > 0) leans.push(runner.heading.y);
    }
    expect(leans[0]).toBeCloseTo(0, 12);
    const expected = [12, 16, 20, 20, 20].map((degrees) => -Math.sin((degrees * Math.PI) / 180));
    expected.forEach((lean, i) => expect(leans[i + 1]).toBeCloseTo(lean, 2));
  });
});

describe("hunt instinct", () => {
  /** A body about to bounce off the right wall head-on, with an enemy up and to the left of it. */
  function bounceNear(obstacles: ReturnType<typeof obstacle>[], idleTicks: number): Body {
    const state = scene({ layers: { obstacles } });
    const [hunter, prey] = state.bodies as [Body, Body];
    place(prey, { x: 0, y: -6 }, { x: 0, y: 0 }).immobileTicks = NEVER;
    place(hunter, { x: 9.45, y: 0 }, { x: 3.5, y: 0 });
    hunter.idleSince = -idleTicks;
    expect(ofType(play(state, 1), "WALL_BOUNCE")).toHaveLength(1);
    return hunter;
  }

  it("bends a bounce toward an enemy in sight, more the longer the body has gone without contact", () => {
    const fresh = bounceNear([], 0).heading;
    const restless = bounceNear([], 40).heading;
    const eager = bounceNear([], 500).heading;
    expect(fresh).toEqual({ x: -1, y: 0 });
    expect(restless.y).toBeLessThan(-0.05);
    expect(eager.y).toBeLessThan(restless.y - 0.05);
    // At full strength: 40% reflection, 60% straight at the enemy.
    const reach = Math.sqrt(9.5 ** 2 + 6 ** 2);
    const [x, y] = [-0.4 - (0.6 * 9.5) / reach, (-0.6 * 6) / reach];
    expect(eager.y / eager.x).toBeCloseTo(y / x, 2);
  });

  it("ignores an enemy behind a pillar, but not one behind an obstacle that does not block sight", () => {
    const pillar: Shape = { kind: "circle", x: 4.5, y: -3.2, radius: 1 };
    expect(bounceNear([obstacle("pillar", pillar)], 500).heading).toEqual({ x: -1, y: 0 });
    expect(bounceNear([{ ...obstacle("fence", pillar), blocksLos: false }], 500).heading.y).toBeLessThan(-0.2);
  });
});

describe("stuck escape", () => {
  /**
   * A dead-end pocket with rounded arms, 4% wider than the body and open on the left, its closed end at
   * (x, y). An enemy stands in plain sight through a slit there, so hunting keeps pulling the body back in.
   */
  function pocket(x: number, y: number, depth: number): [MatchState, Body] {
    const arm = (id: string, side: number) =>
      obstacle(id, { kind: "capsule", x1: x - depth, y1: y + side * 0.82, x2: x + 0.3, y2: y + side * 0.82, radius: 0.3 });
    const end = (id: string, side: number) => obstacle(id, box(x + 0.3, y + side * 0.6, 0.3, 0.3, 0.1));
    const state = scene({
      layers: { obstacles: [arm("arm_top", -1), arm("arm_bottom", 1), end("end_top", -1), end("end_bottom", 1)] },
    });
    const [body, enemy] = state.bodies as [Body, Body];
    enemy.stats = { ...enemy.stats, radius: 0.2 };
    place(enemy, { x: x + 4, y }, { x: 0, y: 0 }).immobileTicks = NEVER;
    place(body, { x: x - 0.52, y }, { x: 3.5, y: 0.4 });
    body.idleSince = -500;
    return [state, body];
  }

  it.each([
    ["whose mouth faces the arena centre", 1.1, 0, 1.7],
    ["that is deep and points away from the centre", 4, 3, 4.5],
    ["that opens toward a wall", -3, -4, 3],
  ])("gets a body out of a rounded pocket %s", (_, x, y, depth) => {
    const [state, body] = pocket(x, y, depth);
    const mouth = x - depth - 0.8;
    const events = play(state, 240, () => body.position.x < mouth);
    const escapes = ofType(events, "STUCK_ESCAPE");
    expect(escapes).toHaveLength(1);
    expect(escapes[0]!.heading.x).toBeLessThan(-0.99);
    expect(body.position.x).toBeLessThan(mouth);
  });

  it("never mistakes a healthy alley bounce for being stuck, whatever its rhythm", () => {
    // 2.5 fighter diameters is the narrowest legal alley. At 4 units per second the round trip takes exactly
    // 45 ticks, so the body keeps returning to where it was one detection window ago.
    const alley = { obstacles: [obstacle("left", box(-1.35, 0, 0.1, 9.9)), obstacle("right", box(1.35, 0, 0.1, 9.9))] };
    for (const cruiseSpeed of [2, 2.4, 3, 3.5, 4, 4.4, 5]) {
      const state = scene({ layers: alley });
      const body = state.bodies[0]!;
      body.stats = { ...body.stats, cruiseSpeed };
      place(body, { x: 0, y: 0 }, { x: cruiseSpeed, y: 0 });
      const events = play(state, 600);
      expect(ofType(events, "WALL_BOUNCE").length).toBeGreaterThan(10);
      expect(ofType(events, "STUCK_ESCAPE")).toEqual([]);
    }
  });

  it("leaves a rooted body alone and starts counting once it is free", () => {
    const cell = [box(-0.65, 0, 0.1, 1), box(0.65, 0, 0.1, 1), box(0, -0.65, 1, 0.1), box(0, 0.65, 1, 0.1)];
    const state = scene({ layers: { obstacles: cell.map((side, i) => obstacle(`side_${i}`, side)) } });
    const body = place(state.bodies[0]!, { x: 0, y: 0 }, { x: 3, y: 1 });
    body.immobileTicks = 120;
    const [first] = ofType(play(state, 240), "STUCK_ESCAPE");
    expect(first!.tick).toBeGreaterThan(160);
    expect(first!.tick).toBeLessThan(170);
  });
});
