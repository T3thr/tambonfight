import { describe, expect, it } from "vitest";
import type { MapDefinition } from "../src/core/schema/map";
import type { MatchConfig } from "../src/core/schema/match";
import { createMatch, spawnBody, stepMatch } from "../src/core/sim/match";
import type { Body } from "../src/core/sim/types";
import { box, ofType, place, play, scene, setup } from "./fixtures/scene";

type HazardDef = MapDefinition["hazards"][number];

describe("createMatch", () => {
  it("refuses a config that does not match its content", () => {
    const { config, content } = setup("1v1", "x");
    const [first, second] = config.fighters as [MatchConfig["fighters"][number], MatchConfig["fighters"][number]];
    const withFighter = (change: object) => ({ ...config, fighters: [{ ...first, ...change }, second] });
    expect(() => createMatch({ ...config, mapId: "elsewhere" }, content)).toThrow(/elsewhere/);
    expect(() => createMatch({ ...config, rulesetId: "chaos_tiktok" }, content)).toThrow(/chaos_tiktok/);
    expect(() => createMatch(withFighter({ fighterId: "ghost" }), content)).toThrow(/ghost is not in the roster/);
    expect(() => createMatch(withFighter({ spawnSlot: 99 }), content)).toThrow(/no spawn slot 99/);
  });

  it("launches along the picked direction, or a seeded one within about 60 degrees of the centre", () => {
    const { config, content } = setup("1v1", "x");
    config.fighters[0]!.launch = { x: 0, y: -0.2 };
    expect(createMatch(config, content).bodies[0]!.heading).toEqual({ x: 0, y: -1 });
    const leans = Array.from({ length: 200 }, (_, i) => {
      const { config: random, content: same } = setup("1v1", `launch-${i}`);
      return createMatch(random, same).bodies[0]!.heading;
    });
    expect(Math.min(...leans.map((heading) => heading.x))).toBeGreaterThan(0.49);
    expect(Math.max(...leans.map((heading) => heading.y))).toBeGreaterThan(0.7);
    expect(Math.min(...leans.map((heading) => heading.y))).toBeLessThan(-0.7);
  });
});

describe("match end", () => {
  /** Two fighters about to knock each other out in one exchange of blows. */
  function lastExchange(blows: [number, number]) {
    const state = scene();
    const [a, b] = state.bodies as [Body, Body];
    [a, b].forEach((body, i) => {
      body.stats = { ...body.stats, contactDamage: { min: blows[i]!, max: blows[i]! } };
      body.hp = 5;
      place(body, { x: i * 1.02, y: 0 }, { x: i === 0 ? 3 : -3, y: 0 });
    });
    const events = play(state, 10);
    return { state, events };
  }

  it("gives a double knockout to whoever was beaten by less", () => {
    const { state, events } = lastExchange([9, 12]);
    expect(ofType(events, "KO")).toHaveLength(2);
    expect(state.result).toMatchObject({ winnerTeamId: 1, reason: "knockout" });
    expect(events.at(-1)).toMatchObject({ type: "MATCH_END", winnerTeamId: 1 });
  });

  it("calls a perfect tie a draw rather than favour an id", () => {
    expect(lastExchange([9, 9]).state.result).toMatchObject({ winnerTeamId: null, reason: "knockout" });
  });

  it("goes to the healthier team at the time limit, counting the fallen as zero", () => {
    const timeUp = (hp: number[], teams: number[]) => {
      const state = scene({ teams });
      state.ruleset = { ...state.ruleset, maxTicks: 3 };
      state.bodies.forEach((body, i) => (body.hp = hp[i]!));
      state.bodies = state.bodies.filter((body) => body.hp > 0);
      play(state, 5);
      return state.result;
    };
    expect(timeUp([60, 50], [0, 1])).toEqual({ winnerTeamId: 0, reason: "time_limit", endTick: 3 });
    expect(timeUp([60, 0, 50, 50], [0, 0, 1, 1])).toMatchObject({ winnerTeamId: 1 });
    expect(timeUp([60, 60], [0, 1])).toMatchObject({ winnerTeamId: null });
  });

  it("does not let a summon keep a beaten team in the match", () => {
    const state = scene();
    const [owner, other] = state.bodies as [Body, Body];
    const { teamId, chirality, tags, stats, heading, entityId: ownerId } = owner;
    const summon = spawnBody(state, { ownerId, teamId, chirality, tags, stats, heading, position: { x: 5, y: 5 } });
    expect(summon).toMatchObject({ entityId: 3, ownerId });
    owner.hp = 0;
    play(state, 1);
    expect(state.result).toMatchObject({ winnerTeamId: other.teamId });
  });

  it("freezes the state and reports no event twice", () => {
    const { state } = lastExchange([9, 12]);
    const before = structuredClone(state);
    stepMatch(state);
    expect(state).toEqual({ ...before, events: [] });
  });
});

