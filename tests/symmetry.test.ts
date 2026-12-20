import { describe, expect, it } from "vitest";
import { loadMap } from "../src/core/map/loader";
import { validateMap } from "../src/core/map/validator";
import type { MapDefinition, Shape } from "../src/core/schema/map";
import { applyKnockback } from "../src/core/sim/impact";
import { startDash } from "../src/core/sim/movement";
import { launchProjectile } from "../src/core/sim/projectiles";
import type { MatchState } from "../src/core/sim/types";
import { abilities, setupCasters, statuses } from "./fixtures/gas";
import { expectMirrored, flip, SIGNS, type Seen, type Signs } from "./fixtures/mirror";
import { box, setup, type Mode } from "./fixtures/scene";

type Symmetry = MapDefinition["symmetry"];
/** A map with every solid shape, slanted ones included, and its images under the given symmetry. */
function fairMap(symmetry: Symmetry): MapDefinition {
  const signs = SIGNS[symmetry];
  const image = (shape: Shape): Shape => {
    if (shape.kind !== "capsule") return { ...shape, ...flip(signs, shape) };
    const [a, b] = [flip(signs, { x: shape.x1, y: shape.y1 }), flip(signs, { x: shape.x2, y: shape.y2 })];
    return { ...shape, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  };
  const pair = (id: string, shape: Shape) => [
    { id: `${id}_a`, shape },
    { id: `${id}_b`, shape: image(shape) },
  ];
  const capsule: Shape = { kind: "capsule", x1: 2, y1: 2, x2: 2.8, y2: 3, radius: 0.25 };
  const crate: Shape = { kind: "circle", x: 0.4, y: 6.5, radius: 0.35 };
  const map = loadMap({
    id: "fair",
    nameTh: "ลานสมมาตร",
    symmetry,
    arena: { width: 19, height: 19 },
    spawns: [
      { x: 6.5, y: 4 },
      { x: 3.5, y: 6.5 },
      { x: 8, y: 7.5 },
      { x: 5, y: 8.2 },
    ].flatMap((spawn) => [spawn, flip(signs, spawn)]),
    obstacles: [...pair("beam", capsule), ...pair("block", box(5.8, 0, 0.4, 0.9, 0.2))].map((item) => ({
      ...item,
      blocksLos: true,
    })),
    zones: pair("pond", box(4, 4, 2, 2)).map((item) => ({ ...item, tag: "zone.water" })),
    destructibles: pair("crate", crate).map((item) => ({ ...item, hp: 8, restitution: 0.5 })),
    hazards: [],
  });
  expect(validateMap(map)).toEqual([]);
  return map;
}

/** Drive the kernel's shove, dash and projectile directly, for fighters without abilities. */
function act(state: MatchState, signs: Signs): void {
  const [first, second] = state.bodies;
  if (state.tick % 150 === 40 && first) applyKnockback(first, flip(signs, { x: 9, y: -4 }), second?.entityId ?? null);
  if (state.tick % 150 === 90 && second) startDash(second, flip(signs, { x: -0.6, y: 0.8 }), 9, 30);
  if (state.tick % 150 === 120 && first) {
    const { entityId: ownerId, teamId, position } = first;
    const velocity = flip(signs, { x: 25, y: 11 });
    const shot = { ownerId, teamId, position, velocity, radius: 0.15, damage: 5, impulse: 6, ticksLeft: 60 };
    launchProjectile(state, shot);
  }
}

describe.each(["mirror_x", "mirror_y", "point"] as const)("swapping sides on a %s map", (symmetry) => {
  const seen: Seen = { events: new Set(), ids: new Set() };
  const map = fairMap(symmetry);

  it.each<Mode>(["1v1", "3v3", "royale"])("gives the exact reflected %s, down to the winner", (mode) => {
    for (const seed of ["a", "b", "c", "d"]) expectMirrored(setup(mode, seed, "chaos_tiktok", map), seen, act);
  });

  it.each<Mode>(["1v1", "3v3", "royale"])("does so in a %s full of abilities", (mode) => {
    for (let i = 0; i < 8; i++) expectMirrored(setupCasters(mode, `${i}`, "chaos_tiktok", map, i), seen);
  });

  // Symmetry proves little about code that never ran.
  it("had every kind of contact along the way", () => {
    for (const type of ["WALL_SLAM", "BODY_COLLISION", "PINBALL_BOUNCE", "PROJECTILE_HIT", "PROP_SHATTER", "KO"]) {
      expect(seen.events).toContain(type);
    }
  });

  it("had every ability, status and reaction to one", () => {
    expect([...seen.ids]).toEqual(expect.arrayContaining(statuses.map(({ id }) => id)));
    const castable = abilities.filter(({ trigger }) => trigger.kind !== "passive");
    expect([...seen.ids]).toEqual(expect.arrayContaining(castable.map(({ id }) => id)));
    for (const type of ["BLINK", "DODGE", "EXPIRE", "HEAL", "PROMOTE", "PURGE", "SPAWN", "STATUS_RESISTED"]) {
      expect(seen.events).toContain(type);
    }
  });
});
