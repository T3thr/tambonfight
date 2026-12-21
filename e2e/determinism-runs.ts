// The matches the cross-browser suite plays. Pure ES and JSON imports only: esbuild bundles this for the
// browser (determinism-browser.ts), and the spec imports it in Node for the reference values.
import { byId } from "../src/core/gas/registry";
import { loadMap } from "../src/core/map/loader";
import { validateMap } from "../src/core/map/validator";
import { checksum } from "../src/core/math/checksum";
import type { MapDefinition, Shape } from "../src/core/schema/map";
import type { MatchConfig } from "../src/core/schema/match";
import { ENGINE_VERSION } from "../src/core/sim/constants";
import { runMatch, type MatchContent } from "../src/core/sim/match";
import { loadGameContent } from "../src/data/index";
import { setupCasters } from "../tests/fixtures/gas";
import { checkMirrored, flip, SIGNS } from "../tests/fixtures/mirror-core";
import { box, setup, type Mode, type RulesetId } from "../tests/fixtures/scene";

type Play = typeof setup | typeof setupCasters;
type Symmetry = MapDefinition["symmetry"];

/** The same six cases and seeds as tests/determinism.test.ts. */
const GOLDEN: [string, Play, Mode, RulesetId][] = [
  ["plain 1v1", setup, "1v1", "standard_balanced"],
  ["plain 3v3", setup, "3v3", "chaos_tiktok"],
  ["plain royale", setup, "royale", "chaos_tiktok"],
  ["casters 1v1", setupCasters, "1v1", "standard_balanced"],
  ["casters 3v3", setupCasters, "3v3", "chaos_tiktok"],
  ["casters royale", setupCasters, "royale", "chaos_tiktok"],
];

export interface GoldenRun {
  name: string;
  /** Final hash of each of the 20 matches, so a wrong digest names its seed. */
  finals: number[];
  digest: string;
}

export function runGolden(): { engineVersion: string; runs: GoldenRun[] } {
  const runs = GOLDEN.map(([name, play, mode, rulesetId]) => {
    const finals = Array.from({ length: 20 }, (_, i) => {
      const { config, content } = play(mode, `golden-${i}`, rulesetId);
      return runMatch(config, content).checksums.at(-1)!.hash;
    });
    return { name, finals, digest: checksum(finals).toString(16) };
  });
  return { engineVersion: ENGINE_VERSION, runs };
}

/** A map with every solid shape, slanted ones included, and its images under `symmetry`. */
function fairMap(symmetry: Symmetry): MapDefinition {
  const signs = SIGNS[symmetry];
  const image = (shape: Shape): Shape => {
    if (shape.kind !== "capsule") return { ...shape, ...flip(signs, shape) };
    const [a, b] = [flip(signs, { x: shape.x1, y: shape.y1 }), flip(signs, { x: shape.x2, y: shape.y2 })];
    return { ...shape, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  };
  const pair = (id: string, shape: Shape) => [
    { id: `${id}_a`, shape },
    { id: `${id}_b`, shape: image(shape) },
  ];
  const capsule: Shape = { kind: "capsule", x1: 2, y1: 2, x2: 2.8, y2: 3, radius: 0.25 };
  const spawns = [
    { x: 6.5, y: 4 },
    { x: 3.5, y: 6.5 },
    { x: 8, y: 7.5 },
    { x: 5, y: 8.2 },
  ];
  const map = loadMap({
    id: "fair",
    nameTh: "ลานสมมาตร",
    symmetry,
    arena: { width: 19, height: 19 },
    spawns: spawns.flatMap((spawn) => [spawn, flip(signs, spawn)]),
    obstacles: [...pair("beam", capsule), ...pair("block", box(5.8, 0, 0.4, 0.9, 0.2))].map((item) => ({
      ...item,
      blocksLos: true,
    })),
    zones: pair("pond", box(4, 4, 2, 2)).map((item) => ({ ...item, tag: "zone.water" })),
    destructibles: pair("crate", { kind: "circle", x: 0.4, y: 6.5, radius: 0.35 }).map((item) => ({
      ...item,
      hp: 8,
      restitution: 0.5,
    })),
    hazards: [],
  });
  const issues = validateMap(map);
  if (issues.length > 0) throw new Error(`fair ${symmetry} map: ${issues.join("; ")}`);
  return map;
}

export interface MirrorRun {
  name: string;
  mismatch: string | null;
  winnerMismatch: string | null;
}

/** One plain and one caster match per mode on each symmetry, each played against its mirror image. */
export function runMirrors(): MirrorRun[] {
  const modes: Mode[] = ["1v1", "3v3", "royale"];
  return (["mirror_x", "mirror_y", "point"] as const).flatMap((symmetry) => {
    const map = fairMap(symmetry);
    const seen = { events: new Set<string>(), ids: new Set<string>() };
    return modes.flatMap((mode) =>
      [
        [`${symmetry} plain ${mode}`, setup(mode, "a", "chaos_tiktok", map)] as const,
        [`${symmetry} casters ${mode}`, setupCasters(mode, "0", "chaos_tiktok", map, 0)] as const,
      ].map(([name, match]) => {
        const { mismatch, winnerMismatch } = checkMirrored(match, seen);
        return { name, mismatch, winnerMismatch };
      }),
    );
  });
}

const LAUNCH: [string, string[], string, RulesetId, boolean][] = [
  ["1v1 standard_balanced", ["temple_dog", "bandit_cat"], "soi_and_mainroad_duel", "standard_balanced", false],
  ["3v3 chaos_tiktok", ["temple_dog", "bandit_cat", "ufo_master", "bouncy_hippo", "checkpoint_cop", "village_chief"], "soi_and_mainroad_squad", "chaos_tiktok", false],
  ["royale chaos_tiktok", ["temple_dog", "bandit_cat", "ufo_master", "bouncy_hippo", "checkpoint_cop", "village_chief", "alley_rider", "canal_monitor"], "soi_and_mainroad_squad", "chaos_tiktok", true],
];

/** Matches of the shipped fighters, maps and rulesets. Returns each final state hash. */
export function runLaunch(): { name: string; hash: number }[] {
  const { maps, rulesets, ...shared } = loadGameContent();
  return LAUNCH.map(([name, lineup, mapId, rulesetId, royale]) => {
    const fighters = lineup.map((fighterId, slot) => ({ fighterId, teamId: royale ? slot : slot % 2, spawnSlot: slot }));
    const config: MatchConfig = { seed: "cross-browser", rulesetId, mapId, fighters };
    const content: MatchContent = { ...shared, ruleset: byId(rulesets, rulesetId), map: byId(maps, mapId) };
    return { name, hash: runMatch(config, content).checksums.at(-1)!.hash };
  });
}
