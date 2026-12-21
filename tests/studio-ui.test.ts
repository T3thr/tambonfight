import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import HomePage from "../src/app/page";
import ReplaysPage from "../src/app/replays/page";
import StudioPage from "../src/app/studio/page";
import { buildMatch, changeSetup, configOf, configToSetup, DEFAULT_SETUP, game, MODES, type MatchSetup } from "../src/components/arena/match-setup";
import { AIMS } from "../src/components/studio/AimPad";
import { HIGHLIGHTS, matchTitle } from "../src/components/studio/labels";
import { challengeUrl, openMatch, openQuery, openReplay, parseStudioQuery, replayUrl } from "../src/components/studio/link";
import { teamSynergies } from "../src/components/studio/synergy";
import { exportMessage } from "../src/components/studio/use-clip-export";
import { synergyModifiers } from "../src/core/gas/synergy";
import { ENGINE_VERSION } from "../src/core/sim/constants";
import { createMatch } from "../src/core/sim/match";
import { decodeChallenge, encodeChallenge, fingerprintOf } from "../src/studio/challenge";
import { DEFAULT_DIRECTOR, type DirectorOptions } from "../src/studio/director";
import { ExportError } from "../src/studio/exporter";
import { captionsOf } from "../src/studio/hud-painter";
import { startScout, stopScout } from "../src/studio/scout-session";
import { analyzeMatch } from "../src/studio/seed-scout";
import type { ReplayRecord } from "../src/studio/storage";
import { useStudio } from "../src/studio/store";

const THAI = /[\u0E00-\u0E7F]/;
const setupFor = (change: Partial<MatchSetup> = {}) => changeSetup(DEFAULT_SETUP, change);
const fighter = (id: string) => game.roster.find((entry) => entry.id === id)!;

afterEach(() => {
  stopScout();
  useStudio.setState(useStudio.getInitialState(), true);
});

/* ─── Server render ────────────────────────────────────────── */

describe("the pages on the server", () => {
  /** Render twice with every browser global and every source of chance set to throw. */
  function renderBare(page: ComponentType): string {
    const trap = (name: string) => () => {
      throw new Error(`${name} during render`);
    };
    const names = ["window", "document", "navigator", "indexedDB", "localStorage", "Worker", "VideoEncoder", "MediaRecorder"];
    const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
    const spies = [vi.spyOn(Math, "random").mockImplementation(trap("Math.random")), vi.spyOn(Date, "now").mockImplementation(trap("Date.now"))];
    for (const name of names) Object.defineProperty(globalThis, name, { configurable: true, get: trap(name) });
    try {
      const first = renderToStaticMarkup(createElement(page));
      expect(renderToStaticMarkup(createElement(page))).toBe(first);
      return first;
    } finally {
      for (const [i, name] of names.entries()) {
        if (before[i]) Object.defineProperty(globalThis, name, before[i]);
        else Reflect.deleteProperty(globalThis, name);
      }
      for (const spy of spies) spy.mockRestore();
    }
  }

  it("render the studio with all three tabs, from the same state every time", () => {
    // Whatever an earlier visit left in the store must not reach the server's markup.
    useStudio.getState().changeSetup({ mode: "3v3", seed: "left-over" });
    useStudio.getState().setTab("export");
    const html = renderBare(StudioPage);
    expect(html).not.toContain("left-over");
    expect(html.match(/role="tab"/g)).toHaveLength(3);
    expect(html.match(/role="tabpanel"/g)).toHaveLength(3);
    expect(html.match(/role="tabpanel"[^>]*hidden/g)).toHaveLength(2);
    expect(html).toMatch(/id="tab-match" aria-selected="true"/);
    expect(html).toContain('data-testid="arena"');
    for (const label of [
      ...["ตัวละคร", "โบนัสทีม", "มุมเปิดของช่อง 1", "สุ่มซีด", "คัดลอกลิงก์ท้าสู้"],
      ...["อินโทรอาเขต (1.8วิ)", "เสียง SFX", "เส้นเซฟโซน TikTok", "ไม่ติดในคลิป", "แสดง HUD", "ข้อความคอมโบ", "คัตอินไม้ตาย", "พาดหัวฮุค (3 วิแรก)", "ลายน้ำ"],
      ...["เริ่มคัดฉาก", "ส่งออกคลิป", "บันทึกรีเพลย์", ...HIGHLIGHTS.map(({ label }) => label)],
      ...MODES.map(({ label }) => label),
      ...game.rulesets.map(({ nameTh }) => nameTh),
    ]) {
      expect(html, label).toContain(label);
    }
    // What the browser can export, and what the address asks for, is only known after hydration.
    expect(html).toContain("กำลังเช็กว่าเบราว์เซอร์นี้ส่งออกแบบไหนได้");
    expect(html).not.toContain('role="alert"');
  });

  it("show every sticker of the roster whole, never in a circle", () => {
    const html = renderBare(StudioPage);
    for (const { id } of game.roster) expect(html).toContain(`/sprites/fighters/${id}/idle.png`);
    expect(html).not.toContain("rounded-full");
  });

  it("render the replays as an empty shelf, with no date and no claim that there are none", () => {
    const html = renderBare(ReplaysPage);
    expect(html).toContain("รีเพลย์ที่บันทึก");
    expect(html).toMatch(/<output\b/);
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain("ยังไม่มีรีเพลย์");
    expect(html).not.toContain("บันทึกเมื่อ");
  });

  it("send the home page to the studio first", () => {
    const html = renderBare(HomePage);
    expect([...html.matchAll(/href="(\/[a-z]+)"/g)].map(([, href]) => href)).toEqual(["/studio", "/replays", "/arena"]);
    expect(html).toContain("เปิดสตูดิโอสร้างคลิป");
  });
});

