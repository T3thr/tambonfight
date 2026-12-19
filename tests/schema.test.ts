import { describe, expect, it } from "vitest";
import type { ZodType } from "zod";
import { abilitySchema, statusSchema } from "../src/core/schema/gas";
import { matchConfigSchema } from "../src/core/schema/match";
import { rosterEntrySchema } from "../src/core/schema/roster";
import { rulesetSchema } from "../src/core/schema/ruleset";
import { loadRuleset } from "../src/core/sim/rulesets";
import { fighters } from "./fixtures/fighters";
import { setup } from "./fixtures/scene";

/** Where validation failed, as dotted paths. */
function problems(schema: ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

describe("ruleset presets", () => {
  it("carry the two columns of docs/04 section 6", () => {
    expect(loadRuleset("standard_balanced")).toMatchObject({
      dynamicHazards: false,
      impactMultiplier: 1,
      stackGainMultiplier: 1,
      hardCc: { durationFactors: [1, 0.5, 0.25], windowTicks: 300, immuneTicks: 90 },
      summons: { maxPerOwner: 3, maxPerTeam: 5 },
      ring: { startTick: 40 * 60 },
    });
    expect(loadRuleset("chaos_tiktok")).toMatchObject({
      dynamicHazards: true,
      impactMultiplier: 1.6,
      stackGainMultiplier: 1.4,
      hardCc: { durationFactors: [1, 0.75, 0.5], immuneTicks: 48 },
      summons: { maxPerOwner: 5, maxPerTeam: 10 },
      ring: { startTick: 25 * 60 },
    });
  });

  it("reject control that grows on repeat and a ring that cannot finish in time", () => {
    const rules = loadRuleset("standard_balanced");
    expect(problems(rulesetSchema, { ...rules, hardCc: { ...rules.hardCc, durationFactors: [0.5, 1] } })).toEqual([
      "hardCc.durationFactors",
    ]);
    expect(problems(rulesetSchema, { ...rules, maxTicks: 3000 })).toEqual(["ring"]);
  });
});

describe("rosterEntrySchema", () => {
  const entry = fighters[0]!;

  it("accepts the fixtures", () => {
    expect(fighters.flatMap((fighter) => problems(rosterEntrySchema, fighter))).toEqual([]);
  });

  it.each([
    ["an id that would vanish from an export file name", { id: "หมาวัด" }, "id"],
    ["a display name without Thai", { nameTh: "Temple Dog" }, "nameTh"],
    ["the colon tags of docs/01", { tags: ["species:animal"] }, "tags.0"],
    ["two species", { tags: ["species.animal", "species.human"] }, "tags"],
    ["a status as an innate tag", { tags: ["species.animal", "status.shield"] }, "tags"],
    ["a body wider than maps are checked for", { stats: { ...entry.stats, radius: 0.7 } }, "stats.radius"],
    ["a backwards damage range", { stats: { ...entry.stats, contactDamage: { min: 9, max: 5 } } }, "stats.contactDamage"],
  ])("rejects %s", (_, change, path) => {
    expect(problems(rosterEntrySchema, { ...entry, ...change })).toContain(path);
  });
});

describe("GAS definitions", () => {
  const merit = {
    id: "merit",
    nameTh: "แต้มบุญ",
    tags: ["status.buff"],
    stackingPolicy: "AdditiveIntensity",
    durationTicks: null,
    maxStacks: 4,
    modifiers: [],
    onOverflow: { consumeStacks: 4, abilityId: "ufo_beam_barrage", telegraphTicks: 45, cinematicBeat: true },
  };
  const checkpoint = {
    id: "checkpoint",
    nameTh: "ตั้งด่านกวดขัน",
    tags: ["trait.aoe"],
    trigger: { kind: "charged", chargeTicks: 480 },
    telegraphTicks: 20,
    delivery: { kind: "zone", radius: 1.4, durationTicks: 240 },
    effects: [
      { kind: "apply_status", statusId: "rooted", stacks: 1, to: "target" },
      { kind: "purge", matchTags: ["status.buff"], requireTargetTags: ["status.intoxicated"], bonusDamagePerPurged: 6 },
    ],
    modifiers: [],
  };
  const templeManners = {
    id: "temple_manners",
    nameTh: "รู้คุณข้าวก้นบาตร",
    tags: [],
    trigger: { kind: "passive" },
    telegraphTicks: 0,
    delivery: { kind: "self" },
    effects: [],
    modifiers: [{ stat: "damage", bucket: "mul", value: 0.75, when: { defenderTags: ["faction.temple"] } }],
  };

  it("can express an overflow ultimate, a conditional purge and a tag passive", () => {
    expect(problems(statusSchema, merit)).toEqual([]);
    expect(problems(abilitySchema, checkpoint)).toEqual([]);
    expect(problems(abilitySchema, templeManners)).toEqual([]);
  });

  it.each([
    ["an undeclared stacking policy", { stackingPolicy: undefined }, "stackingPolicy"],
    ["overflow on a status that does not build stacks", { stackingPolicy: "RefreshDuration" }, "onOverflow"],
    ["consuming more stacks than exist", { maxStacks: 3 }, "onOverflow.consumeStacks"],
  ])("rejects %s", (_, change, path) => {
    expect(problems(statusSchema, { ...merit, ...change })).toEqual([path]);
  });

  it.each([
    ["a cast that does nothing", { effects: [] }, "effects"],
    ["a passive that casts", { trigger: { kind: "passive" } }, "effects"],
    ["an unknown trigger event", { trigger: { kind: "event", on: "on_sneeze" } }, "trigger.on"],
    ["a misspelt field", { telegraph: 20 }, ""],
  ])("rejects %s", (_, change, path) => {
    expect(problems(abilitySchema, { ...checkpoint, ...change })).toEqual([path]);
  });
});

describe("matchConfigSchema", () => {
  const { config } = setup("3v3", "ตำบลไฟต์");
  const [first, ...others] = config.fighters;
  const withFirst = (change: object) => ({ ...config, fighters: [{ ...first, ...change }, ...others] });

  it("accepts every mode", () => {
    for (const mode of ["1v1", "3v3", "royale"] as const) {
      expect(problems(matchConfigSchema, setup(mode, "x").config)).toEqual([]);
    }
  });

  it.each([
    ["a shared spawn slot", withFirst({ spawnSlot: 1 }), "fighters"],
    ["a single team", { ...config, fighters: config.fighters.map((pick) => ({ ...pick, teamId: 0 })) }, "fighters"],
    ["an aim with no direction", withFirst({ launch: { x: 0, y: 0 } }), "fighters.0.launch"],
    ["an aim so long that it would overflow", withFirst({ launch: { x: 1e200, y: 0 } }), "fighters.0.launch.x"],
    ["an empty seed", { ...config, seed: "" }, "seed"],
  ])("rejects %s", (_, value, path) => {
    expect(problems(matchConfigSchema, value)).toEqual([path]);
  });
});