describe("shrinking ring", () => {
  it("hurts whoever is outside, in whole pulses, and nobody inside", () => {
    const state = scene();
    const ring = { startTick: 10, shrinkTicks: 5, endRadius: 3, pulseTicks: 10, pulseDamage: 4 };
    state.ruleset = { ...state.ruleset, ring };
    const [inside, outside] = state.bodies as [Body, Body];
    place(inside, { x: 0, y: 2.9 }, { x: 0, y: 0 }).immobileTicks = 1e6;
    const pulses = ofType(play(state, 40), "DAMAGE");
    expect(pulses.map(({ tick, entityId, cause, amount }) => [tick, entityId, cause, amount])).toEqual([
      [20, outside.entityId, "ring", 4],
      [30, outside.entityId, "ring", 4],
      [40, outside.entityId, "ring", 4],
    ]);
  });
});

describe("signature hazards", () => {
  const cart: HazardDef = {
    id: "cart",
    shape: box(-6, 0, 0.1, 1),
    travel: { x: 12, y: 0 },
    startTick: [5, 5],
    warningTicks: 60,
    activeTicks: 6,
    recoveryTicks: 20,
    repeats: 2,
    damage: 9,
    impulse: 12,
    immuneTags: ["trait.amphibian"],
  };

  it("telegraph, strike, recover and repeat on schedule", () => {
    const state = scene({ rulesetId: "chaos_tiktok", layers: { hazards: [cart] } });
    const stages = ofType(play(state, 300), "HAZARD_STAGE").map(({ tick, stage }) => [tick, stage]);
    expect(stages).toEqual([
      [5, "warning"],
      [65, "active"],
      [71, "recovery"],
      [91, "warning"],
      [151, "active"],
      [157, "recovery"],
      [177, "idle"],
    ]);
  });

  it("hit everyone on the route once, even between two steps, and shove them along it", () => {
    // The cart is 0.2 wide and covers 2 units per tick.
    for (let x = -4; x <= 4; x += 0.37) {
      const state = scene({ teams: [0, 1, 1], rulesetId: "chaos_tiktok", layers: { hazards: [{ ...cart, repeats: 1 }] } });
      const [bystander, immune] = state.bodies as [Body, Body];
      place(bystander, { x, y: 0.5 }, { x: 0, y: 0 }).immobileTicks = 1e6;
      place(immune, { x, y: -0.8 }, { x: 0, y: 0 }).immobileTicks = 1e6;
      immune.tags = [...immune.tags, "trait.amphibian"];
      play(state, 64);
      expect(bystander.hp).toBe(bystander.stats.maxHp);
      const hits = ofType(play(state, 10), "DAMAGE").filter((event) => event.cause === "hazard");
      expect(hits).toEqual([expect.objectContaining({ entityId: bystander.entityId, sourceId: null, amount: 9 })]);
      expect(bystander.velocity.x).toBeGreaterThan(5);
    }
  });

  it("start at a seeded tick inside their window", () => {
    const starts = Array.from({ length: 60 }, (_, i) => {
      const { config, content } = setup("1v1", `hazard-${i}`, "chaos_tiktok");
      return createMatch(config, content).hazards[0]!.startTick;
    });
    expect(Math.min(...starts)).toBeGreaterThanOrEqual(480);
    expect(Math.max(...starts)).toBeLessThanOrEqual(720);
    expect(new Set(starts).size).toBeGreaterThan(30);
  });
});
