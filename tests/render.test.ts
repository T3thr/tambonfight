import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Assets, Container, Texture } from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import type { MatchConfig } from "../src/core/schema/match";
import { createMatch, runMatch, stepMatch, type MatchContent } from "../src/core/sim/match";
import { ENGINE_VERSION, TICKS_PER_SECOND } from "../src/core/sim/constants";
import type { SimulationEvent } from "../src/core/sim/types";
import { loadGameContent } from "../src/data/index";
import { puppetOf, RIG_BEHAVIORS, type RigBehavior } from "../src/data/puppets/index";
import { ArenaScene } from "../src/render/arena-scene";
import { Callouts } from "../src/render/callouts";
import { hazardPhase } from "../src/render/hazard-view";
import { keepSafe, SAFE, STAGE, toStage, worldView } from "../src/render/layout";
import { lineupOf } from "../src/render/lineup";
import { mountPixi, type PixiApp } from "../src/render/pixi-app";
import { hitstop, Playback } from "../src/render/playback";
import { Shake } from "../src/render/shake";
import type { Pose } from "../src/render/fighter-view";
import { placeJoints, puppetPose } from "../src/render/puppet-pose";
import { PuppetView } from "../src/render/puppet-view";
import { loadPuppet } from "../src/render/puppets";
import { nextMoment, rigBehavior, STICKER_STATES, stickerState } from "../src/render/sticker-pose";
import { StickerRig } from "../src/render/sticker-rig";
import type { StickerSet } from "../src/render/stickers";
import { blankPuppet } from "./fixtures/puppet";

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
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  Object.values(value).forEach(freeze);
  return value;
}

const white: Texture = Texture.WHITE;
const blank = Object.fromEntries(STICKER_STATES.map((state) => [state, { art: white, rim: white }])) as Omit<StickerSet, "puppet">;
const stickers = new Map(game.roster.map(({ id }) => [id, { ...blank, puppet: blankPuppet(id) } as StickerSet]));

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