/* ─── A config back into a setup ───────────────────────────── */

describe("configToSetup", () => {
  it.each(MODES.flatMap(({ id, maps }) => maps.map((mapId) => [id, mapId] as const)))("brings a %s on %s back from its link, aims included", (mode, mapId) => {
    const launches = { 0: { x: 0.6, y: -0.8 }, 1: { x: Math.SQRT1_2, y: Math.SQRT1_2 } };
    const config = configOf(setupFor({ mode, mapId, rulesetId: "standard_balanced", seed: "ซอย 9", launches }));
    const decoded = decodeChallenge(encodeChallenge(config));
    if (!decoded.ok) throw new Error(decoded.reason);
    const setup = configToSetup(decoded.config)!;
    expect(setup).toMatchObject({ mode, mapId, rulesetId: "standard_balanced", seed: "ซอย 9", launches });
    expect(setup.picks).toHaveLength(8);
    expect(configOf(setup)).toEqual(config);
    // Applied over a setup that had aims of its own, none of them may survive.
    const aimless = configToSetup(configOf(setupFor({ mode, mapId })))!;
    expect(configOf(changeSetup(setup, aimless)).fighters.every((entry) => !entry.launch)).toBe(true);
  });

  it("refuses what no mode here can play as it is, instead of playing something close to it", () => {
    const config = configOf(setupFor({ mode: "2v2" }));
    const [a, b, c, d] = config.fighters as [(typeof config.fighters)[0], (typeof config.fighters)[0], (typeof config.fighters)[0], (typeof config.fighters)[0]];
    const odd = [
      { ...config, fighters: [a, b, c] },
      { ...config, fighters: [a, b, c, { ...d, teamId: 0 }] },
      { ...config, fighters: [{ ...a, spawnSlot: 1 }, { ...b, spawnSlot: 0 }, c, d] },
      { ...config, mapId: "soi_and_mainroad_squad" },
      { ...config, mapId: "training_yard" },
      { ...configOf(setupFor({ mode: "royale" })), fighters: configOf(setupFor({ mode: "royale" })).fighters.map((entry, i) => ({ ...entry, teamId: i % 2 })) },
    ];
    for (const other of odd) expect(configToSetup(other), JSON.stringify(other)).toBeNull();
    expect(openMatch({ ok: true, config: odd[0]! })).toMatchObject({ ok: false, messageTh: expect.stringMatching(THAI) });
  });
});

/* ─── Synergies ────────────────────────────────────────────── */

