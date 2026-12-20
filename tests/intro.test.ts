import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { introCues } from "../src/audio/score";
import { buildMatch, changeSetup, DEFAULT_SETUP, game, MODES, type ArenaMatch } from "../src/components/arena/match-setup";
import type { SimulationEvent } from "../src/core/sim/types";
import { createMatch, stepMatch } from "../src/core/sim/match";
import { SAFE, STAGE } from "../src/render/layout";
import type { Pictures } from "../src/render/sticker-pose";
import { badgesOf } from "../src/studio/badges";
import { CutIns, paintCutIn, type CutIn } from "../src/studio/cut-ins";
import { INTRO, introPictures, introTimeline, RING_CELLS, rouletteAt, type IntroTimeline } from "../src/studio/intro";
import { paintIntro } from "../src/studio/intro-painter";
import { inSafeArea, RecordingContext, type Mark } from "./fixtures/canvas";

const FRAME = 1 / 60;
const pictures: Pictures = () => ({ art: {} as CanvasImageSource, rim: {} as CanvasImageSource });
const timelineOf = ({ config, lineup }: ArenaMatch, calm = false) =>
  introTimeline({ seed: config.seed, lineup, roster: game.roster, registry: game }, calm);
const matchOf = (mode: (typeof MODES)[number]["id"], seed = "intro") => buildMatch(changeSetup(DEFAULT_SETUP, { mode, seed }));

function paint(timeline: IntroTimeline, t: number): Mark[] {
  const context = new RecordingContext();
  paintIntro(context.asContext, timeline, t, pictures);
  expect(context.depth, "save and restore pair up").toBe(0);
  return context.marks;
}

const where = ({ bottom, kind, left, right, text, top }: Mark) => JSON.stringify({ kind, text, left, top, right, bottom });

/** Everything but the backdrop, which fills the whole stage behind the intro. */
const content = (marks: Mark[]) => marks.filter(({ bottom, kind, left, right, top }) => !(kind === "rect" && left <= 0 && top <= 0 && right >= STAGE.width && bottom >= STAGE.height));

