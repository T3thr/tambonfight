import { describe, expect, it } from "vitest";
import { nearestSurface } from "../src/core/math/geometry";
import { createRng, nextSigned } from "../src/core/math/random";
import { MAX_SPEED_ABSOLUTE, TICK_SECONDS } from "../src/core/sim/constants";
import { setVelocity } from "../src/core/sim/impact";
import { createMatch, stepMatch } from "../src/core/sim/match";
import { startDash } from "../src/core/sim/movement";
import { launchProjectile } from "../src/core/sim/projectiles";
import type { Body, MatchState, Projectile } from "../src/core/sim/types";
import { box, obstacle, ofType, place, play, scene, setup } from "./fixtures/scene";

const thinWall = obstacle("thin_wall", box(0, 0, 0.01, 8));

function shoot(state: MatchState, shot: Pick<Projectile, "position" | "velocity"> & Partial<Projectile>): Projectile {
  return launchProjectile(state, { ownerId: 1, teamId: 0, radius: 0.1, damage: 7, impulse: 0, ticksLeft: 60, ...shot });
}

function shrink(body: Body, radius: number): void {
  body.stats = { ...body.stats, radius };
}

describe("projectiles", () => {
  it("never cross a 0.02 wall, from any angle, at up to 20 units per tick", () => {
    const rng = createRng("shots");
    const state = scene({ layers: { obstacles: [thinWall] } });
    const target = state.bodies[1]!;
    place(target, { x: 3, y: 0 }, { x: 0, y: 0 }).immobileTicks = 1e6;
    for (let i = 0; i < 500; i++) {
      const position = { x: -0.2 - 4 * Math.abs(nextSigned(rng)), y: nextSigned(rng) };
      const aim = { x: 3 - position.x, y: nextSigned(rng) * 3 - position.y };
      const speed = 60 + 400 * Math.abs(nextSigned(rng));
      shoot(state, { position, velocity: { x: aim.x * speed, y: aim.y * speed } });
    }
    const events = play(state, 2);
    expect(ofType(events, "PROJECTILE_HIT")).toEqual([]);
    const blocked = ofType(events, "PROJECTILE_BLOCKED");
    expect(blocked).toHaveLength(500);
    expect(blocked.every(({ at, normal }) => Math.abs(at.x + 0.11) < 1e-9 && normal.x === -1)).toBe(true);
    expect(target.hp).toBe(target.stats.maxHp);
  });

  it("hit the same target once the wall is gone, and a bodyguard standing in the way first", () => {
    const open = scene({ teams: [0, 1, 1] });
    const [, target, guard] = open.bodies as [Body, Body, Body];
    place(target, { x: 3, y: 0 }, { x: 0, y: 0 }).immobileTicks = 1e6;
    shoot(open, { position: { x: -4, y: 0 }, velocity: { x: 900, y: 0 } });
    expect(ofType(play(open, 1), "PROJECTILE_HIT").map((hit) => hit.entityId)).toEqual([target.entityId]);

    place(guard, { x: 1, y: 0.3 }, { x: 0, y: 0 }).immobileTicks = 1e6;
    shoot(open, { position: { x: -4, y: 0 }, velocity: { x: 900, y: 0 } });
    expect(ofType(play(open, 1), "PROJECTILE_HIT").map((hit) => hit.entityId)).toEqual([guard.entityId]);
    expect([target.hp, guard.hp]).toEqual([target.stats.maxHp - 7, guard.stats.maxHp - 7]);
  });

  it("meet a moving body where it is when they get there, not where the tick found it", () => {
    // The shot needs most of the tick to reach x = 8, and the body moves 0.165 units sideways meanwhile.
    const fireAt = (y: number) => {
      const state = scene();
      const runner = place(state.bodies[1]!, { x: 8, y }, { x: 0, y: MAX_SPEED_ABSOLUTE });
      shrink(runner, 0.1);
      startDash(runner, { x: 0, y: 1 }, MAX_SPEED_ABSOLUTE, 60);
      shoot(state, { position: { x: -9, y: 0 }, velocity: { x: 18 * 60, y: 0 }, radius: 0.05 });
      return ofType(play(state, 1), "PROJECTILE_HIT").length;
    };
    expect(fireAt(-0.2)).toBe(1);
    expect(fireAt(0.1)).toBe(0);
  });

  it("damage the prop that stops them", () => {
    const crate = { id: "crate", shape: box(0, 0, 0.05, 1), hp: 14, restitution: 0.5 };
    const state = scene({ rulesetId: "chaos_tiktok", layers: { destructibles: [crate] } });
    const fire = () => shoot(state, { position: { x: -4, y: 0 }, velocity: { x: 900, y: 0 } });
    fire();
    expect(ofType(play(state, 1), "PROP_SHATTER")).toEqual([]);
    fire();
    expect(ofType(play(state, 1), "PROP_SHATTER").map((event) => event.propId)).toEqual(["crate"]);
    fire();
    expect(ofType(play(state, 1), "PROJECTILE_BLOCKED").map((event) => event.at.x)).toEqual([9.9]);
  });
});