describe("the team bonus chips", () => {
  const animals = game.synergies.find(({ tag }) => tag === "species.animal");

  it("name the step a team has reached and the next one, through 2, 4 and 6", () => {
    // Six different animals do not exist yet, so the chips are asked about made-up ones.
    const pack = Array.from({ length: 6 }, (_, i) => ({ ...fighter("temple_dog"), id: `animal_${i}`, tags: ["species.animal"] }));
    const at = (count: number) => teamSynergies(pack.slice(0, count), [animals!])[0];
    expect(at(0)).toBeUndefined();
    expect([1, 2, 3, 4, 5, 6].map((count) => [at(count)!.count, at(count)!.active, at(count)!.next])).toEqual([
      [1, null, 2],
      [2, 2, 4],
      [3, 2, 4],
      [4, 4, 6],
      [5, 4, 6],
      [6, 6, null],
    ]);
    expect(at(1)!.steps).toEqual([2, 4, 6]);
  });

  it("count a fighter picked twice once, and put the furthest along first", () => {
    const twice = teamSynergies([fighter("temple_dog"), fighter("temple_dog")], game.synergies);
    expect(twice.every(({ active, count }) => count === 1 && active === null)).toBe(true);
    const mixed = teamSynergies(["temple_dog", "bandit_cat", "ufo_master"].map(fighter), game.synergies);
    expect(mixed.map(({ count }) => count)).toEqual([...mixed.map(({ count }) => count)].sort((a, b) => b - a));
  });

  it("agree with the bonuses the engine hands out, for every pair and trio", () => {
    const teams = game.roster.flatMap((a, i) => game.roster.slice(i).flatMap((b, j) => [[a, b], ...game.roster.slice(i + j).map((c) => [a, b, c])]));
    expect(teams.length).toBeGreaterThan(100);
    for (const team of teams) {
      const shown = teamSynergies(team, game.synergies);
      const promised = game.synergies.flatMap(({ breakpoints, id }) => breakpoints.find(({ count }) => count === shown.find((chip) => chip.id === id)?.active)?.modifiers ?? []);
      expect(promised).toEqual(synergyModifiers(game.synergies, team));
    }
  });
});

/* ─── Addresses ────────────────────────────────────────────── */

describe("studio addresses", () => {
  it("are read from the query alone", () => {
    expect(parseStudioQuery("")).toBeNull();
    expect(parseStudioQuery("?utm=x")).toBeNull();
    expect(parseStudioQuery("?c=abc-_9")).toEqual({ kind: "challenge", code: "abc-_9" });
    expect(parseStudioQuery("?c=")).toEqual({ kind: "challenge", code: "" });
    expect(parseStudioQuery("?replay=12")).toEqual({ kind: "replay", id: 12 });
    expect(parseStudioQuery("?replay=2&c=abc")).toEqual({ kind: "challenge", code: "abc" });
    for (const id of ["", "x", "-1", "1.5", "1e3", "9".repeat(16)]) expect(parseStudioQuery(`?replay=${id}`)).toEqual({ kind: "replay", id: null });
    expect(parseStudioQuery(replayUrl(7).replace("/studio", ""))).toEqual({ kind: "replay", id: 7 });
  });

  it("lead from a copied link to the same match", async () => {
    const setup = setupFor({ mode: "royale", seed: "ลิงก์", launches: { 7: { x: -1, y: 0 } } });
    const { origin, pathname, search } = new URL(challengeUrl("https://example.com", configOf(setup)));
    expect([origin, pathname]).toEqual(["https://example.com", "/studio"]);
    const opened = await openQuery(search);
    expect(opened).toMatchObject({ ok: true, setup: { mode: "royale", seed: "ลิงก์", launches: { 7: { x: -1, y: 0 } } } });
    expect(opened!.ok && configOf(opened!.setup)).toEqual(configOf(setup));
  });

  it("say in Thai what is wrong with a broken link or a replay that is not here", async () => {
    expect(await openQuery("")).toBeNull();
    for (const search of ["?c=broken", "?c=", "?replay=1", "?replay=x"]) {
      expect(await openQuery(search), search).toMatchObject({ ok: false, messageTh: expect.stringMatching(THAI) });
    }
  });

  it("open a replay only where it plays out the same, and fill in switches it was saved without", () => {
    const match = buildMatch(setupFor({ seed: "saved" }));
    const { watermark: _, ...older } = { ...DEFAULT_DIRECTOR, showHud: false, hookHeadline: "ใครรอด" };
    const replay: ReplayRecord = {
      ...fingerprintOf(match.config),
      id: 1,
      schemaVersion: 1,
      createdAt: 0,
      title: matchTitle(match),
      config: match.config,
      directorOptions: older as DirectorOptions,
      summary: analyzeMatch(match.config, match.content),
    };
    expect(openReplay(replay)).toMatchObject({ ok: true, setup: { seed: "saved" }, director: { showHud: false, hookHeadline: "ใครรอด", watermark: "" } });
    // A replay has no other side to ask for a new link, so it gets words of its own.
    const said = [{ engineVersion: "1.0.0" }, { h0: replay.h0 === "00000000" ? "00000001" : "00000000" }].map((change) => {
      const opened = openReplay({ ...replay, ...change });
      if (opened.ok) throw new Error("opened a replay that plays out differently");
      expect(opened.messageTh).toContain("เล่นซ้ำให้เหมือนเดิมไม่ได้");
      expect(opened.messageTh).not.toMatch(/ลิงก์|ทั้งสองฝั่ง/);
      return opened.messageTh;
    });
    expect(said[0]).toContain("1.0.0");
    expect(said[0]).toContain(ENGINE_VERSION);
    expect(said[1]).toContain("ค่าพลังหรือแมพ");
  });
});

