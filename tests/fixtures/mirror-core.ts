import { loadMap } from "../../src/core/map/loader";
import { validateMap } from "../../src/core/map/validator";
import type { Vec2 } from "../../src/core/math/vec2";
import type { MapDefinition, Shape } from "../../src/core/schema/map";
import type { MatchConfig } from "../../src/core/schema/match";
import { createMatch, stepMatch, type MatchContent } from "../../src/core/sim/match";
import type { MatchResult, MatchState } from "../../src/core/sim/types";
import { box } from "./scene";

// Free of vitest, so the browser determinism suite (e2e/) can bundle it.

export type Signs = readonly [number, number];
export const SIGNS: Record<MapDefinition["symmetry"], Signs> = { mirror_x: [-1, 1], mirror_y: [1, -1], point: [-1, -1] };

export const flip = ([sx, sy]: Signs, { x, y }: Vec2): Vec2 => ({ x: x * sx + 0, y: y * sy + 0 });

/** A map with every solid shape, slanted ones included, and its images under `symmetry`. Throws if it is invalid. */
export function fairMap(symmetry: MapDefinition["symmetry"]): MapDefinition {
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
  const spawns = [
    { x: 6.5, y: 4 },
    { x: 3.5, y: 6.5 },
    { x: 8, y: 7.5 },
    { x: 5, y: 8.2 },
  ];
  const map = loadMap({
    id: "fair",
    nameTh: "ลานสมมาตร",
    symmetry,
    arena: { width: 19, height: 19 },
    spawns: spawns.flatMap((spawn) => [spawn, flip(signs, spawn)]),
    obstacles: [...pair("beam", capsule), ...pair("block", box(5.8, 0, 0.4, 0.9, 0.2))].map((item) => ({
      ...item,
      blocksLos: true,
    })),
    zones: pair("pond", box(4, 4, 2, 2)).map((item) => ({ ...item, tag: "zone.water" })),
    destructibles: pair("crate", crate).map((item) => ({ ...item, hp: 8, restitution: 0.5 })),
    hazards: [],
  });
  const issues = validateMap(map);
  if (issues.length > 0) throw new Error(`fair ${symmetry} map: ${issues.join("; ")}`);
  return map;
}

/** Plain code-unit order, the default of `sort`, as a comparator. */
const byCodeUnit = (a: string, b: string) => {
  if (a < b) return -1;
  return a > b ? 1 : 0;
};

/** Everyone moves to the opposite slot and changes team. Entity ids and random streams stay with the fighter. */
export function swapSides(config: MatchConfig): MatchConfig {
  const fighters = config.fighters.map((pick) => ({ ...pick, spawnSlot: pick.spawnSlot ^ 1, teamId: pick.teamId ^ 1 }));
  return { ...config, fighters };
}

/** Positions, velocities and hit points of everything, reflected. JSON keeps every bit of a double. */
export function picture(state: MatchState, signs: Signs): string {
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
    state.solids.filter((solid) => solid.kind === "prop").map((solid) => solid.hp).sort((a, b) => a - b),
    state.events.map((event) => event.type).sort(byCodeUnit),
  ]);
}

/** What went on in the matches compared so far: event types, and the ids of abilities cast and statuses applied. */
export interface Seen {
  events: Set<string>;
  ids: Set<string>;
}

export interface MirrorCheck {
  /** The first tick whose reflected picture differs, as `tick N: actual !== tick N: expected`; null if none did. */
  mismatch: string | null;
  /** The swapped result and the expected one, if the winner (or anything else in the result) differs. */
  winnerMismatch: string | null;
  seen: Seen;
  original: MatchResult | null;
  swapped: MatchResult | null;
}

/** Play a match and its mirror image side by side, comparing every tick and the winner. Stops at the first mismatch. */
export function checkMirrored(
  { config, content }: { config: MatchConfig; content: MatchContent },
  seen: Seen,
  intervene: (state: MatchState, signs: Signs) => void = () => {},
): MirrorCheck {
  const signs = SIGNS[content.map.symmetry];
  const original = createMatch(config, content);
  const swapped = createMatch(swapSides(config), content);
  while (!original.result) {
    stepMatch(original);
    stepMatch(swapped);
    // Compared as strings because there are tens of thousands of ticks.
    const [actual, expected] = [picture(swapped, [1, 1]), picture(original, signs)];
    if (actual !== expected) {
      const mismatch = `tick ${swapped.tick}: ${actual} !== tick ${original.tick}: ${expected}`;
      return { mismatch, winnerMismatch: null, seen, original: original.result, swapped: swapped.result };
    }
    for (const event of original.events) {
      seen.events.add(event.type);
      if (event.type === "ABILITY_CAST") seen.ids.add(event.abilityId);
      if (event.type === "STATUS_APPLIED") seen.ids.add(event.statusId);
    }
    intervene(original, [1, 1]);
    intervene(swapped, signs);
  }
  const winner = original.result.winnerTeamId;
  const want = JSON.stringify({ ...original.result, winnerTeamId: winner === null ? null : winner ^ 1 });
  const got = JSON.stringify(swapped.result);
  const winnerMismatch = got === want ? null : `${got} !== ${want}`;
  return { mismatch: null, winnerMismatch, seen, original: original.result, swapped: swapped.result };
}
