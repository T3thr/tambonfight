import { describe, expect, it } from "vitest";
import { loadMap } from "../src/core/map/loader";
import { validateMap } from "../src/core/map/validator";
import type { Vec2 } from "../src/core/math/vec2";
import type { MapDefinition, Shape } from "../src/core/schema/map";
import type { MatchConfig } from "../src/core/schema/match";
import { applyKnockback } from "../src/core/sim/impact";
import { createMatch, stepMatch } from "../src/core/sim/match";
import { startDash } from "../src/core/sim/movement";
import { launchProjectile } from "../src/core/sim/projectiles";
import type { MatchState } from "../src/core/sim/types";
import { abilities, setupCasters, statuses } from "./fixtures/gas";
import { box, setup, type Mode } from "./fixtures/scene";

type Symmetry = MapDefinition["symmetry"];
type Signs = readonly [number, number];
const SIGNS: Record<Symmetry, Signs> = { mirror_x: [-1, 1], mirror_y: [1, -1], point: [-1, -1] };

const flip = ([sx, sy]: Signs, { x, y }: Vec2): Vec2 => ({ x: x * sx + 0, y: y * sy + 0 });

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

/** Everyone moves to the opposite slot and changes team. Entity ids and random streams stay with the fighter. */
function swapSides(config: MatchConfig): MatchConfig {
  const fighters = config.fighters.map((pick) => ({ ...pick, spawnSlot: pick.spawnSlot ^ 1, teamId: pick.teamId ^ 1 }));
  return { ...config, fighters };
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

/** Positions, velocities and hit points of everything, reflected. JSON keeps every bit of a double. */
function picture(state: MatchState, signs: Signs): string {
  return JSON.stringify([
    state.bodies.map(({ entityId, hp, position, velocity, knockback, zones }) => [
      [entityId, hp, knockback?.chain, zones.length],
      [flip(signs, position), flip(signs, velocity)],
    ]),
    state.bodies.map(({ abilities, control, guard, luck, regenCarry, statuses, windups }) => [
      [control, guard, luck, regenCarry, windups.length, abilities.map(({ charge, uses }) => [charge, uses])],
      statuses.map(({ def, sourceId, stacks, ticksLeft }) => [def.id, sourceId, stacks, ticksLeft]),
    ]),
    state.fields.map(({ collider, entityId, inside }) => [entityId, flip(signs, collider), collider.r, inside]),
    state.projectiles.map((p) => [p.entityId, flip(signs, p.position)]),
    state.solids.filter((solid) => solid.kind === "prop").map((solid) => solid.hp).sort(),
    state.events.map((event) => event.type).sort(),
  ]);
}

describe.each(["mirror_x", "mirror_y", "point"] as const)("swapping sides on a %s map", (symmetry) => {
  const contacts = new Set<string>();
  const cast = new Set<string>();
  const map = fairMap(symmetry);
  const signs = SIGNS[symmetry];

  /** Play a match and its mirror image side by side, comparing every tick. */
  function compare({ config, content }: ReturnType<typeof setup>, intervene: typeof act): void {
    const original = createMatch(config, content);
    const swapped = createMatch(swapSides(config), content);
    while (!original.result) {
      stepMatch(original);
      stepMatch(swapped);
      // Compared outside expect() because there are tens of thousands of ticks.
      const [seen, expected] = [picture(swapped, [1, 1]), picture(original, signs)];
      if (seen !== expected) expect(`tick ${swapped.tick}: ${seen}`).toBe(`tick ${original.tick}: ${expected}`);
      for (const event of original.events) {
        contacts.add(event.type);
        if (event.type === "ABILITY_CAST") cast.add(event.abilityId);
        if (event.type === "STATUS_APPLIED") cast.add(event.statusId);
      }
      intervene(original, [1, 1]);
      intervene(swapped, signs);
    }
    const winner = original.result.winnerTeamId;
    expect(swapped.result).toEqual({ ...original.result, winnerTeamId: winner === null ? null : winner ^ 1 });
  }

  it.each<Mode>(["1v1", "3v3", "royale"])("gives the exact reflected %s, down to the winner", (mode) => {
    for (const seed of ["a", "b", "c", "d"]) compare(setup(mode, seed, "chaos_tiktok", map), act);
  });

  it.each<Mode>(["1v1", "3v3", "royale"])("does so in a %s full of abilities", (mode) => {
    for (let i = 0; i < 8; i++) compare(setupCasters(mode, `${i}`, "chaos_tiktok", map, i), () => {});
  });

  // Symmetry proves little about code that never ran.
  it("had every kind of contact along the way", () => {
    for (const type of ["WALL_SLAM", "BODY_COLLISION", "PINBALL_BOUNCE", "PROJECTILE_HIT", "PROP_SHATTER", "KO"]) {
      expect(contacts).toContain(type);
    }
  });

  it("had every ability, status and reaction to one", () => {
    expect([...cast]).toEqual(expect.arrayContaining(statuses.map(({ id }) => id)));
    const castable = abilities.filter(({ trigger }) => trigger.kind !== "passive");
    expect([...cast]).toEqual(expect.arrayContaining(castable.map(({ id }) => id)));
    for (const type of ["BLINK", "DODGE", "EXPIRE", "HEAL", "PROMOTE", "PURGE", "SPAWN", "STATUS_RESISTED"]) {
      expect(contacts).toContain(type);
    }
  });
});