describe("a paper puppet", () => {
  const rigged = game.roster.filter(({ id }) => puppetOf(id));
  const [{ id: riggedId }] = rigged as [(typeof rigged)[number]];
  const rig = puppetOf(riggedId)!;
  const paint = { edge: "#E03A32", tint: "#FFFFFF", opacity: 1, edgeOpacity: 1 };
  const pose = (behavior: RigBehavior, more: Partial<Pose> = {}): Pose => ({ state: "idle", behavior, stride: 0, time: 0, seconds: 1 / 60, calm: false, ...more });
  /** Where every sprite of the view is. */
  const layout = (view: PuppetView) => {
    const spots: number[][] = [];
    const walk = (container: Container) => {
      if (container.children.length === 0) spots.push([container.x, container.y, container.rotation]);
      container.children.forEach(walk);
    };
    walk(view.view);
    return spots;
  };

  it("does what the sticker state says, and otherwise turns, walks or stands", () => {
    const gait = { tick: 100, turnedAt: null, walking: false };
    for (const state of STICKER_STATES) {
      expect(rigBehavior(state, { ...gait, turnedAt: 99, walking: true })).toBe(state === "idle" ? "turn" : state);
    }
    expect(rigBehavior("idle", gait)).toBe("idle");
    expect(rigBehavior("idle", { ...gait, walking: true })).toBe("walk");
    expect(rigBehavior("idle", { ...gait, turnedAt: 91, walking: true })).toBe("turn");
    expect(rigBehavior("idle", { ...gait, turnedAt: 90, walking: true })).toBe("walk");
  });

  it("takes the same pose for the same arguments, a different one for every behavior, and swings less when calm", () => {
    const clocks = { stride: 3.3, time: 7.1 };
    const poses = RIG_BEHAVIORS.map((behavior) => JSON.stringify(puppetPose(rig, behavior, clocks, false)));
    expect(poses).toEqual(RIG_BEHAVIORS.map((behavior) => JSON.stringify(puppetPose(rig, behavior, clocks, false))));
    expect(new Set(poses).size).toBe(RIG_BEHAVIORS.length);
    const reach = (calm: boolean) => {
      const turns = Array.from({ length: 40 }, (_, i) => puppetPose(rig, "walk", { stride: i / 40, time: 0 }, calm).map(({ turn }) => turn));
      return rig.joints.map((_, joint) => Math.max(...turns.map((row) => row[joint]!)) - Math.min(...turns.map((row) => row[joint]!)));
    };
    const [full, calm] = [reach(false), reach(true)];
    for (const [i, value] of full.entries()) expect(calm[i]).toBeCloseTo(value * 0.35, 9);
  });

  it("moves all four legs in its stride, and only with the stride", () => {
    const legs = rig.joints.flatMap(({ id }, i) => (id.startsWith("leg_") ? [i] : []));
    expect(legs).toHaveLength(4);
    const at = (stride: number, time: number) => legs.map((i) => puppetPose(rig, "walk", { stride, time }, false)[i]!.turn);
    expect(at(0.4, 1)).toEqual(at(0.4, 9));
    for (const [i, turn] of at(0, 0).entries()) expect(Math.abs(turn - at(0.5, 0)[i]!)).toBeGreaterThan(20);
  });

  it("rests with every joint where the rig puts it, and carries children along with a turned parent", () => {
    const still = rig.joints.map(() => ({ turn: 0, x: 0, y: 0 }));
    const placed = placeJoints(rig, still);
    for (const { at, id } of rig.joints) expect(placed.get(id)).toEqual({ x: at[0], y: at[1], rotation: 0 });
    // A quarter turn clockwise of the root takes what is on its right to below it.
    const turned = placeJoints(rig, still.map((joint, i) => (i === 0 ? { ...joint, turn: 90 } : joint)));
    const [root] = rig.joints;
    for (const { at, id } of rig.joints) {
      expect(turned.get(id)!.x).toBeCloseTo(root!.at[0] - (at[1] - root!.at[1]), 9);
      expect(turned.get(id)!.y).toBeCloseTo(root!.at[1] + (at[0] - root!.at[0]), 9);
      expect(turned.get(id)!.rotation).toBeCloseTo(Math.PI / 2, 9);
    }
  });

  it("glides from one behavior into the next and ends up exactly in its pose", () => {
    for (const behavior of RIG_BEHAVIORS) {
      const view = new PuppetView(blankPuppet(riggedId)!, 200, paint);
      view.pose(pose("idle"));
      const before = layout(view);
      // No time has gone by yet, so nothing may have jumped.
      view.pose(pose(behavior, { seconds: 0 }));
      for (const [i, spot] of layout(view).entries()) for (const [k, value] of spot.entries()) expect(value).toBeCloseTo(before[i]![k]!, 9);
      for (let i = 0; i < 120; i++) view.pose(pose(behavior));
      const settled = layout(view);
      const other = new PuppetView(blankPuppet(riggedId)!, 200, paint);
      for (let i = 0; i < 400; i++) other.pose(pose(behavior));
      for (const [i, spot] of layout(other).entries()) for (const [k, value] of spot.entries()) expect(value).toBeCloseTo(settled[i]![k]!, 4);
      view.view.destroy({ children: true });
    }
  });

  it("flashes white over the art, pops its edge, and fades as one picture", () => {
    const view = new PuppetView(blankPuppet(riggedId)!, 200, paint);
    const [edges, contours, parts] = view.view.children[0]!.children as [Container, Container, Container];
    expect(edges.children).toHaveLength(contours.children.length);
    expect([edges.tint, contours.tint]).toEqual([0xe03a32, 0x141418]);
    view.flash(1);
    expect(edges.tint).toBe(0xffffff);
    expect(edges.scale.x).toBeCloseTo(1.09, 9);
    // Every part is followed by its own white shape.
    expect(parts.children.map(({ alpha }) => alpha)).toEqual(parts.children.map((_, i) => (i % 2 === 0 ? 1 : 0.9)));
    view.flash(0);
    expect(edges.tint).toBe(0xe03a32);
    expect(view.view.isCachedAsTexture).toBe(false);
    view.fade(0.5);
    expect([view.view.isCachedAsTexture, view.view.alpha]).toEqual([true, 0.5]);
  });

  it("turns for 10 ticks after a wall bounce or a change of side, but not in the middle of a move", () => {
    const { config, content } = launch("zoo_lagoon_duel", "standard_balanced", 2, "turn");
    const state = createMatch(config, content);
    const body = structuredClone(state.bodies[0]!);
    body.heading = { x: 1, y: 0 };
    body.velocity = { x: body.stats.cruiseSpeed, y: 0 };
    const seen = vi.spyOn(PuppetView.prototype, "pose");
    const watch = (events: (tick: number) => SimulationEvent[], headingAt: (tick: number) => number) => {
      const actor = new StickerRig(structuredClone(body), stickers.get(riggedId)!, "#E03A32", 80, null);
      seen.mockClear();
      for (let tick = 1; tick <= 60; tick++) {
        actor.observe({ ...body, heading: { x: headingAt(tick), y: 0 } }, tick);
        for (const event of events(tick)) actor.react(event, game.abilities);
        actor.draw({ state: { ...state, tick }, alpha: 1, seconds: 1 / 60, time: tick / 60, calm: false }, body);
      }
      return seen.mock.calls.map(([{ behavior }]) => behavior);
    };
    const at = { x: 0, y: 0 };
    const bounce = (tick: number): SimulationEvent => ({ type: "WALL_BOUNCE", tick, entityId: body.entityId, at, normal: at, speed: 4 });
    const turnedTicks = (behaviors: RigBehavior[]) => behaviors.flatMap((behavior, i) => (behavior === "turn" ? [i + 1] : []));
    const ten = [20, 21, 22, 23, 24, 25, 26, 27, 28, 29];
    try {
      expect(watch(() => [], () => 1)).toEqual(Array(60).fill("walk"));
      expect(turnedTicks(watch((tick) => (tick === 20 ? [bounce(tick)] : []), () => 1))).toEqual(ten);
      expect(turnedTicks(watch(() => [], (tick) => (tick < 20 ? 1 : -1)))).toEqual(ten);
      // Inside the dead zone it keeps facing the way it did.
      expect(turnedTicks(watch(() => [], (tick) => (tick < 20 ? 1 : -0.2)))).toEqual([]);
      const cast = (tick: number): SimulationEvent => ({ type: "ABILITY_CAST", tick, entityId: body.entityId, abilityId: "short_shotgun", castId: 1, at, aim: { x: 1, y: 0 } });
      const busy = watch((tick) => [...(tick === 15 ? [cast(tick)] : []), ...(tick === 20 ? [bounce(tick)] : [])], () => 1);
      expect(turnedTicks(busy)).toEqual([]);
      expect(busy.slice(14, 48)).toEqual(Array(34).fill("skill"));
    } finally {
      seen.mockRestore();
    }
  });

  it("shows all eight behaviors in real matches", () => {
    const seen = vi.spyOn(PuppetView.prototype, "pose");
    try {
      for (const [mapId, rulesetId, size] of [["soi_and_mainroad_duel", "chaos_tiktok", 4], ["zoo_lagoon_duel", "chaos_tiktok", 2], ["temple_fair_courtyard_duel", "standard_balanced", 4]] as const) {
        const { config, content } = launch(mapId, rulesetId, size, "eight");
        // A puppet's own fighter on every slot: it cannot help winning, and losing.
        const mirror = { ...config, fighters: config.fighters.map((fighter) => ({ ...fighter, fighterId: riggedId })) };
        const state = createMatch(mirror, content);
        const scene = new ArenaScene(state, lineupOf(mirror, content.roster), stickers);
        // As the arena does before the first tick, when nobody is moving yet.
        scene.draw({ state, alpha: 1, seconds: 0, calm: false });
        while (!state.result) {
          stepMatch(state);
          scene.observe(state);
          scene.draw({ state, alpha: 1, seconds: 1 / 60, calm: false });
        }
        for (let i = 0; i < 30; i++) scene.draw({ state, alpha: 1, seconds: 1 / 60, calm: false });
        scene.destroy();
      }
      const shown = new Set(seen.mock.calls.map(([{ behavior }]) => behavior));
      expect(shown).toEqual(new Set(RIG_BEHAVIORS));
    } finally {
      seen.mockRestore();
    }
  });

  it("asks the network for nothing when a fighter has no puppet", async () => {
    const load = vi.spyOn(Assets, "load");
    try {
      const plain = game.roster.filter(({ id }) => !puppetOf(id));
      expect(plain).toHaveLength(game.roster.length - rigged.length);
      for (const { id } of plain) expect(await loadPuppet(id)).toBeNull();
      expect(load).not.toHaveBeenCalled();
    } finally {
      load.mockRestore();
    }
  });

  it("reads no clock and no random numbers", () => {
    for (const file of ["fighter-view", "puppet-pose", "puppet-view", "puppets", "silhouette", "sticker-pose", "sticker-rig"]) {
      expect(readFileSync(`src/render/${file}.ts`, "utf8"), file).not.toMatch(/\bperformance\b|\bDate\b|Math\.random/);
    }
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
