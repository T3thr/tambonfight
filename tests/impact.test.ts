import { describe, expect, it } from "vitest";
import { WALL_SLAM_MIN_SPEED } from "../src/core/sim/constants";
import { applyKnockback, setVelocity } from "../src/core/sim/impact";
import { startDash } from "../src/core/sim/movement";
import type { Body, MatchState } from "../src/core/sim/types";
import { box, obstacle, ofType, place, play, scene } from "./fixtures/scene";

/** Shove a body so that it leaves at `speed` units per second. */
const shove = (body: Body, speed: number, sourceId: number) =>
  applyKnockback(body, { x: (speed - body.velocity.x) * body.stats.mass, y: 0 }, sourceId);

describe("wall-slam", () => {
  const nearWall = (options?: Parameters<typeof scene>[0]): [MatchState, Body, Body] => {
    const state = scene(options);
    const [victim, shooter] = state.bodies as [Body, Body];
    place(victim, { x: 8.75, y: 0 }, { x: 0, y: 0 }).immobileTicks = 1e6;
    return [state, victim, shooter];
  };

  it("deals floor(10 x force x mass x ruleset) and credits whoever shoved", () => {
    for (const [rulesetId, scale] of [["standard_balanced", 1], ["chaos_tiktok", 1.6]] as const) {
      const [state, victim, shooter] = nearWall({ rulesetId });
      shove(victim, 9, shooter.entityId);
      const events = play(state, 20);
      const [slam, ...more] = ofType(events, "WALL_SLAM");
      expect(more).toEqual([]);
      expect(slam!.speed).toBeGreaterThan(7);
      expect(slam!.damage).toBe(Math.floor(10 * ((slam!.speed - 5) / 3) * victim.stats.mass * scale));
      expect(slam).toMatchObject({ entityId: victim.entityId, sourceId: shooter.entityId, normal: { x: -1, y: 0 } });
      expect(ofType(events, "DAMAGE")).toEqual([
        expect.objectContaining({ cause: "wall_slam", sourceId: shooter.entityId, amount: slam!.damage }),
      ]);
      expect(victim.hp).toBe(victim.stats.maxHp - slam!.damage);
    }
  });

  it("needs both a shove and enough speed into the surface", () => {
    const [unshoved, runner] = nearWall();
    place(runner, { x: 8.5, y: 0 }, { x: 9, y: 0 });
    const [gentle, victim, shooter] = nearWall();
    shove(victim, WALL_SLAM_MIN_SPEED, shooter.entityId);
    const [grazing, slider, other] = nearWall();
    slider.position.x = 9.3;
    applyKnockback(slider, { x: 2 * slider.stats.mass, y: 9 * slider.stats.mass }, other.entityId);
    for (const state of [unshoved, gentle, grazing]) {
      const events = play(state, 40);
      expect(ofType(events, "WALL_BOUNCE").length).toBeGreaterThan(0);
      expect(ofType(events, "WALL_SLAM")).toEqual([]);
    }
  });

  it("pays out once per shove, even when a narrow alley returns the body at slamming speed", () => {
    const alley = { obstacles: [obstacle("stall", box(8, 0, 0.2, 5))] };
    const [state, victim, shooter] = nearWall({ layers: alley });
    shove(victim, 9, shooter.entityId);
    const events = play(state, 30);
    const fastHits = ofType(events, "WALL_BOUNCE").filter((bounce) => bounce.speed > WALL_SLAM_MIN_SPEED);
    expect(fastHits.length).toBeGreaterThan(1);
    expect(ofType(events, "WALL_SLAM")).toHaveLength(1);

    shove(victim, 9, shooter.entityId);
    expect(ofType(play(state, 30), "WALL_SLAM")).toHaveLength(1);
  });

  it("also follows from a plain body hit that throws a lighter enemy", () => {
    const state = scene();
    const [bull, victim] = state.bodies as [Body, Body];
    bull.stats = { ...bull.stats, radius: 0.6, mass: 4 };
    victim.stats = { ...victim.stats, radius: 0.4, mass: 0.6 };
    place(bull, { x: 6.5, y: 0 }, { x: 9, y: 0 });
    place(victim, { x: 8, y: 0 }, { x: -3.5, y: 0 });
    const slams = ofType(play(state, 30), "WALL_SLAM");
    expect(slams).toEqual([expect.objectContaining({ entityId: victim.entityId, sourceId: bull.entityId })]);
  });
});

