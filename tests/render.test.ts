import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Texture } from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import type { MatchConfig } from "../src/core/schema/match";
import { createMatch, runMatch, stepMatch, type MatchContent } from "../src/core/sim/match";
import { ENGINE_VERSION, TICKS_PER_SECOND } from "../src/core/sim/constants";
import type { SimulationEvent } from "../src/core/sim/types";
import { loadGameContent } from "../src/data/index";
import { ArenaScene } from "../src/render/arena-scene";
import { Callouts } from "../src/render/callouts";
import { hazardPhase } from "../src/render/hazard-view";
import { keepSafe, SAFE, STAGE, toStage, worldView } from "../src/render/layout";
import { lineupOf } from "../src/render/lineup";
import { mountPixi, type PixiApp } from "../src/render/pixi-app";
import { hitstop, Playback } from "../src/render/playback";
import { Shake } from "../src/render/shake";
import { nextMoment, STICKER_STATES, stickerState } from "../src/render/sticker-pose";
import type { StickerSet } from "../src/render/stickers";

const game = loadGameContent();

function launch(mapId: string, rulesetId: string, size: number, seed: string, royale = false): { config: MatchConfig; content: MatchContent } {
  const fighters = Array.from({ length: size }, (_, slot) => ({
    fighterId: game.roster[slot]!.id,
    teamId: royale ? slot : slot % 2,
    spawnSlot: slot,
  }));
  const ruleset = game.rulesets.find(({ id }) => id === rulesetId)!;
  const map = game.maps.find(({ id }) => id === mapId)!;
  return { config: { seed, rulesetId, mapId, fighters }, content: { ...game, ruleset, map } };
}

function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

const white: Texture = Texture.WHITE;
const blank = Object.fromEntries(STICKER_STATES.map((state) => [state, { art: white, rim: white }])) as StickerSet;
const stickers = new Map(game.roster.map(({ id }) => [id, blank]));

describe("the arena scene", () => {
  it.each([
    ["soi_and_mainroad_duel", "chaos_tiktok", 4, false],
    ["temple_fair_courtyard_duel", "chaos_tiktok", 4, false],
    ["zoo_lagoon_duel", "chaos_tiktok", 2, false],
    ["soi_and_mainroad_squad", "standard_balanced", 6, false],
    ["soi_and_mainroad_squad", "chaos_tiktok", 8, true],
  ] as const)("draws a whole match on %s (%s, %i fighters) without writing to it", (mapId, rulesetId, size, royale) => {
    const { config, content } = launch(mapId, rulesetId, size, "scene", royale);
    const state = createMatch(config, content);
    // Frozen copies, so that any write throws.
    const scene = new ArenaScene(freeze(structuredClone(state)), lineupOf(config, content.roster), stickers);
    const seen = new Set<SimulationEvent["type"]>();
    while (!state.result) {
      stepMatch(state);
      for (const { type } of state.events) seen.add(type);
      const copy = freeze(structuredClone(state));
      scene.observe(copy);
      scene.draw({ state: copy, alpha: 0.5, seconds: 1 / 60, calm: state.tick % 2 === 0 });
    }
    for (let i = 0; i < 200; i++) scene.draw({ state: freeze(structuredClone(state)), alpha: 1, seconds: 1 / 60, calm: false });
    scene.destroy();

    const headless = runMatch(config, content);
    expect(state.checksums).toEqual(headless.checksums);
    expect(state.engineVersion).toBe(ENGINE_VERSION);
    expect([...seen]).toEqual(expect.arrayContaining(["ABILITY_CAST", "DAMAGE", "MATCH_END"]));
  });

  it("refuses a fighter whose stickers are missing, and does not draw it as a ball", () => {
    const { config, content } = launch("zoo_lagoon_duel", "standard_balanced", 2, "missing");
    expect(() => new ArenaScene(createMatch(config, content), lineupOf(config, content.roster), new Map())).toThrow("No stickers");
  });

  it("never uses a Pixi text class, whose bitmap fonts break Thai", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name));
    const guilty = files.filter((name) => /\b(?:BitmapText|HTMLText|BitmapFont)\b|\bnew Text\(/.test(readFileSync(join("src", name), "utf8")));
    expect(guilty).toEqual([]);
  });
});