describe("the intro timeline", () => {
  it("plays the same for the same seed, and differently for others", () => {
    const match = matchOf("2v2", "same");
    expect(timelineOf(match)).toEqual(timelineOf(matchOf("2v2", "same")));
    const runs = new Set(Array.from({ length: 24 }, (_, i) => JSON.stringify(timelineOf(matchOf("2v2", `seed-${i}`)).hops)));
    expect(runs.size).toBeGreaterThan(8);
  });

  it.each(MODES.map(({ id }) => id))("runs the light round the ring and locks every pick in %s", (mode) => {
    const match = matchOf(mode);
    const { cells, hops, locks, sides } = timelineOf(match);
    expect(cells.map(({ fighterId }) => fighterId)).toEqual(game.roster.map(({ id }) => id));

    // The first lap shows the whole roster before anything locks.
    expect(hops[0]!.at).toBe(0);
    expect(new Set(hops.slice(0, RING_CELLS).map(({ cell }) => cell)).size).toBe(RING_CELLS);
    // On whole frames, never faster than one cell every two, and only ever slowing down.
    const frames = hops.map(({ at }) => Math.round(at / FRAME));
    for (const [i, { at }] of hops.entries()) expect(at).toBe(frames[i]! / 60);
    const gaps = frames.slice(1).map((frame, i) => frame - frames[i]!);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThanOrEqual(gaps[i - 1]!);

    const picked = new Set(match.lineup.map(({ fighter }) => game.roster.findIndex(({ id }) => id === fighter.id)));
    expect(new Set(locks.map(({ cell }) => cell))).toEqual(picked);
    expect(locks.at(-1)!.at).toBe(hops.at(-1)!.at);
    expect(hops.at(-1)!.at).toBeLessThan(INTRO.slam);

    expect(sides.flat().map(({ entityId }) => entityId).sort((a, b) => a - b)).toEqual(match.lineup.map(({ entityId }) => entityId));
    const half = match.lineup.length / 2;
    expect(sides.map((side) => side.length)).toEqual([half, half]);
    if (mode !== "royale") for (const side of sides) expect(new Set(side.map(({ teamId }) => teamId)).size).toBe(1);
  });

  it("locks a fighter picked twice once, in both team colors", () => {
    const match = buildMatch(changeSetup(DEFAULT_SETUP, { mode: "1v1", picks: ["bandit_cat", "bandit_cat", ...DEFAULT_SETUP.picks.slice(2)] }));
    const { cells, locks } = timelineOf(match);
    expect(locks).toHaveLength(1);
    expect(cells[locks[0]!.cell]!.teams).toEqual([0, 1]);
  });

  it("lights every pick at once, with no running light, for reduced motion", () => {
    const timeline = timelineOf(matchOf("3v3"), true);
    expect(timeline.hops).toEqual([]);
    expect(new Set(timeline.locks.map(({ at }) => at)).size).toBe(1);
    expect(introCues(timeline).map(({ sound }) => sound)).toEqual(["lock", "versus"]);
    expect(rouletteAt(timeline, 0).cursor).toBeNull();
  });

  it("sounds a tick on every move of the light, a coin on every lock, and the slam at 1.2 s", () => {
    const timeline = timelineOf(matchOf("royale"));
    const cues = introCues(timeline);
    expect(cues.filter(({ sound }) => sound === "hop").map(({ at }) => at)).toEqual(timeline.hops.map(({ at }) => at));
    expect(cues.filter(({ sound }) => sound === "lock").map(({ at }) => at)).toEqual(timeline.locks.map(({ at }) => at));
    expect(cues.filter(({ sound }) => sound === "versus")).toEqual([{ at: INTRO.slam, sound: "versus", amount: 1 }]);
    const hops = cues.filter(({ sound }) => sound === "hop").map(({ amount }) => amount);
    expect(hops).toEqual([...hops].sort((a, b) => a - b));
  });

  it("hands over to the match on frame 108, after the roulette until 1.2 s and the VS card until 1.8 s", () => {
    expect(INTRO.end * 60).toBe(108);
    const timeline = timelineOf(matchOf("1v1"));
    const texts = (t: number) => paint(timeline, t).flatMap(({ text }) => (text ? [text] : []));
    expect(texts(0)).toContain("ใครเจอใคร");
    expect(texts(71 / 60)).not.toContain("VS");
    expect(texts(72 / 60)).toContain("VS");
    expect(texts(107 / 60)).toContain("VS");
    expect(texts(107 / 60)).not.toContain("ใครเจอใคร");
  });

  it("shows the whole roster in its very first frame", () => {
    const marks = paint(timelineOf(matchOf("royale")), 0);
    // Each sticker is its rim and its art.
    expect(marks.filter(({ kind }) => kind === "image")).toHaveLength(2 * RING_CELLS);
    for (const { nameTh } of game.roster) expect(marks.some(({ text }) => text && nameTh.startsWith(text))).toBe(true);
  });

  it("asks for every picture it paints, so that an exporter can load them first", () => {
    const timeline = timelineOf(matchOf("2v2"));
    const wanted = new Set(introPictures(timeline).map(([id, state]) => `${id}/${state}`));
    const asked = new Set<string>();
    for (let frame = 0; frame < 108; frame++) {
      paintIntro(new RecordingContext().asContext, timeline, frame / 60, (id, state) => {
        asked.add(`${id}/${state}`);
        return pictures(id, state);
      });
    }
    expect(asked).toEqual(wanted);
  });

  it.each([false, true])("stays inside the safe area on every frame in every mode (reduced motion: %s)", (calm) => {
    for (const { id } of MODES) {
      for (const seed of ["a", "b"]) {
        const timeline = timelineOf(matchOf(id, seed), calm);
        for (let frame = 0; frame < 108; frame++) {
          for (const mark of content(paint(timeline, frame / 60))) {
            expect(inSafeArea(mark, SAFE), `${id} frame ${frame}: ${where(mark)}`).toBe(true);
          }
        }
      }
    }
  });

  it("refuses a roster that does not fill the ring", () => {
    const match = matchOf("1v1");
    expect(() => introTimeline({ seed: "x", lineup: match.lineup, roster: game.roster.slice(0, 7), registry: game }, false)).toThrow("8 cells");
  });
});

describe("VS badges", () => {
  it("name the species, home turf and counter of every fighter from its data", () => {
    const badges = game.roster.map((fighter) => badgesOf(fighter, game));
    for (const { counter, home, species } of badges) {
      expect(["สัตว์", "คน"]).toContain(species.label);
      expect(home).toBeTruthy();
      expect(counter).toBeTruthy();
    }
    // Eight fighters, eight different answers to "what does it do to you".
    expect(new Set(badges.map(({ counter }) => counter)).size).toBe(game.roster.length);
  });
});

