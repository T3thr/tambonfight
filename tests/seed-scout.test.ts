import { afterEach, describe, expect, it, vi } from "vitest";
import { changeSetup, configOf, DEFAULT_SETUP, game, matchOf, type MatchSetup } from "../src/components/arena/match-setup";
import { createMatch, runMatch, stepMatch } from "../src/core/sim/match";
import { analyzeMatch, candidateSeed, scoutSeeds, type HighlightFlag, type ScoutProgress, type ScoutRequest } from "../src/studio/seed-scout";
import { runScout } from "../src/studio/seed-scout-client";

const configFor = (change: Partial<MatchSetup> = {}) => configOf(changeSetup(DEFAULT_SETUP, change));
const analyze = (config: ReturnType<typeof configFor>) => analyzeMatch(config, matchOf(config).content);
const request = (change: Partial<ScoutRequest> = {}): ScoutRequest => ({ config: configFor(), count: 12, top: 3, filters: [], ...change });
const FLAGS: HighlightFlag[] = ["hasCinematicUlt", "hasBuffPurge", "hasWallSlamKo", "hasCloseComeback", "isIdealLength"];

describe("the match analyzer", () => {
  it("says the same about a match every time, and agrees with the kernel on how it ended", () => {
    for (const mode of ["1v1", "2v2", "3v3", "royale"] as const) {
      const config = configFor({ mode, seed: "analyze" });
      const { result } = runMatch(config, matchOf(config).content);
      const analysis = analyze(config);
      expect(analyze(config)).toEqual(analysis);
      expect(analysis.winnerTeamId).toBe(result.winnerTeamId);
      expect(analysis.durationSeconds).toBe(result.endTick / 60);
      expect(analysis.closeness).toBeGreaterThanOrEqual(0);
      expect(analysis.closeness).toBeLessThanOrEqual(1);
      expect(analysis.highlightScore).toBeGreaterThan(0);
      expect(analysis.highlightScore).toBeLessThanOrEqual(100);
    }
  });

  it("raises each flag for what really happened, on and off, in launch matches", () => {
    const seen = new Map<HighlightFlag, Set<boolean>>(FLAGS.map((flag) => [flag, new Set()]));
    const picks = ["checkpoint_cop", "ufo_master", ...DEFAULT_SETUP.picks.slice(2)];
    const duel = (i: number): Partial<MatchSetup> => ({ picks, seed: `flags-${i}` });
    const royale = (i: number): Partial<MatchSetup> => ({ mode: "royale", seed: `flags-${i}` });
    // The first three show every flag both on and off. The rest only play if a change of balance moves that.
    const setups = [duel(10), royale(13), royale(6), ...Array.from({ length: 20 }, (_, i) => [royale(i), duel(i)]).flat()];
    for (const setup of setups) {
      const config = configFor(setup);
      const analysis = analyze(config);
      // The same facts, read off the plain event log and the hit points after every tick.
      const state = createMatch(config, matchOf(config).content);
      const events = [];
      const winnerShares: number[] = [];
      const rivalShares: number[] = [];
      const share = (teamId: number) => {
        const ids = config.fighters.flatMap((pick, i) => (pick.teamId === teamId ? [i + 1] : []));
        const hp = state.bodies.filter(({ entityId }) => ids.includes(entityId)).reduce((sum, body) => sum + body.hp, 0);
        return hp / state.teams.find((team) => team.teamId === teamId)!.maxHp;
      };
      while (!state.result) {
        stepMatch(state);
        events.push(...state.events);
        winnerShares.push(analysis.winnerTeamId === null ? 0 : share(analysis.winnerTeamId));
        rivalShares.push(Math.max(...state.teams.filter(({ teamId }) => teamId !== analysis.winnerTeamId).map(({ teamId }) => share(teamId))));
      }
      const slammed = new Set(events.flatMap((event) => (event.type === "WALL_SLAM" ? [`${event.tick}:${event.entityId}`] : [])));
      const trailed = winnerShares.some((won, i) => rivalShares[i]! - won >= 0.25);
      const barely = winnerShares.some((won) => won > 0 && won <= 0.15);
      const seconds = state.result.endTick / 60;
      expect(analysis, `${config.fighters.length} fighters, ${config.seed}`).toMatchObject({
        hasCinematicUlt: events.some((event) => event.type === "ABILITY_TELEGRAPH" && event.cinematic),
        hasBuffPurge: events.some((event) => event.type === "PURGE" && event.count >= 1),
        hasWallSlamKo: events.some((event) => event.type === "KO" && event.entityId <= config.fighters.length && slammed.has(`${event.tick}:${event.entityId}`)),
        hasCloseComeback: analysis.winnerTeamId !== null && (trailed || barely),
        isIdealLength: seconds >= 18 && seconds <= 42,
      });
      expect(analysis.comeback).toBe(analysis.hasCloseComeback);
      for (const flag of FLAGS) seen.get(flag)!.add(analysis[flag]);
      if ([...seen.values()].every((values) => values.size === 2)) break;
    }
    for (const [flag, values] of seen) expect(values, flag).toEqual(new Set([true, false]));
  });
});

