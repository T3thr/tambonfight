import { describe, expect, it } from "vitest";
import { applyKnockback } from "../src/core/sim/impact";
import { startDash } from "../src/core/sim/movement";
import { launchProjectile } from "../src/core/sim/projectiles";
import type { MatchState } from "../src/core/sim/types";
import { abilities, setupCasters, statuses } from "./fixtures/gas";
import { expectMirrored, fairMap, flip, type Seen, type Signs } from "./fixtures/mirror";
import { setup, type Mode } from "./fixtures/scene";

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