describe("meme cut-ins", () => {
  const at = { x: 0, y: 0 };
  const telegraph = (cinematic: boolean, entityId = 2): SimulationEvent => ({ type: "ABILITY_TELEGRAPH", tick: 1, entityId, abilityId: "ufo_beam_barrage", castId: 1, ticks: 60, cinematic });
  const purge = (count: number, entityId = 1): SimulationEvent => ({ type: "PURGE", tick: 1, entityId, sourceId: 2, count });
  const watch = (...ticks: SimulationEvent[][]) => {
    const match = matchOf("1v1");
    const state = createMatch(match.config, match.content);
    const cutIns = new CutIns();
    for (const events of ticks) {
      cutIns.observe({ ...state, events }, match.lineup);
      cutIns.advance(FRAME);
    }
    return cutIns;
  };

  it("cut in for a cinematic telegraph with the move's Thai name, and for nothing that is not cinematic", () => {
    expect(watch([telegraph(false)]).live).toBeNull();
    const { live } = watch([telegraph(true)]);
    const ability = game.abilities.find(({ id }) => id === "ufo_beam_barrage")!;
    expect(live).toMatchObject({ kind: "move", title: ability.nameTh, fighterId: "ufo_master", teamId: 1, left: false });
  });

  it("cut in for a purge that stripped anything, add up a sweep, and never interrupt a big move", () => {
    expect(watch([purge(0)]).live).toBeNull();
    expect(watch([purge(1), purge(2)]).live).toMatchObject({ kind: "purge", title: "ล้างบัฟ!", count: 3 });
    expect(watch([telegraph(true)], [purge(2)]).live?.kind).toBe("move");
  });

  it("fade the other arena text out while they show, and leave on their own", () => {
    const cutIns = watch([telegraph(true)]);
    for (let i = 0; i < 10; i++) cutIns.advance(FRAME);
    expect(cutIns.focus).toBe(1);
    for (let i = 0; i < 120; i++) cutIns.advance(FRAME);
    expect([cutIns.live, cutIns.focus]).toEqual([null, 0]);
  });

  it("go off in real matches, and are read from data alone", () => {
    const seen = new Set<string>();
    for (const [mode, picks, seed] of [
      ["1v1", ["temple_dog", "ufo_master"], "cut-0"],
      ["2v2", ["checkpoint_cop", "bandit_cat", "canal_monitor", "alley_rider"], "cut-0"],
    ] as const) {
      const match = buildMatch(changeSetup(DEFAULT_SETUP, { mode, seed, picks: [...picks, ...DEFAULT_SETUP.picks.slice(picks.length)] }));
      const state = createMatch(match.config, match.content);
      const cutIns = new CutIns();
      while (!state.result) {
        stepMatch(state);
        cutIns.observe(state, match.lineup);
        if (cutIns.live) seen.add(cutIns.live.kind);
        cutIns.advance(FRAME);
      }
    }
    expect(seen).toEqual(new Set(["move", "purge"]));
  });

  it("stay inside the safe area, open, held and closing, in both slots and from both sides", () => {
    const base: CutIn = { kind: "move", fighterId: "ufo_master", teamId: 1, name: "ท่านจานบิน", title: "จานบินโดมทองยิงลำแสง", count: 0, upper: true, left: true, age: 0, life: 1 };
    const cases = (["move", "purge"] as const).flatMap((kind) =>
      [true, false].flatMap((upper) => [true, false].flatMap((left) => [false, true].map((calm) => ({ kind, upper, left, calm })))),
    );
    const expectInside = (cutIn: CutIn, calm: boolean) => {
      const context = new RecordingContext();
      paintCutIn(context.asContext, cutIn, pictures, calm);
      expect(context.depth).toBe(0);
      const { age, kind, left, upper } = cutIn;
      for (const mark of context.marks) expect(inSafeArea(mark, SAFE), `${kind} ${upper} ${left} ${age}: ${where(mark)}`).toBe(true);
      // Under the fighter cards, which end at 406.
      for (const { top } of context.marks) expect(top).toBeGreaterThanOrEqual(406);
    };
    for (const { kind, upper, left, calm } of cases) {
      const count = kind === "purge" ? 3 : 0;
      const title = kind === "purge" ? "ล้างบัฟ!" : base.title;
      for (let age = 0; age < 1; age += 0.02) expectInside({ ...base, kind, upper, left, age, count, title }, calm);
    }
  });
});

it("never branches on the id of shipped content in the sound, render, studio, worker or studio UI code", () => {
  const ids = [game.abilities, game.maps, game.roster, game.rulesets, game.statuses, game.synergies, game.zoneEffects].flatMap((entries) => entries.map(({ id }) => id));
  const pattern = new RegExp(`["'\`](${ids.join("|")})["'\`]`);
  const guilty = ["src/audio", "src/render", "src/studio", "src/workers", "src/components/studio"].flatMap((folder) =>
    readdirSync(folder, { recursive: true, encoding: "utf8" })
      .filter((name) => /\.tsx?$/.test(name))
      .filter((name) => pattern.test(readFileSync(join(folder, name), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")))
      .map((name) => `${folder}/${name}`),
  );
  expect(guilty).toEqual([]);
});
