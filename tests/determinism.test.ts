import { describe, expect, it } from "vitest";
import { checksum } from "../src/core/math/checksum";
import { ENGINE_VERSION } from "../src/core/sim/constants";
import { createMatch, runMatch, stepMatch } from "../src/core/sim/match";
import { setupCasters } from "./fixtures/gas";
import { setup, type Mode, type RulesetId } from "./fixtures/scene";

const cases: [Mode, RulesetId][] = [
  ["1v1", "standard_balanced"],
  ["3v3", "chaos_tiktok"],
  ["royale", "chaos_tiktok"],
];

describe("determinism", () => {
  it.each(cases)("replays %s on %s tick for tick from the same seed", (mode, rulesetId) => {
    const first = setup(mode, "ตำบลไฟต์", rulesetId);
    const second = setup(mode, "ตำบลไฟต์", rulesetId);
    expect(runMatch(second.config, second.content)).toEqual(runMatch(first.config, first.content));
  });

  it("plays a different match from a different seed", () => {
    const [a, b] = ["one", "two"].map((seed) => setup("1v1", seed)).map(({ config, content }) => runMatch(config, content));
    expect(b!.checksums[1]).not.toEqual(a!.checksums[1]);
  });

  /**
   * Comparing a build with itself cannot notice that a change altered old seeds. This can: each digest covers
   * the final state of 20 matches. If it fails and the new behaviour is intended, bump ENGINE_VERSION and
   * record the new values.
   */
  const digest = (play: typeof setup | typeof setupCasters, mode: Mode, rulesetId: RulesetId) => {
    const finals = Array.from({ length: 20 }, (_, i) => {
      const { config, content } = play(mode, `golden-${i}`, rulesetId);
      return runMatch(config, content).checksums.at(-1)!.hash;
    });
    return checksum(finals).toString(16);
  };

  it("still plays 60 recorded matches the way engine 1.2.0 did", () => {
    expect(ENGINE_VERSION).toBe("1.2.0");
    const digests = cases.map(([mode, rulesetId]) => digest(setup, mode, rulesetId));
    expect(digests).toEqual(["4a173327", "921d525c", "e29d5713"]);
  });

  it.each([
    ["1v1", "standard_balanced", "b19686d8"],
    ["3v3", "chaos_tiktok", "1bbf427f"],
    ["royale", "chaos_tiktok", "287793cf"],
  ] as const)("and 20 of %s on %s with abilities", (mode, rulesetId, expected) => {
    expect(digest(setupCasters, mode, rulesetId)).toBe(expected);
  });

  it("replays every ability tick for tick from the same seed", () => {
    for (const [mode, rulesetId] of cases) {
      const [first, second] = [0, 1].map(() => setupCasters(mode, "ตำบลไฟต์", rulesetId));
      expect(runMatch(second!.config, second!.content)).toEqual(runMatch(first!.config, first!.content));
    }
  });

  it.each([
    ["plain bodies", setup],
    ["casters", setupCasters],
  ] as const)("continues identically from a structured clone of a match of %s, as a worker or a replay seek would", (_, play) => {
    const { config, content } = play("3v3", "handoff", "chaos_tiktok");
    const original = createMatch(config, content);
    // Not one lucky moment: a clone is taken over and over, whatever is in flight just then.
    const clones = Array.from({ length: 8 }, () => {
      for (let i = 0; i < 97; i++) stepMatch(original);
      return structuredClone(original);
    });
    expect(clones.at(-1)!.result).toBeNull();
    while (!original.result) stepMatch(original);
    for (const clone of clones) {
      while (!clone.result) stepMatch(clone);
      expect(clone).toEqual(original);
    }
  });
});

describe("state checksums", () => {
  it("are taken at the start, every 60 ticks and on the deciding tick", () => {
    const { config, content } = setup("3v3", "checkpoints");
    const { result, checksums } = runMatch(config, content);
    expect(result.endTick % 60).not.toBe(0);
    const expected = Array.from({ length: Math.floor(result.endTick / 60) + 1 }, (_, i) => i * 60);
    expect(checksums.map((entry) => entry.tick)).toEqual([...new Set([...expected, result.endTick])]);
  });

  it("differ before the first tick when two players hold different data", () => {
    const hashAtStart = (tune: (world: ReturnType<typeof setup>) => void) => {
      const world = setup("1v1", "content");
      world.content.roster = structuredClone(world.content.roster);
      tune(world);
      return createMatch(world.config, world.content).checksums[0]!.hash;
    };
    const hashes = [
      hashAtStart(() => {}),
      hashAtStart(({ content }) => (content.ruleset.impactMultiplier = 1.1)),
      hashAtStart(({ content }) => (content.map.zones[0]!.tag = "zone.water")),
      hashAtStart(({ content }) => (content.roster[0]!.stats.maxHp += 1)),
      hashAtStart(({ config }) => (config.seed = "content2")),
    ];
    expect(new Set(hashes).size).toBe(hashes.length);
  });

  it("catch a desync in the random stream before any position shows it", () => {
    const { config, content } = setup("1v1", "desync");
    const [good, bad] = [createMatch(config, content), createMatch(config, content)];
    bad.bodies[0]!.rng.state ^= 1;
    for (let i = 0; i < 60; i++) {
      stepMatch(good);
      stepMatch(bad);
    }
    expect(bad.bodies.map((body) => body.position)).toEqual(good.bodies.map((body) => body.position));
    expect(bad.checksums[1]).not.toEqual(good.checksums[1]);
  });
});

describe("matches without checksums", () => {
  it.each([
    ["plain bodies", setup],
    ["casters", setupCasters],
  ] as const)("play %s exactly as with them, leaving state.checksums empty", (_, play) => {
    const { config, content } = play("3v3", "unhashed", "chaos_tiktok");
    const drive = (checksums: boolean) => {
      const state = createMatch(config, content, { checksums });
      const events = [...state.events];
      while (!state.result) {
        stepMatch(state, { checksums });
        events.push(...state.events);
      }
      return { state, events };
    };
    const [hashed, unhashed] = [drive(true), drive(false)];
    expect(unhashed.state.result).toEqual(hashed.state.result);
    expect(unhashed.events).toEqual(hashed.events);
    expect(hashed.state.checksums.length).toBeGreaterThan(1);
    expect(unhashed.state.checksums).toEqual([]);
  });
});

describe("checksum", () => {
  // Pinned against the Object.entries(...).flat() version, so a faster walk cannot change a hash.
  it("hashes nested plain data as it always has", () => {
    const bare: Record<string, unknown> = Object.create(null);
    bare.tag = "zone.water";
    bare.list = [1, [2, "สาม"]];
    const nested = {
      name: "ตำบลไฟต์",
      tags: ["zone.water", "ลาน"],
      stats: { maxHp: 120, ratios: [0.5, -0.25] },
      flag: true,
      gone: undefined,
      none: null,
    };
    expect([nested, bare, {}, [], "ตำบล"].map((value) => checksum(value).toString(16))).toEqual([
      "a7a0369d",
      "729ec6fa",
      "9be17165",
      "9be17165",
      "9a6bf204",
    ]);
    expect(checksum(-0)).toBe(checksum(0));
  });

  it("refuses what it cannot hash faithfully", () => {
    expect(() => checksum(new Map([[1, 2]]))).toThrow(TypeError);
    expect(() => checksum({ held: new Set([1]) })).toThrow(TypeError);
    expect(() => checksum([Number.NaN])).toThrow(RangeError);
    expect(() => checksum({ speed: Infinity })).toThrow(RangeError);
  });
});