describe("dashes", () => {
  it("ricochet between walls thinner than one step and never pass through", () => {
    const rng = createRng("dashes");
    let bounces = 0;
    for (let i = 0; i < 200; i++) {
      const state = scene({ layers: { obstacles: [thinWall, obstacle("far_wall", box(-1.5, 0, 0.01, 8))] } });
      const runner = place(state.bodies[0]!, { x: -0.75 + nextSigned(rng) * 0.6, y: nextSigned(rng) }, { x: 0, y: 0 });
      shrink(runner, 0.1);
      startDash(runner, { x: 1, y: nextSigned(rng) }, MAX_SPEED_ABSOLUTE, 60);
      for (let tick = 0; tick < 60; tick++) {
        bounces += ofType(play(state, 1), "WALL_BOUNCE").length;
        expect(Math.abs(runner.position.x + 0.75)).toBeLessThanOrEqual(0.64 + 1e-9);
      }
    }
    expect(bounces).toBeGreaterThan(800);
  });
});

describe("sensors", () => {
  it("report a strip that a fast body enters and leaves within one tick", () => {
    // 0.04 wide against a 0.175 step: wherever the steps happen to fall, it is crossed exactly once.
    const strip = { id: "strip", tag: "zone.road", shape: box(0, 0, 0.02, 2) };
    let withinOneTick = 0;
    for (let phase = 0; phase < 40; phase++) {
      const state = scene({ layers: { zones: [strip] } });
      const runner = place(state.bodies[0]!, { x: -1 - phase * 0.005, y: 0 }, { x: 1, y: 0 });
      startDash(runner, { x: 1, y: 0 }, MAX_SPEED_ABSOLUTE, 60);
      const events = play(state, 30);
      const [entry, ...entries] = ofType(events, "ZONE_ENTER");
      const [exit, ...exits] = ofType(events, "ZONE_EXIT");
      expect([entries, exits, runner.zones]).toEqual([[], [], []]);
      if (entry!.tick === exit!.tick) withinOneTick++;
    }
    expect(withinOneTick).toBeGreaterThan(25);
  });

  it("report a strip reached only between two wall bounces", () => {
    // The strip hugs the right wall. The body touches it at the bounce and ends the tick clear of it.
    const strip = { id: "strip", tag: "zone.road", shape: box(9.5, 0, 0.005, 2) };
    const state = scene({ layers: { zones: [strip] } });
    const runner = place(state.bodies[0]!, { x: 9.42, y: 0 }, { x: 9.8, y: 0 });
    const events = play(state, 1);
    expect(runner.position.x).toBeLessThan(9.49);
    expect(ofType(events, "ZONE_ENTER").map((event) => event.zoneId)).toEqual(["strip"]);
    expect(ofType(events, "ZONE_EXIT").map((event) => event.zoneId)).toEqual(["strip"]);
  });
});

describe("moving bodies", () => {
  it("cannot pass through each other, however small and fast", () => {
    // Together they close 0.35 units per tick, far more than their 0.2 combined radius.
    const closing = 2 * MAX_SPEED_ABSOLUTE * TICK_SECONDS;
    for (let phase = 0; phase < 40; phase++) {
      const state = scene();
      const [a, b] = state.bodies as [Body, Body];
      place(a, { x: -1, y: 0 }, { x: 1, y: 0 });
      place(b, { x: 1 + (closing * phase) / 40, y: 0 }, { x: -1, y: 0 });
      for (const body of [a, b]) {
        shrink(body, 0.1);
        startDash(body, body.heading, MAX_SPEED_ABSOLUTE, 60);
        body.velocity.x *= MAX_SPEED_ABSOLUTE;
      }
      expect(ofType(play(state, 20), "BODY_COLLISION")).toHaveLength(1);
      expect(a.position.x).toBeLessThan(b.position.x);
    }
  });

  it("are not squeezed through a thin wall by a heavy pile-up", () => {
    // Blocks above and below keep the small body in front of the wall while three heavy ones ram it.
    const niche = [obstacle("above", box(-0.2, -0.45, 0.2, 0.2)), obstacle("below", box(-0.2, 0.45, 0.2, 0.2))];
    const state = scene({ teams: [0, 1, 1, 1], layers: { obstacles: [thinWall, ...niche] } });
    const [light, ...heavies] = state.bodies as [Body, ...Body[]];
    light.stats = { ...light.stats, radius: 0.24, mass: 0.2 };
    place(light, { x: -0.3, y: 0 }, { x: 0, y: 0 });
    heavies.forEach((heavy, i) => {
      heavy.stats = { ...heavy.stats, radius: 0.5, mass: 6, contactDamage: { min: 0, max: 0 } };
      place(heavy, { x: -2 - i * 1.5, y: 0 }, { x: 3.5, y: 0 });
    });
    let rammed = 0;
    for (let i = 0; i < 1200; i++) {
      for (const heavy of heavies) setVelocity(heavy, 9, -heavy.position.y * 3);
      stepMatch(state);
      rammed += state.contacts.filter((contact) => contact.a === light.entityId && contact.tick === state.tick).length;
      expect(Math.max(...state.bodies.map((body) => body.position.x))).toBeLessThan(0);
    }
    expect(rammed).toBeGreaterThan(100);
  });
});

describe("whole matches", () => {
  it.each(["standard_balanced", "chaos_tiktok"] as const)("keep every body out of every solid on %s", (rulesetId) => {
    let deepest = 0;
    for (const seed of ["a", "b", "c", "d", "e", "f"]) {
      const { config, content } = setup(seed < "d" ? "3v3" : "royale", seed, rulesetId);
      const state = createMatch(config, content);
      while (!state.result) {
        stepMatch(state);
        for (const { position, stats } of state.bodies) {
          for (const { collider } of state.solids) {
            deepest = Math.max(deepest, stats.radius - nearestSurface(collider, position.x, position.y).distance);
          }
        }
      }
    }
    expect(deepest).toBeLessThan(1e-9);
  });
});
