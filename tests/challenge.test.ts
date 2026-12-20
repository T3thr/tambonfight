import { afterEach, describe, expect, it, vi } from "vitest";
import { changeSetup, configOf, DEFAULT_SETUP, matchOf, MODES, type MatchSetup } from "../src/components/arena/match-setup";
import { ENGINE_VERSION } from "../src/core/sim/constants";
import { createMatch, runMatch } from "../src/core/sim/match";
import { checkMatch, decodeChallenge, encodeChallenge, fingerprintOf } from "../src/studio/challenge";
import { DEFAULT_DIRECTOR } from "../src/studio/director";
import { analyzeMatch } from "../src/studio/seed-scout";
import { deleteReplay, getReplay, listReplays, saveReplay } from "../src/studio/storage";
import { useStudio } from "../src/studio/store";

const configFor = (change: Partial<MatchSetup> = {}) => configOf(changeSetup(DEFAULT_SETUP, change));
const launches = { 0: { x: -0.1234567890123, y: 1 }, 1: { x: Math.SQRT1_2, y: -Math.SQRT1_2 } };
const THAI = /[\u0E00-\u0E7F]/;

type Payload = { v: number; engineVersion: string; h0: string; config: Record<string, unknown> };
const open = (link: string): Payload => JSON.parse(Buffer.from(link, "base64url").toString("utf8"));
const seal = (payload: unknown) => Buffer.from(JSON.stringify(payload)).toString("base64url");
/** A link to a good match with something changed in it. */
const tampered = (change: (payload: Payload) => void) => {
  const payload = open(encodeChallenge(configFor()));
  change(payload);
  return decodeChallenge(seal(payload));
};

describe("challenge links", () => {
  it.each(MODES.map(({ id }) => id))("bring a %s match back exactly, aims and Thai seed included", (mode) => {
    for (const config of [configFor({ mode }), configFor({ mode, seed: "ซอย 9 🐶+/=", launches })]) {
      const link = encodeChallenge(config);
      expect(link).toMatch(/^[\w-]+$/);
      expect(decodeChallenge(link)).toEqual({ ok: true, config });
    }
  });

  it("carry the version, the engine and the checksum of tick 0", () => {
    const config = configFor({ launches });
    const h0 = createMatch(config, matchOf(config).content).checksums[0]!.hash.toString(16).padStart(8, "0");
    expect(open(encodeChallenge(config))).toEqual({ v: 1, engineVersion: ENGINE_VERSION, h0, config });
  });

  it("keep an aim that changes the match", () => {
    const [plain, aimed] = [configFor(), configFor({ launches })];
    const decoded = decodeChallenge(encodeChallenge(aimed));
    if (!decoded.ok) throw new Error(decoded.reason);
    const play = (config: typeof plain) => runMatch(config, matchOf(config).content).checksums;
    expect(play(decoded.config)).toEqual(play(aimed));
    expect(play(decoded.config)).not.toEqual(play(plain));
  });

  it("stay short enough for a chat message even with eight aims and the longest seed", () => {
    const aims = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i, { x: -Math.SQRT1_2 - i * 1e-9, y: 0.1234567890123 }]));
    const config = configFor({ mode: "royale", seed: "ก".repeat(64), launches: aims });
    expect(encodeChallenge(config).length).toBeLessThan(2000);
    expect(decodeChallenge(encodeChallenge(config)).ok).toBe(true);
  });

  it("are refused with a reason in Thai when damaged, and never throw", () => {
    const link = encodeChallenge(configFor());
    const broken = ["", " ", "%%%", "ลิงก์", link.slice(0, -9), `${link}AAAA`, link.replace(/^./, "_"), "A".repeat(5000), seal(null), seal([]), seal("x"), seal({ v: 1 }), Buffer.from([0xff, 0xfe]).toString("base64url")];
    for (const text of broken) {
      const result = decodeChallenge(text);
      expect(result, text.slice(0, 20)).toMatchObject({ ok: false, reason: "corrupt" });
      expect(!result.ok && result.messageTh).toMatch(THAI);
    }
    expect(tampered((payload) => (payload.v = 2))).toMatchObject({ reason: "corrupt" });
    expect(tampered((payload) => (payload.h0 = "xyz"))).toMatchObject({ reason: "corrupt" });
  });

  it("are refused when they name something this game does not have", () => {
    expect(tampered(({ config }) => (config.mapId = "moon_base"))).toMatchObject({ ok: false, reason: "unknown_content" });
    expect(tampered(({ config }) => (config.rulesetId = "no_rules"))).toMatchObject({ ok: false, reason: "unknown_content" });
    expect(tampered(({ config }) => ((config.fighters as { fighterId: string }[])[0]!.fighterId = "somtam_chef"))).toMatchObject({ ok: false, reason: "unknown_content" });
  });

  it("are refused when the config breaks its own rules", () => {
    const fighters = (config: Record<string, unknown>) => config.fighters as Record<string, unknown>[];
    const breaks: ((payload: Payload) => void)[] = [
      ({ config }) => (config.seed = ""),
      ({ config }) => (config.seed = "x".repeat(65)),
      ({ config }) => (config.extra = 1),
      ({ config }) => (fighters(config)[0]!.launch = { x: 0, y: 0 }),
      ({ config }) => (fighters(config)[0]!.launch = { x: 1e300, y: 0 }),
      ({ config }) => (fighters(config)[0]!.spawnSlot = 1),
      ({ config }) => (fighters(config)[0]!.spawnSlot = 99),
      ({ config }) => (fighters(config)[0]!.teamId = 1),
      (payload) => ((payload as { config: unknown }).config = null),
    ];
    for (const change of breaks) expect(tampered(change), String(change)).toMatchObject({ ok: false, reason: "invalid_config", messageTh: expect.stringMatching(THAI) });
  });

  it("say in Thai that the game's version differs, before anything else the other version may have changed", () => {
    const result = tampered((payload) => {
      payload.engineVersion = "9.9.9";
      payload.config.mapId = "moon_base";
    });
    expect(result).toMatchObject({ ok: false, reason: "engine_version" });
    expect(!result.ok && result.messageTh).toContain("เวอร์ชันเกมไม่ตรงกัน");
    expect(!result.ok && result.messageTh).toContain("9.9.9");
    expect(!result.ok && result.messageTh).toContain(ENGINE_VERSION);
  });

  it("say in Thai that the balance data differs when tick 0 does not match", () => {
    const result = tampered((payload) => (payload.h0 = payload.h0 === "00000000" ? "00000001" : "00000000"));
    expect(result).toMatchObject({ ok: false, reason: "checksum" });
    expect(!result.ok && result.messageTh).toContain("ค่าพลังหรือแมพ");
    // A seed changed by hand no longer belongs to its checksum either.
    expect(tampered(({ config }) => (config.seed = "other"))).toMatchObject({ reason: "checksum" });
  });
});