describe("a lineup", () => {
  it("matches the entity ids the kernel hands out", () => {
    const { config, content } = launch("soi_and_mainroad_squad", "standard_balanced", 8, "ids", true);
    const { bodies } = createMatch(config, content);
    const lineup = lineupOf(config, content.roster);
    expect(lineup.map(({ entityId, fighter, teamId }) => [entityId, teamId, fighter.stats])).toEqual(
      bodies.map(({ entityId, stats, teamId }) => [entityId, teamId, stats]),
    );
  });
});

describe("playback", () => {
  const ticksIn = (seconds: number, speed: number, frame: number, stop = 0) => {
    const playback = new Playback();
    playback.speed = speed;
    let ticks = 0;
    for (let t = 0; t < seconds - 1e-9; t += frame) {
      const alpha = playback.advance(frame, () => {
        ticks++;
        return stop;
      });
      expect(alpha).toBeGreaterThanOrEqual(0);
      expect(alpha).toBeLessThan(1);
    }
    return ticks;
  };

  it("runs 60 ticks a second at any refresh rate, and scales with the speed", () => {
    for (const frame of [1 / 144, 1 / 120, 1 / 60, 1 / 30]) {
      expect(Math.abs(ticksIn(10, 1, frame) - 600)).toBeLessThanOrEqual(1);
      expect(Math.abs(ticksIn(10, 0.5, frame) - 300)).toBeLessThanOrEqual(1);
      expect(Math.abs(ticksIn(10, 2, frame) - 1200)).toBeLessThanOrEqual(1);
    }
  });

  it("only delays the next tick for a hitstop", () => {
    const stop = 0.05;
    expect(Math.abs(ticksIn(10, 1, 1 / 60, stop) - 10 / (1 / TICKS_PER_SECOND + stop))).toBeLessThanOrEqual(1);
  });

  it("does not catch up on the time a tab spent in the background", () => {
    const step = vi.fn(() => 0);
    new Playback().advance(60, step);
    expect(step.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it("stops for 40 to 70 ms on a slam, a knockout and a cinematic telegraph, and for nothing else", () => {
    const at = { x: 0, y: 0 };
    const telegraph = { tick: 1, type: "ABILITY_TELEGRAPH", entityId: 1, abilityId: "any", castId: 1, ticks: 30 } as const;
    const slam = { tick: 1, type: "WALL_SLAM", entityId: 1, sourceId: 2, at, normal: at, speed: 9, damage: 5 } as const;
    const stops = [[slam], [{ ...slam, damage: 500 }], [{ tick: 1, type: "KO", entityId: 1, at }], [{ ...telegraph, cinematic: true }]] as const;
    for (const events of stops) {
      expect(hitstop(events)).toBeGreaterThanOrEqual(0.04);
      expect(hitstop(events)).toBeLessThanOrEqual(0.07);
    }
    expect(hitstop([{ ...telegraph, cinematic: false }, { tick: 1, type: "HEAL", entityId: 1, amount: 5 }])).toBe(0);
  });
});

describe("mounting PixiJS from a React effect", () => {
  function fake() {
    let finish!: () => void;
    let fail!: (error: Error) => void;
    const log: string[] = [];
    const app: PixiApp = {
      init: () =>
        new Promise<void>((resolve, reject) => {
          finish = () => {
            log.push("init");
            resolve();
          };
          fail = reject;
        }),
      destroy: () => {
        // What the real one does: there is nothing to destroy before init() is done.
        if (!log.includes("init")) throw new TypeError("Cannot read properties of undefined");
        log.push("destroy");
      },
    };
    return { app, log, finish: () => finish(), fail: (error: Error) => fail(error) };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("destroys an application that became ready after its unmount, and never hands it over", async () => {
    const { app, finish, log } = fake();
    const onReady = vi.fn();
    const unmount = mountPixi(app, {}, onReady, vi.fn());
    expect(unmount).not.toThrow();
    finish();
    await settle();
    expect(log).toEqual(["init", "destroy"]);
    expect(onReady).not.toHaveBeenCalled();
  });

  it("survives the double mount of StrictMode with one live application", async () => {
    const [first, second] = [fake(), fake()];
    const onReady = vi.fn();
    mountPixi(first.app, {}, onReady, vi.fn())();
    const unmount = mountPixi(second.app, {}, onReady, vi.fn());
    // The second one may well be ready first.
    second.finish();
    first.finish();
    await settle();
    expect(onReady.mock.calls).toEqual([[second.app]]);
    expect(first.log).toEqual(["init", "destroy"]);
    unmount();
    unmount();
    expect(second.log).toEqual(["init", "destroy"]);
  });

  it("reports a failed start while mounted, and keeps quiet after the unmount", async () => {
    const [mounted, gone] = [fake(), fake()];
    const onError = vi.fn();
    mountPixi(mounted.app, {}, vi.fn(), onError);
    mountPixi(gone.app, {}, vi.fn(), onError)();
    const error = new Error("no WebGL");
    mounted.fail(error);
    gone.fail(new Error("too late"));
    await settle();
    expect(onError.mock.calls).toEqual([[error]]);
  });
});

describe("the stage", () => {
  it("fits every launch arena between the fighter cards and the caption area", () => {
    for (const { arena } of game.maps) {
      const half = { halfW: arena.width / 2, halfH: arena.height / 2 };
      const view = worldView(half);
      const [topLeft, bottomRight] = [toStage(view, { x: -half.halfW, y: -half.halfH }), toStage(view, { x: half.halfW, y: half.halfH })];
      expect(topLeft.x).toBeGreaterThanOrEqual(0);
      expect(topLeft.y).toBeGreaterThanOrEqual(400);
      expect(bottomRight.x).toBeLessThanOrEqual(STAGE.width);
      expect(bottomRight.y).toBeLessThanOrEqual(SAFE.bottom);
    }
  });

  it("keeps every box of text out of what TikTok covers", () => {
    for (let x = -200; x <= STAGE.width + 200; x += 40) {
      for (let y = -200; y <= STAGE.height + 200; y += 40) {
        const spot = keepSafe({ x, y }, 150, 60);
        expect(spot.y - 60).toBeGreaterThanOrEqual(130);
        expect(spot.y + 60).toBeLessThanOrEqual(1540);
        expect(spot.x - 150).toBeGreaterThanOrEqual(0);
        expect(spot.x + 150).toBeLessThanOrEqual(spot.y + 60 > 0.44 * 1920 ? 930 : 1080);
      }
    }
  });

  it("shakes within bounds and comes to rest", () => {
    const shake = new Shake();
    for (let i = 0; i < 10; i++) shake.add(0.5);
    const path = Array.from({ length: 60 }, () => shake.advance(1 / 60));
    expect(Math.max(...path.map(({ x, y }) => Math.hypot(x, y)))).toBeGreaterThan(5);
    expect(Math.max(...path.map(({ x, y }) => Math.hypot(x, y)))).toBeLessThan(40);
    for (const { turn, x, y } of [path.at(-1)!]) for (const value of [turn, x, y]) expect(Math.abs(value)).toBe(0);
  });
});

describe("sticker states", () => {
  const damage = (tick: number): SimulationEvent => ({ type: "DAMAGE", tick, entityId: 1, sourceId: 2, cause: "contact", amount: 5 });
  const cast = (tick: number, abilityId: string): SimulationEvent => ({ type: "ABILITY_CAST", tick, entityId: 1, abilityId, castId: 1, at: { x: 0, y: 0 }, aim: { x: 1, y: 0 } });
  const still = { moment: null, tick: 100, stunned: false, charging: false, won: false, fallen: false };

  it("rank a knockout over a win, over the last hit or move, over a telegraph", () => {
    expect(stickerState(still)).toBe("idle");
    expect(stickerState({ ...still, charging: true })).toBe("charge");
    expect(stickerState({ ...still, stunned: true, charging: true })).toBe("hit");
    expect(stickerState({ ...still, charging: true, moment: { state: "hit", tick: 95 } })).toBe("hit");
    expect(stickerState({ ...still, charging: true, moment: { state: "hit", tick: 60 } })).toBe("charge");
    expect(stickerState({ ...still, won: true, moment: { state: "hit", tick: 100 } })).toBe("win");
    expect(stickerState({ ...still, won: true, fallen: true })).toBe("ko");
  });

  it("give a move its time on screen, and pose for no reaction", () => {
    const { abilities } = game;
    const move = nextMoment(null, cast(10, "short_shotgun"), abilities);
    expect(move).toEqual({ state: "skill", tick: 10 });
    expect(nextMoment(move, damage(15), abilities)).toBe(move);
    expect(nextMoment(move, damage(40), abilities)).toEqual({ state: "hit", tick: 40 });
    expect(nextMoment(null, cast(10, "hippo_tantrum"), abilities)).toBeNull();
  });
});

describe("hazards", () => {
  it("are drawn where the kernel strikes", () => {
    const { config, content } = launch("soi_and_mainroad_duel", "chaos_tiktok", 2, "bus");
    const state = createMatch(config, content);
    const [hazard] = state.hazards;
    const { activeTicks, travel, warningTicks } = hazard!.def;
    const at = (since: number, stage: "warning" | "active") => hazardPhase({ ...hazard!, stage }, hazard!.startTick + since, 0);
    expect(at(0, "warning")).toMatchObject({ progress: 0, x: 0, y: -7.3 });
    expect(at(warningTicks, "active")).toMatchObject({ progress: 0, y: -7.3 });
    expect(at(warningTicks + activeTicks / 2, "active").y).toBeCloseTo(-7.3 + travel.y / 2, 9);
  });
});

describe("callouts", () => {
  const anchorOf = () => ({ at: { x: 0, y: 0 }, height: 1, isFighter: true });
  const { config, content } = launch("zoo_lagoon_duel", "standard_balanced", 2, "callouts");
  const state = createMatch(config, content);
  const say = (...events: SimulationEvent[]) => {
    const callouts = new Callouts();
    for (const event of events) callouts.react(event, state, anchorOf);
    return callouts.live.map(({ text }) => text);
  };
  const hit = { type: "DAMAGE", tick: 1, entityId: 1, sourceId: 2, cause: "projectile", amount: 4 } as const;
  const at = { x: 0, y: 0 };

  it("add up the pellets of one burst and leave out poison", () => {
    expect(say(hit, hit, hit)).toEqual(["12"]);
    expect(say(hit, { ...hit, entityId: 2 })).toEqual(["4", "4"]);
    expect(say({ ...hit, cause: "status" })).toEqual([]);
  });

  it("shout on a slam and count a chain from its second link", () => {
    expect(say({ type: "WALL_SLAM", tick: 1, entityId: 1, sourceId: 2, at, normal: at, speed: 9, damage: 12 })).toEqual(["โป้ง!"]);
    const chain = (links: number) => ({ type: "PINBALL_BOUNCE", tick: 1, entityId: 1, carrierId: 2, sourceId: 2, at, chain: links, damage: 4 }) as const;
    expect(say(chain(1), chain(2), chain(3))).toEqual(["x2", "x3"]);
  });

  it("name a move once: not its trail, nor an ultimate that was announced while it wound up", () => {
    const cast = (abilityId: string) => ({ type: "ABILITY_CAST", tick: 1, entityId: 1, abilityId, castId: 1, at, aim: at }) as const;
    const telegraph = (abilityId: string, cinematic: boolean) => ({ type: "ABILITY_TELEGRAPH", tick: 1, entityId: 1, abilityId, castId: 1, ticks: 60, cinematic }) as const;
    expect(say(cast("cut_in_dash"), cast("slipstream_trail"))).toEqual(["ซอกแซกปาดหน้า"]);
    expect(say(telegraph("ufo_beam_barrage", true), cast("ufo_beam_barrage"))).toEqual(["จานบินโดมทองยิงลำแสง"]);
    expect(say(telegraph("short_shotgun", false), cast("short_shotgun"))).toEqual(["ลูกซองสั้นสั่งสอน"]);
    expect(say(cast("hippo_tantrum"))).toEqual([]);
  });
});
