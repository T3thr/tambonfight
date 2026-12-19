import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { buildArena, loadMap } from "../src/core/map/loader";
import { ringRadius } from "../src/core/map/ring";
import { MIN_CORRIDOR, validateMap } from "../src/core/map/validator";
import type { MapDefinition, Shape } from "../src/core/schema/map";
import trainingYard from "../src/data/maps/training_yard.json";

/** The practice map with one thing changed. */
function yard(change: (map: MapDefinition) => void = () => {}): MapDefinition {
  const map = loadMap(trainingYard);
  change(map);
  return loadMap(map);
}

/** An empty yard holding only the given obstacles. */
function yardWith(...shapes: Shape[]): MapDefinition {
  return yard((map) => {
    map.obstacles = shapes.map((shape, i) => ({ id: `block_${i}`, shape, blocksLos: true }));
    map.destructibles = [];
    map.hazards = [];
    map.spawns = map.spawns.slice(0, 2);
  });
}

const box = (x: number, y: number, halfW: number, halfH: number): Shape => ({
  kind: "aabb",
  x,
  y,
  halfW,
  halfH,
  cornerRadius: 0,
});

describe("loadMap", () => {
  it("rejects a hazard that skips the telegraph", () => {
    expect(() => yard((map) => (map.hazards[0]!.warningTicks = 30))).toThrow(/warningTicks/);
  });

  it("rejects corners that do not fit, reused ids and unknown fields", () => {
    expect(() => yardWith({ ...box(0, 0, 1, 0.2), cornerRadius: 0.5 } as Shape)).toThrow(/cornerRadius must fit/);
    expect(() => yard((map) => (map.zones[0]!.id = "pillar_left"))).toThrow(/needs its own id/);
    expect(() => loadMap({ ...trainingYard, gravity: 9.8 })).toThrow(/gravity/);
    expect(() => loadMap({ ...trainingYard, arena: { width: 11000, height: 14 } })).toThrow(/width/);
  });
});

describe("buildArena", () => {
  it("adds props and hazards only when the ruleset turns them on", () => {
    const solidIds = (dynamic: boolean) => buildArena(yard(), dynamic).solids.map((solid) => solid.id);
    expect(solidIds(false)).toEqual(["wall_left", "wall_right", "wall_top", "wall_bottom", "pillar_left", "pillar_right"]);
    expect(solidIds(true)).toContain("crate_left");
    expect(buildArena(yard(), false).hazards).toEqual([]);
    expect(buildArena(yard(), true).hazards).toHaveLength(1);
  });
});

describe("validateMap accepts", () => {
  it("the practice map", () => {
    expect(validateMap(yard())).toEqual([]);
  });

  it.each(["mirror_x", "mirror_y", "point"] as const)("a fair %s map", (symmetry) => {
    const [sx, sy] = { mirror_x: [-1, 1], mirror_y: [1, -1], point: [-1, -1] }[symmetry] as [number, number];
    const map = yardWith(
      { kind: "capsule", x1: 1.7, y1: 1.7, x2: 2.2, y2: 3, radius: 0.2 },
      // The same capsule seen from the other side, with its ends listed the other way round.
      { kind: "capsule", x1: 2.2 * sx, y1: 3 * sy, x2: 1.7 * sx, y2: 1.7 * sy, radius: 0.2 },
    );
    map.symmetry = symmetry;
    map.zones = [];
    map.spawns = [
      { x: 4, y: 5 },
      { x: 4 * sx, y: 5 * sy },
    ];
    expect(validateMap(map)).toEqual([]);
  });

  it("solids that touch, cross, or have their gap filled by a third", () => {
    expect(validateMap(yardWith(box(0, 0, 1.5, 0.2), box(0, 0, 0.2, 1.5)))).toEqual([]);
    expect(validateMap(yardWith(box(-0.5, 0, 0.5, 0.5), box(0.5, 0, 0.5, 0.5)))).toEqual([]);
    expect(validateMap(yardWith(box(-1, 0, 0.5, 0.5), box(1, 0, 0.5, 0.5), box(0, 0, 0.6, 0.5)))).toEqual([]);
  });

  it("but not a slot that is only capped at one end", () => {
    const slot = yardWith(box(-1, 0, 0.5, 0.5), box(1, 0, 0.5, 0.5), box(0, 1, 0.6, 0.5));
    expect(validateMap(slot)).toEqual(["gap between block_0 and block_1 is 1.00, must be 0 or at least 3.00"]);
  });
});