/* ─── SeedScout ────────────────────────────────────────────── */

describe("a scouting run", () => {
  const state = () => useStudio.getState();
  const underWay = () => vi.waitFor(() => expect(state().scout.hits.length).toBeGreaterThan(0), { timeout: 10_000, interval: 1 });

  it("ends the moment the matchup changes, and leaves nothing behind in the new one", async () => {
    const run = startScout({ count: 5000, filters: [] });
    await underWay();
    state().changeSetup({ picks: [...DEFAULT_SETUP.picks].reverse() });
    expect(state().scout).toEqual({ status: "idle", done: 0, total: 0, hits: [] });
    // It would take minutes if it had not been aborted.
    await run;
    expect(state().scout).toEqual({ status: "idle", done: 0, total: 0, hits: [] });
  });

  it("goes on when only the seed changes, and keeps its hits when it is stopped", async () => {
    const run = startScout({ count: 5000, filters: [] });
    await underWay();
    state().changeSetup({ seed: state().scout.hits[0]!.seed });
    expect(state().scout.status).toBe("running");
    stopScout();
    await run;
    const { done, hits, status, total } = state().scout;
    expect([status, total]).toEqual(["done", 5000]);
    expect(done).toBeLessThan(total);
    expect(hits.length).toBeGreaterThan(0);
  });

  it("gives way to the next one", async () => {
    const first = startScout({ count: 5000, filters: [] });
    const second = startScout({ count: 2, filters: [] });
    await Promise.all([first, second]);
    expect(state().scout).toMatchObject({ status: "done", done: 2, total: 2 });
  });
});

/* ─── Small things the tabs say and send ───────────────────── */

describe("the studio's words and numbers", () => {
  it("shows the hook for the first 3 seconds of a fight and the watermark throughout, the same in the preview and the clip", () => {
    const match = buildMatch(DEFAULT_SETUP);
    const director = { hookHeadline: "  ใครรอด ", watermark: " @me " };
    expect(captionsOf(match, director, 0)).toEqual({ mapName: match.content.map.nameTh, seed: match.config.seed, hookHeadline: "ใครรอด", watermark: "@me" });
    expect(captionsOf(match, director, 179 / 60).hookHeadline).toBe("ใครรอด");
    expect(captionsOf(match, director, 180 / 60)).toMatchObject({ hookHeadline: "", watermark: "@me" });
  });

  it("offers eight aims, each a unit vector that the engine takes", () => {
    expect(new Set(AIMS.map(({ x, y }) => `${x},${y}`)).size).toBe(8);
    for (const { x, y } of AIMS) {
      expect(Math.hypot(x, y)).toBeCloseTo(1, 12);
      const { config, content } = buildMatch(setupFor({ launches: { 0: { x, y } } }));
      const { heading } = createMatch(config, content).bodies[0]!;
      expect(heading.x).toBeCloseTo(x, 12);
      expect(heading.y).toBeCloseTo(y, 12);
    }
  });

  it("names a match by who meets whom", () => {
    expect(matchTitle(buildMatch(setupFor({ mode: "2v2" })))).toBe("หมาวัด + พี่วินปากซอย เจอ ท่านจานบิน + ผู้หมวดตั้งด่าน");
    expect(matchTitle(buildMatch(setupFor({ mode: "royale" })))).toBe("ตะลุมบอน 8 ตัว");
  });

  it("explains every reason an export can fail for in Thai, each in its own words", () => {
    const said = [...(["unsupported", "hidden", "audio_blocked"] as const).map((reason) => new ExportError(reason)), new Error("EncodingError")].map(exportMessage);
    for (const message of said) expect(message).toMatch(THAI);
    expect(new Set(said).size).toBe(4);
  });
});
