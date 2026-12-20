import { describe, expect, it } from "vitest";
import type { ZodType } from "zod";
import { abilitySchema, statusSchema, synergySchema, zoneEffectSchema } from "../src/core/schema/gas";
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
    ["a primary active it does not have", { abilities: ["bark"], primaryActiveId: "bite" }, "primaryActiveId"],
    ["the same ability twice", { abilities: ["bark", "bark"] }, "abilities"],
  ])("rejects %s", (_, change, path) => {
    expect(problems(rosterEntrySchema, { ...entry, ...change })).toContain(path);
  });

  it("accepts any number of abilities, with or without a primary one", () => {
    const abilities = ["bark", "bite", "manners"];
    expect(problems(rosterEntrySchema, { ...entry, abilities, primaryActiveId: "bite" })).toEqual([]);
    expect(problems(rosterEntrySchema, { ...entry, abilities, primaryActiveId: null })).toEqual([]);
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

describe("M2 primitives", () => {
  const unit = fighters[0]!.stats;
  const ability = {
    id: "trick",
    nameTh: "กลเม็ด",
    tags: [],
    trigger: { kind: "charged", chargeTicks: 60 },
    telegraphTicks: 0,
    delivery: { kind: "self" },
    effects: [{ kind: "grant_guard", charges: 1, durationTicks: 180 }],
    modifiers: [],
  };
  const stun = {
    id: "stunned",
    nameTh: "มึนงง",
    tags: ["status.cc.hard", "status.stunned"],
    stackingPolicy: "RefreshDuration",
    durationTicks: 60,
    maxStacks: 1,
    modifiers: [],
    blocksMovement: true,
    blocksCasting: true,
  };
  const taunt = { ...stun, tags: ["status.cc.soft"], blocksMovement: undefined, blocksCasting: undefined, isTaunt: true };

  it.each([
    ["a guard", {}],
    ["a blink below a health threshold", {
      trigger: { kind: "hp_threshold", hpRatio: 0.35, maxUsesPerMatch: 1 },
      effects: [{ kind: "blink_decoy", unit, lifetimeTicks: 180, distance: 5, clearance: 0.3 }],
    }],
    ["a trail", {
      delivery: { kind: "trail", radius: 0.5, nodeIntervalTicks: 6, nodeLifetimeTicks: 90 },
      effects: [{ kind: "apply_status", statusId: "slipstream", stacks: 1, to: "allies" }],
    }],
    ["a reaction to bouncing off a wall", { trigger: { kind: "event", on: "on_wall_bounce" } }],
    ["a larger zone, or more damage beside a hurt teammate", {
      modifiers: [
        { stat: "zone_radius", bucket: "mul", value: 1.25, when: { zoneTags: ["zone.road"] } },
        { stat: "damage", bucket: "add", value: 0.2, when: { allyBelowHpRatio: 0.4 } },
      ],
    }],
  ])("can express %s", (_, change) => {
    expect(problems(abilitySchema, { ...ability, ...change })).toEqual([]);
  });

  it("can express a stun, a taunt, a drunken aim and a one-shot counter", () => {
    const buff = { ...stun, tags: ["status.buff"], blocksMovement: undefined, blocksCasting: undefined };
    for (const status of [stun, taunt, { ...buff, deflectDegrees: 25 }, { ...buff, consumeOnHit: true }]) {
      expect(problems(statusSchema, status)).toEqual([]);
    }
  });

  it.each([
    ["a stun that dodges diminishing returns", { ...stun, tags: ["status.debuff"] }, "tags"],
    ["hard CC that blocks nothing", { ...stun, blocksMovement: false, blocksCasting: false }, "tags"],
    ["a stun that never ends", { ...stun, durationTicks: null }, "durationTicks"],
    ["a taunt that is not soft CC", { ...taunt, tags: ["status.debuff"] }, "isTaunt"],
  ])("rejects %s", (_, status, path) => {
    expect(problems(statusSchema, status)).toEqual([path]);
  });

  it("holds synergies to ascending steps of 2, 4 and 6", () => {
    const modifiers = [{ stat: "speed", bucket: "add", value: 0.08 }];
    const steps = (...counts: number[]) => ({
      id: "street",
      nameTh: "สายถนน",
      tag: "faction.street",
      breakpoints: counts.map((count) => ({ count, modifiers })),
    });
    expect(problems(synergySchema, steps(2, 4, 6))).toEqual([]);
    expect(problems(synergySchema, steps(4, 2))).toEqual(["breakpoints"]);
    expect(problems(synergySchema, steps(3))).toEqual(["breakpoints.0.count"]);
  });

  it("holds a zone effect to a zone tag and at least one modifier", () => {
    const slow = { stat: "speed", bucket: "mul", value: 0.8, when: { excludeTags: ["trait.water"] } };
    const effect = { id: "wading", zoneTag: "zone.water", modifiers: [slow] };
    expect(problems(zoneEffectSchema, effect)).toEqual([]);
    expect(problems(zoneEffectSchema, { ...effect, zoneTag: "trait.water" })).toEqual(["zoneTag"]);
    expect(problems(zoneEffectSchema, { ...effect, modifiers: [] })).toEqual(["modifiers"]);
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