describe("validateMap reports", () => {
  const nudge = (shape: Shape, dx: number) => {
    if (shape.kind !== "capsule") shape.x += dx;
  };

  it("any layer that is not an exact mirror image", () => {
    expect(validateMap(yard((map) => nudge(map.obstacles[1]!.shape, 1e-9)))).toEqual([
      "pillar_left has no mirror_x image",
      "pillar_right has no mirror_x image",
    ]);
    expect(validateMap(yard((map) => (map.zones[1]!.tag = "zone.water")))).toContain("alley_left has no mirror_x image");
    expect(validateMap(yard((map) => (map.destructibles[0]!.hp = 99)))).toContain("crate_left has no mirror_x image");
  });

  it("spawns that are not mirror pairs", () => {
    expect(validateMap(yard((map) => (map.spawns[1]!.y = 0.5)))).toContain("spawn 0 is not the mirror_x image of spawn 1");
    expect(validateMap(yard((map) => map.spawns.pop()))).toContain("spawn 6 is not the mirror_x image of spawn 7");
  });

  it("corridors too narrow for the largest fighter, between solids and against a wall", () => {
    expect(MIN_CORRIDOR).toBeCloseTo(3);
    expect(validateMap(yardWith(box(-1.5, 0, 0.5, 2), box(1.5, 0, 0.5, 2)))).toEqual([
      "gap between block_0 and block_1 is 2.00, must be 0 or at least 3.00",
    ]);
    const nearWalls = validateMap(yardWith(box(-2.4, 5, 0.3, 0.3), box(2.4, 5, 0.3, 0.3)));
    expect(nearWalls).toContain("gap between wall_left and block_0 is 2.80, must be 0 or at least 3.00");
    // A pocket with a floor is as tight as one without.
    const pocket = validateMap(yardWith(box(-1, 0, 0.2, 1), box(1, 0, 0.2, 1), box(0, 1, 1.2, 0.2)));
    expect(pocket).toEqual(["gap between block_0 and block_1 is 1.60, must be 0 or at least 3.00"]);
  });

  it("spawns blocked by an obstacle, a prop, the edge, each other or a moving hazard's route", () => {
    const at = (x: number, y: number) =>
      validateMap(
        yard((map) => {
          map.spawns[0] = { x: -x, y };
          map.spawns[1] = { x, y };
        }),
      );
    expect(at(1.9, 1.8)).toContain("spawn 0 is blocked by pillar_left");
    expect(at(3, -4.8)).toContain("spawn 1 is blocked by crate_right");
    expect(at(5.2, 0)).toContain("spawn 0 is not clear of the arena edge");
    expect(at(50, 0)).toContain("spawn 1 is not clear of the arena edge");
    expect(at(3.8, 3)).toContain("spawn 0 overlaps spawn 4");
    expect(at(0.8, -4)).toContain("spawn 0 is inside hazard runaway_cart");
  });

  it("a side sealed off from the other", () => {
    expect(validateMap(yardWith(box(0, 0, 0.2, 7)))).toEqual(["spawn 1 cannot be reached from spawn 0"]);
  });
});

describe("npm run validate:maps", () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ["--import", "tsx", "scripts/validate-maps.ts", ...args], { encoding: "utf8" });

  it("passes the shipped maps", () => {
    const { status, stdout } = run();
    expect(stdout).toContain("PASS training_yard.json");
    expect(status).toBe(0);
  });

  it("fails on a bad map and says why", () => {
    const { status, stdout } = run("tests/fixtures/maps");
    expect(status).toBe(1);
    expect(stdout).toContain("stall_left has no mirror_x image");
    expect(stdout).toContain("spawn 0 is blocked by stall_left");
  });

  it("fails when there was nothing to check", () => {
    expect(run("scripts").status).toBe(1);
  });
});

describe("ringRadius", () => {
  const ring = { startTick: 2400, shrinkTicks: 1200, endRadius: 0.5, pulseTicks: 30, pulseDamage: 4 };

  it("covers every corner until it starts, closes at a steady rate, then holds", () => {
    const at = (tick: number) => ringRadius(ring, 3, 4, tick);
    expect([at(0), at(2400), at(3000), at(3600), at(9999)]).toEqual([5, 5, 2.75, 0.5, 0.5]);
  });
});
