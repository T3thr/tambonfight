import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { byId } from "../src/core/gas/registry";
import { applyStatus } from "../src/core/gas/status";
import type { MatchConfig } from "../src/core/schema/match";
import { createMatch, runMatch, type MatchContent } from "../src/core/sim/match";
import type { Body, MatchState } from "../src/core/sim/types";
import { loadGameContent } from "../src/data/index";
import { expectMirrored, type Seen } from "./fixtures/mirror";
import { ofType, place, play, type RulesetId } from "./fixtures/scene";

const { maps, rulesets, ...shared } = loadGameContent();
const ids = shared.roster.map(({ id }) => id);
const DUEL_MAPS = ["soi_and_mainroad_duel", "temple_fair_courtyard_duel", "zoo_lagoon_duel"];
const SQUAD_MAP = "soi_and_mainroad_squad";

/** Folders list their files in no set order. */
const sorted = (names: readonly string[]) => names.toSorted((a, b) => a.localeCompare(b));

/** A match of launch fighters. Even slots are team 0 and odd slots team 1. */
function match(lineup: string[], mapId: string, rulesetId: RulesetId = "standard_balanced", seed = "launch") {
  const fighters = lineup.map((fighterId, slot) => ({ fighterId, teamId: slot % 2, spawnSlot: slot }));
  const config: MatchConfig = { seed, rulesetId, mapId, fighters };
  const content: MatchContent = { ...shared, ruleset: byId(rulesets, rulesetId), map: byId(maps, mapId) };
  return { config, content };
}

const script = (name: string, ...args: string[]) =>
  spawnSync(process.execPath, ["--import", "tsx", `scripts/${name}.ts`, ...args], { encoding: "utf8" });

describe("the shipped content", () => {
  it("is everything in src/data, under the names of its files", () => {
    const files = (folder: string) => sorted(readdirSync(`src/data/${folder}`).map((file) => file.replace(".json", "")));
    expect(sorted(ids)).toEqual(files("roster"));
    expect(sorted(maps.map(({ id }) => id))).toEqual(files("maps"));
    expect(sorted(rulesets.map(({ id }) => id))).toEqual(files("rulesets"));
  });

  it("passes both validators", () => {
    const [data, arenas] = [script("validate-data"), script("validate-maps")];
    expect([data.status, arenas.status], data.stdout + arenas.stdout).toEqual([0, 0]);
    for (const id of [...DUEL_MAPS, SQUAD_MAP]) expect(arenas.stdout).toContain(`PASS ${id}.json`);
  });

  it("has launch maps of the size and with the spawns their modes need", () => {
    const size = (id: string) => {
      const { arena, spawns } = byId(maps, id);
      return [arena.width, arena.height, spawns.length];
    };
    expect(DUEL_MAPS.map(size)).toEqual([[12, 12, 4], [12, 12, 4], [12, 12, 4]]);
    expect(size(SQUAD_MAP)).toEqual([16, 16, 8]);
  });
});

describe("a directory on a validator's command line", () => {
  it.each(["validate-data", "validate-maps"])("%s refuses anything outside the repository and the temp folder", (name) => {
    // The second one only starts like the repository.
    for (const outside of ["..", `../${basename(process.cwd())}-copy`, "src/../../elsewhere"]) {
      expect(script(name, outside)).toMatchObject({ status: 1, stdout: "", stderr: expect.stringContaining("is outside") });
    }
  });
});

describe("npm run validate:data", () => {
  /** Run it on a copy of the shipped data with one file changed. */
  const runWith = (file: string, change: (text: string) => string) => {
    const copy = mkdtempSync(join(tmpdir(), "tambonfight-"));
    try {
      cpSync("src/data", copy, { recursive: true });
      writeFileSync(join(copy, file), change(readFileSync(join(copy, file), "utf8")));
      return script("validate-data", copy);
    } finally {
      rmSync(copy, { recursive: true });
    }
  };

  it.each([
    ["a status nobody defined", "abilities.json", ['"statusId": "rooted"', '"statusId": "glued"'], "unknown status glued"],
    ["a misspelt field", "roster/temple_dog.json", ['"mass"', '"weight"'], "roster/temple_dog.json: "],
    ["a file named after something else", "roster/temple_dog.json", ['"id": "temple_dog"', '"id": "soi_dog"'], "must be named soi_dog.json"],
    ["a puppet nobody plays", "puppets/temple_dog.json", ['"id": "temple_dog"', '"id": "soi_dog"'], "puppets/soi_dog.json: no such fighter"],
    ["a puppet hung on a joint it lacks", "puppets/temple_dog.json", ['"joint": "tail"', '"joint": "wing"'], "unknown joint wing"],
    ["a puppet joint listed before its parent", "puppets/temple_dog.json", ['"parent": "head"', '"parent": "hat"'], "joint bowl needs its parent hat"],
    ["a puppet part that is not there", "puppets/temple_dog.json", ['"face": "head_ko"', '"face": "head_asleep"'], "unknown part head_asleep"],
    ["a fifth animal", "roster/ufo_master.json", ["species.human", "species.animal"], "needs exactly 4 species.human, has 3"],
  ])("fails on %s", (_, file, [from, to], complaint) => {
    const { status, stdout } = runWith(file, (text) => text.replace(from!, to!));
    expect(stdout).toContain(complaint);
    expect(status).toBe(1);
  });

  it("fails on an empty dataset and on broken JSON", () => {
    expect(runWith("zone_effects.json", () => "[]")).toMatchObject({ status: 1, stdout: expect.stringContaining("nothing to check") });
    expect(runWith("statuses.json", () => "[")).toMatchObject({ status: 1, stdout: expect.stringContaining("FAIL statuses") });
  });
});