describe("the scout", () => {
  it("tries the same seeds in the same order for everyone, and never makes one that is too long", () => {
    expect([0, 1].map((i) => candidateSeed("pak-soi", i))).toEqual(["pak-soi-1", "pak-soi-2"]);
    expect(candidateSeed("ก".repeat(64), 99)).toHaveLength(64);
    // Cut in the middle of an emoji, it drops the half that is left.
    const cut = candidateSeed(`${"a".repeat(61)}🐶`, 0);
    expect(cut).toBe(`${"a".repeat(61)}-1`);
  });

  it("returns the best by score, best first, the same on every run", async () => {
    const all = await scoutSeeds(request({ top: 12 }));
    const scores = all.map(({ analysis }) => analysis.highlightScore);
    expect(scores).toHaveLength(12);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(await scoutSeeds(request())).toEqual(all.slice(0, 3));
    // A hit plays out elsewhere as it was scouted.
    const { analysis, seed } = all[0]!;
    expect(analyze({ ...configFor(), seed })).toEqual(analysis);
  });

  /** The same for every flag, so it is played once. */
  let unfiltered: ReturnType<typeof scoutSeeds> | undefined;
  it.each(FLAGS)("keeps only matches with %s when asked to", async (flag) => {
    const search = { config: configFor({ mode: "royale", seed: "flags" }), count: 13, top: 13 };
    unfiltered ??= scoutSeeds({ ...search, filters: [] });
    const some = await scoutSeeds({ ...search, filters: [flag] });
    expect(some).toEqual((await unfiltered).filter(({ analysis }) => analysis[flag]));
    expect(some.length).toBeGreaterThan(0);
  });

  it("reports progress up to the end, with the best so far", async () => {
    const progress: ScoutProgress[] = [];
    const hits = await scoutSeeds(request(), (now) => progress.push(now));
    expect(progress.map(({ done }) => done)).toEqual([...progress.map(({ done }) => done)].sort((a, b) => a - b));
    expect(progress.at(-1)).toEqual({ done: 12, total: 12, hits });
  });

  it("stops early when aborted, between two matches", async () => {
    const abort = new AbortController();
    let done = 0;
    const search = scoutSeeds(
      request({ count: 10_000 }),
      (now) => {
        done = now.done;
        abort.abort();
      },
      abort.signal,
    );
    await expect(search).rejects.toThrow(expect.objectContaining({ name: "AbortError" }));
    expect(done).toBeLessThan(100);
    await expect(scoutSeeds(request(), undefined, abort.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("the scout's client", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A worker as a browser runs it: messages are copied and arrive later. `behave` is its script. */
  const stubWorker = (behave: (worker: { reply: (data: unknown) => void; crash: () => void }, data: ScoutRequest) => void) => {
    const log = { opened: 0, terminated: 0 };
    vi.stubGlobal(
      "Worker",
      class {
        onmessage: ((event: { data: unknown }) => void) | null = null;
        onerror: (() => void) | null = null;
        constructor() {
          log.opened += 1;
        }
        postMessage(data: ScoutRequest) {
          const reply = (message: unknown) => setTimeout(() => this.onmessage?.({ data: structuredClone(message) }));
          behave({ reply, crash: () => setTimeout(() => this.onerror?.()) }, structuredClone(data));
        }
        terminate() {
          log.terminated += 1;
        }
      },
    );
    return log;
  };

  it("runs on this thread where there is no worker", async () => {
    expect(typeof Worker).toBe("undefined");
    expect(await runScout(request())).toEqual(await scoutSeeds(request()));
  });

  it("gets the same answer from a worker, and lets it go", async () => {
    const log = stubWorker(({ reply }, data) => {
      void scoutSeeds(data, (progress) => reply({ type: "progress", progress })).then((hits) => reply({ type: "done", hits }));
    });
    const onProgress = vi.fn();
    expect(await runScout(request(), onProgress)).toEqual(await scoutSeeds(request()));
    expect(onProgress).toHaveBeenCalled();
    expect(log).toEqual({ opened: 1, terminated: 1 });
  });

  it("falls back to this thread when the worker cannot be opened or does not start", async () => {
    const expected = await scoutSeeds(request());
    stubWorker(({ crash }) => crash());
    expect(await runScout(request())).toEqual(expected);
    vi.stubGlobal("Worker", class { constructor() { throw new Error("blocked"); } });
    expect(await runScout(request())).toEqual(expected);
  });

  it("leaves no listener on the signal once the search is over", async () => {
    stubWorker(({ reply }) => reply({ type: "done", hits: [] }));
    const { signal } = new AbortController();
    const [added, removed] = [vi.spyOn(signal, "addEventListener"), vi.spyOn(signal, "removeEventListener")];
    await runScout(request(), undefined, signal);
    expect(added).toHaveBeenCalledTimes(1);
    expect(removed).toHaveBeenCalledWith("abort", added.mock.calls[0]![1]);
  });

  it("ends the worker the moment it is aborted, and passes on what goes wrong inside", async () => {
    const log = stubWorker(() => {});
    const abort = new AbortController();
    const search = runScout(request(), undefined, abort.signal);
    abort.abort();
    await expect(search).rejects.toMatchObject({ name: "AbortError" });
    expect(log).toEqual({ opened: 1, terminated: 1 });
    stubWorker(({ reply }) => reply({ type: "error", message: "Unknown map" }));
    await expect(runScout(request())).rejects.toThrow("Unknown map");
  });
});

it("scouts every ruleset the game ships", async () => {
  for (const { id: rulesetId } of game.rulesets) expect(await scoutSeeds(request({ config: configFor({ rulesetId }), count: 2 }))).toHaveLength(2);
});