describe("saved replays", () => {
  const config = configFor();

  it("save nothing, list nothing and never throw without IndexedDB, as on a server", async () => {
    expect(typeof indexedDB).toBe("undefined");
    const summary = analyzeMatch(config, matchOf(config).content);
    expect(await saveReplay({ title: "x", config, directorOptions: DEFAULT_DIRECTOR, summary })).toBeNull();
    expect(await listReplays()).toEqual([]);
    expect(await getReplay(1)).toBeUndefined();
    await expect(deleteReplay(1)).resolves.toBeUndefined();
  });

  it("pass the same check as a challenge before they play", () => {
    const saved = fingerprintOf(config);
    expect(checkMatch(config, saved)).toEqual({ ok: true, config });
    expect(checkMatch(config, { ...saved, engineVersion: "1.0.0" })).toMatchObject({ reason: "engine_version" });
  });
});

describe("the studio store", () => {
  afterEach(() => {
    useStudio.setState(useStudio.getInitialState(), true);
  });

  it("drops scouted seeds when the matchup changes, and keeps them when one is picked", () => {
    const { changeDirector, changeSetup: change, setScout, setTab } = useStudio.getState();
    const analysis = analyzeMatch(configFor(), matchOf(configFor()).content);
    setScout({ status: "done", done: 1, total: 1, hits: [{ seed: "a", analysis }] });
    change({ seed: "a" });
    changeDirector({ watermark: "@me" });
    setTab("export");
    expect(useStudio.getState()).toMatchObject({ tab: "export", setup: { seed: "a" }, director: { intro: true, watermark: "@me" }, scout: { status: "done" } });
    change({ mode: "3v3" });
    expect(useStudio.getState()).toMatchObject({ setup: { mode: "3v3", mapId: "soi_and_mainroad_squad" }, scout: { status: "idle", hits: [] } });
  });
});

it("reads no browser global while the studio's modules load", async () => {
  // The libraries look around for a browser as they load, which is their business. They are only loaded once.
  await Promise.all([import("pixi.js"), import("mediabunny"), import("dexie"), import("zustand")]);
  vi.resetModules();
  const names = ["window", "document", "navigator", "localStorage", "indexedDB", "Worker", "OfflineAudioContext", "AudioContext", "VideoEncoder", "AudioEncoder", "MediaRecorder"];
  const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  const touched: string[] = [];
  for (const name of names) Object.defineProperty(globalThis, name, { configurable: true, get: () => void touched.push(name) });
  try {
    await import("../src/studio/store");
    await import("../src/studio/storage");
    await import("../src/studio/seed-scout-client");
    await import("../src/studio/exporter");
    expect(touched).toEqual([]);
  } finally {
    for (const [i, name] of names.entries()) {
      if (before[i]) Object.defineProperty(globalThis, name, before[i]);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