describe("an enemy pinned against a wall", () => {
  it("is one long touch, not a hit and a slam every few ticks", () => {
    const state = scene();
    const [bull, victim] = state.bodies as [Body, Body];
    bull.stats = { ...bull.stats, radius: 0.6, mass: 8 };
    place(bull, { x: 8, y: 0 }, { x: 8, y: 0 });
    place(victim, { x: 9.3, y: 0 }, { x: 0, y: 0 });
    let touching = 0;
    const events = [];
    for (let i = 0; i < 60; i++) {
      setVelocity(bull, 8, 0);
      events.push(...play(state, 1));
      if (state.contacts.some((contact) => contact.tick === state.tick)) touching++;
    }
    expect(touching).toBeGreaterThan(5);
    expect(ofType(events, "BODY_COLLISION")).toHaveLength(1);
    expect(ofType(events, "WALL_SLAM")).toHaveLength(1);
  });
});

describe("pinball chain", () => {
  /** Three teammates in a row along y = 0, an enemy parked far away who does the shoving. */
  const line = (rulesetId?: "chaos_tiktok"): [MatchState, Body, Body, Body, Body] => {
    const state = scene({ teams: [0, 0, 0, 1], rulesetId });
    const [a, b, c, enemy] = state.bodies as [Body, Body, Body, Body];
    [a, b, c].forEach((body, i) => (place(body, { x: 6.6 + i * 1.2, y: 0 }, { x: 0, y: 0 }).immobileTicks = 1e6));
    return [state, a, b, c, enemy];
  };

  it.each([
    [undefined, [4, 8]],
    ["chaos_tiktok", [6, 12]],
  ] as const)("escalates from teammate to teammate and on into the wall (%s)", (rulesetId, damages) => {
    const [state, a, b, c, enemy] = line(rulesetId);
    shove(a, 9.8, enemy.entityId);
    const events = play(state, 72);
    const [first, second] = ofType(events, "PINBALL_BOUNCE");
    expect(first).toMatchObject({ carrierId: a.entityId, entityId: b.entityId, chain: 1, damage: damages[0] });
    expect(second).toMatchObject({ carrierId: b.entityId, entityId: c.entityId, chain: 2, damage: damages[1] });
    expect([first!.sourceId, second!.sourceId]).toEqual([enemy.entityId, enemy.entityId]);
    expect(ofType(events, "WALL_SLAM")).toEqual([
      expect.objectContaining({ entityId: c.entityId, sourceId: enemy.entityId }),
    ]);
  });

  it("keeps escalating when an alley throws teammates back together, yet stops at x5 and within 1.2 s", () => {
    const state = scene({ teams: [0, 0, 0, 1], layers: { obstacles: [obstacle("left", box(6.1, 0, 0.2, 5))] } });
    const [a, b, c, enemy] = state.bodies as [Body, Body, Body, Body];
    [a, b, c].forEach((body, i) => {
      body.stats = { ...body.stats, restitution: 1, maxHp: 1000 };
      body.hp = 1000;
      place(body, { x: 6.9 + i * 1.15, y: 0 }, { x: 0, y: 0 }).immobileTicks = 1e6;
    });
    shove(a, 9.8, enemy.entityId);
    const hits = ofType(play(state, 600), "PINBALL_BOUNCE");
    expect(hits.map((hit) => hit.chain)).toEqual([1, 2, 3, 4, 5]);
    expect(hits.at(-1)!.tick).toBeLessThanOrEqual(72);
  });

  it("hands on the time that is left, so a chain cannot outlive the shove that started it", () => {
    const [state, a, b, , enemy] = line();
    shove(a, 9.8, enemy.entityId);
    const started = state.tick;
    play(state, 72, () => b.knockback !== null);
    expect(b.knockback).toMatchObject({ chain: 1, ticksLeft: 72 - (state.tick - started) });
  });

  it("knocks a dashing teammate out of its dash", () => {
    const [state, a, b, , enemy] = line();
    startDash(b, { x: 0, y: 1 }, 2, 60);
    shove(a, 9.8, enemy.entityId);
    play(state, 20, () => b.knockback !== null);
    expect(b.knockback).not.toBeNull();
    expect(b.dash).toBeNull();
  });

  it("is not set off by an unshoved teammate or by an enemy", () => {
    const [calm, runner] = line();
    place(runner, { x: 5, y: 0 }, { x: 9, y: 0 });
    const bumps = play(calm, 30);
    expect(ofType(bumps, "BODY_COLLISION").length).toBeGreaterThan(0);
    expect(ofType(bumps, "PINBALL_BOUNCE")).toEqual([]);

    const duel = scene();
    const [victim, enemy] = duel.bodies as [Body, Body];
    place(victim, { x: 1, y: 0 }, { x: 0, y: 0 });
    place(enemy, { x: 3, y: 0 }, { x: 0, y: 0 }).immobileTicks = 1e6;
    shove(victim, 9, enemy.entityId);
    const events = play(duel, 30);
    expect(ofType(events, "BODY_COLLISION").length).toBeGreaterThan(0);
    expect(ofType(events, "PINBALL_BOUNCE")).toEqual([]);
  });
});