describe("the launch fighters in play", () => {
  /** Two fighters parked out of each other's way. */
  function stage(a: string, b: string, mapId: string): [MatchState, Body, Body] {
    const { config, content } = match([a, b], mapId);
    const state = createMatch(config, content);
    for (const body of state.bodies) {
      place(body, body.position, { x: 0, y: 0 });
      body.abilities = [];
      body.immobileTicks = 1e6;
    }
    return [state, state.bodies[0]!, state.bodies[1]!];
  }

  it("wade slowly through the lagoon, unless they belong in water", () => {
    const pace = Object.fromEntries(
      ids.map((id) => {
        const [state, wader] = stage(id, id, "zoo_lagoon_duel");
        place(wader, { x: 0, y: 0 }, { x: 0, y: 0 }).immobileTicks = 1e6;
        play(state, 2);
        expect(wader.zones).toEqual([{ id: "lagoon", tag: "zone.water" }]);
        return [id, [wader, state.bodies[1]!].map((body) => body.speedFactor)];
      }),
    );
    const { bouncy_hippo, canal_monitor, ...others } = pace;
    expect([bouncy_hippo, canal_monitor]).toEqual([[1, 1], [1, 1]]);
    expect(Object.values(others)).toEqual(Array(6).fill([0.85, 1]));
  });

  it("lose their buffs at a checkpoint when the canal made them drunk", () => {
    const enter = (isDrunk: boolean) => {
      const [state, cop, rider] = stage("checkpoint_cop", "alley_rider", "temple_fair_courtyard_duel");
      const ability = byId(state.registry.abilities, "strict_checkpoint");
      cop.abilities = [{ ability, charge: 1e6, uses: 0 }];
      place(rider, { x: cop.position.x, y: cop.position.y + 1.4 }, { x: 0, y: 0 }).immobileTicks = 1e6;
      for (const id of ["slipstream", "ricochet_rush", ...(isDrunk ? ["intoxicated"] : [])]) {
        applyStatus(rider, { def: byId(state.registry.statuses, id), stacks: 1, sourceId: cop.entityId }, state.ruleset);
      }
      const events = play(state, 32);
      return [ofType(events, "PURGE").map(({ count }) => count), rider.statuses.map(({ def }) => def.id)];
    };
    expect(enter(true)).toEqual([[2], ["intoxicated", "rooted", "ticketed"]]);
    expect(enter(false)).toEqual([[], ["slipstream", "ricochet_rush", "rooted", "ticketed"]]);
  });
});

describe("real matches", () => {
  const seen: Seen = { events: new Set(), ids: new Set() };
  /** Eight duels in which everyone fights twice, against other opponents on every map. */
  const duels = (shift: number) => ids.map((id, i) => [id, ids[(i + 1 + shift) % ids.length]!]);
  /** Four drafts of `size` in which everyone plays. */
  const drafts = (size: number) => [0, 2, 3, 5].map((start) => Array.from({ length: size }, (_, i) => ids[(start + i * 3) % 8]!));

  const check = (lineup: string[], mapId: string, rulesetId: RulesetId) => {
    const { config, content } = match(lineup, mapId, rulesetId);
    // Crossing traffic takes one lane each way on the squad map, and layer 4 is exempt from symmetry.
    if (mapId === SQUAD_MAP) content.map = { ...content.map, hazards: [] };
    expectMirrored({ config, content }, seen);
  };

  it.each([...DUEL_MAPS, SQUAD_MAP].map((mapId, i) => [mapId, i] as const))("mirror exactly in 1v1 on %s", (mapId, shift) => {
    for (const lineup of duels(shift)) {
      check(lineup, mapId, "standard_balanced");
      check(lineup, mapId, "chaos_tiktok");
    }
  });

  it.each(DUEL_MAPS)("mirror exactly in 2v2 on %s", (mapId) => {
    for (const lineup of drafts(4)) check(lineup, mapId, "chaos_tiktok");
  });

  it("mirror exactly in 3v3 on the squad map", () => {
    for (const lineup of drafts(6)) {
      check(lineup, SQUAD_MAP, "standard_balanced");
      check(lineup, SQUAD_MAP, "chaos_tiktok");
    }
  });

  it("had every ability cast and every status applied along the way", () => {
    const castable = shared.abilities.filter(({ trigger }) => trigger.kind !== "passive");
    expect(sorted([...seen.ids])).toEqual(sorted([...castable, ...shared.statuses].map(({ id }) => id)));
    expect([...seen.events]).toEqual(expect.arrayContaining(["WALL_SLAM", "PROP_SHATTER", "HAZARD_STAGE", "BLINK", "DODGE"]));
  });

  it.each([
    ...DUEL_MAPS.map((mapId, i) => [mapId, duels(i)[i]!] as const),
    [SQUAD_MAP, drafts(6)[0]!] as const,
    [SQUAD_MAP, ids] as const,
  ])("replay bit for bit on %s", (mapId, lineup) => {
    for (const rulesetId of ["standard_balanced", "chaos_tiktok"] as const) {
      const [first, second] = [0, 1].map(() => match([...lineup], mapId, rulesetId));
      expect(runMatch(second!.config, second!.content)).toEqual(runMatch(first!.config, first!.content));
    }
  });
});
