import { expect } from "vitest";
import type { Vec2 } from "../../src/core/math/vec2";
import type { MapDefinition } from "../../src/core/schema/map";
import type { MatchConfig } from "../../src/core/schema/match";
import { createMatch, stepMatch, type MatchContent } from "../../src/core/sim/match";
import type { MatchState } from "../../src/core/sim/types";

export type Signs = readonly [number, number];
export const SIGNS: Record<MapDefinition["symmetry"], Signs> = { mirror_x: [-1, 1], mirror_y: [1, -1], point: [-1, -1] };

export const flip = ([sx, sy]: Signs, { x, y }: Vec2): Vec2 => ({ x: x * sx + 0, y: y * sy + 0 });

/** Plain code-unit order, the default of `sort`, as a comparator. */
const byCodeUnit = (a: string, b: string) => {
  if (a < b) return -1;
  return a > b ? 1 : 0;
};

/** Everyone moves to the opposite slot and changes team. Entity ids and random streams stay with the fighter. */
function swapSides(config: MatchConfig): MatchConfig {
  const fighters = config.fighters.map((pick) => ({ ...pick, spawnSlot: pick.spawnSlot ^ 1, teamId: pick.teamId ^ 1 }));
  return { ...config, fighters };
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
    state.solids.filter((solid) => solid.kind === "prop").map((solid) => solid.hp).sort((a, b) => a - b),
    state.events.map((event) => event.type).sort(byCodeUnit),
  ]);
}

/** What went on in the matches compared so far: event types, and the ids of abilities cast and statuses applied. */
export interface Seen {
  events: Set<string>;
  ids: Set<string>;
}

/** Play a match and its mirror image side by side, comparing every tick and the winner. */
export function expectMirrored(
  { config, content }: { config: MatchConfig; content: MatchContent },
  seen: Seen,
  intervene: (state: MatchState, signs: Signs) => void = () => {},
): void {
  const signs = SIGNS[content.map.symmetry];
  const original = createMatch(config, content);
  const swapped = createMatch(swapSides(config), content);
  while (!original.result) {
    stepMatch(original);
    stepMatch(swapped);
    // Compared outside expect() because there are tens of thousands of ticks.
    const [actual, expected] = [picture(swapped, [1, 1]), picture(original, signs)];
    if (actual !== expected) expect(`tick ${swapped.tick}: ${actual}`).toBe(`tick ${original.tick}: ${expected}`);
    for (const event of original.events) {
      seen.events.add(event.type);
      if (event.type === "ABILITY_CAST") seen.ids.add(event.abilityId);
      if (event.type === "STATUS_APPLIED") seen.ids.add(event.statusId);
    }
    intervene(original, [1, 1]);
    intervene(swapped, signs);
  }
  const winner = original.result.winnerTeamId;
  expect(swapped.result).toEqual({ ...original.result, winnerTeamId: winner === null ? null : winner ^ 1 });
}
