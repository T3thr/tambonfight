import type { Vec2 } from "../../core/math/vec2";
import type { MatchConfig } from "../../core/schema/match";
import type { MatchContent } from "../../core/sim/match";
import { loadGameContent } from "../../data/index";
import { lineupOf, type LineupEntry } from "../../render/lineup";

export const game = loadGameContent();

const DUEL_MAPS = ["soi_and_mainroad_duel", "temple_fair_courtyard_duel", "zoo_lagoon_duel"];
const SQUAD_MAPS = ["soi_and_mainroad_squad"];

/** Which map goes with which mode: the launch table in docs/05. */
export const MODES = [
  { id: "1v1", label: "1v1", fighters: 2, maps: DUEL_MAPS },
  { id: "2v2", label: "2v2", fighters: 4, maps: DUEL_MAPS },
  { id: "3v3", label: "3v3", fighters: 6, maps: SQUAD_MAPS },
  { id: "royale", label: "ตะลุมบอน 8 ตัว", fighters: 8, maps: SQUAD_MAPS },
] as const;
type ModeId = (typeof MODES)[number]["id"];

export interface MatchSetup {
  mode: ModeId;
  mapId: string;
  rulesetId: string;
  seed: string;
  /** A roster id for each of the 8 slots. A smaller mode uses the first few. Even slots are the left side. */
  picks: string[];
  /** Opening aim of a slot, from the aim arrows. A slot without one draws its aim from the seed. */
  launches?: Partial<Record<number, Vec2>>;
}

export const DEFAULT_SETUP: MatchSetup = {
  mode: "1v1",
  mapId: "soi_and_mainroad_duel",
  rulesetId: "chaos_tiktok",
  seed: "pak-soi-1",
  picks: ["temple_dog", "ufo_master", "alley_rider", "checkpoint_cop", "bouncy_hippo", "village_chief", "canal_monitor", "bandit_cat"],
};

/** Everyone for themselves in a royale. Anywhere else even slots are one team and odd ones the other. */
export const teamOf = (mode: ModeId, slot: number) => (mode === "royale" ? slot : slot % 2);

export const modeOf = (id: ModeId) => MODES.find((mode) => mode.id === id)!;

/** Change a setup, moving to a map of the right size when the mode asks for one. */
export function changeSetup(setup: MatchSetup, change: Partial<MatchSetup>): MatchSetup {
  const next = { ...setup, ...change };
  const maps: readonly string[] = modeOf(next.mode).maps;
  return maps.includes(next.mapId) ? next : { ...next, mapId: maps[0]! };
}

export interface ArenaMatch {
  config: MatchConfig;
  content: MatchContent;
  lineup: LineupEntry[];
}

export const buildMatch = (setup: MatchSetup): ArenaMatch => matchOf(configOf(setup));

export function configOf({ launches = {}, mapId, mode, picks, rulesetId, seed }: MatchSetup): MatchConfig {
  const fighters = picks.slice(0, modeOf(mode).fighters).map((fighterId, slot) => ({
    fighterId,
    teamId: teamOf(mode, slot),
    spawnSlot: slot,
    ...(launches[slot] ? { launch: launches[slot] } : {}),
  }));
  return { seed, rulesetId, mapId, fighters };
}

/**
 * The setup that makes exactly this config, from a challenge link or a saved replay. null where there is none: a
 * config can have teams, spawn slots and maps in combinations that no mode here offers, and playing something close
 * to it would play another match.
 */
export function configToSetup({ fighters, mapId, rulesetId, seed }: MatchConfig): MatchSetup | null {
  const mode = MODES.find(
    ({ fighters: size, id, maps }) =>
      size === fighters.length && (maps as readonly string[]).includes(mapId) && fighters.every(({ spawnSlot, teamId }, slot) => spawnSlot === slot && teamId === teamOf(id, slot)),
  );
  if (!mode) return null;
  return {
    mode: mode.id,
    mapId,
    rulesetId,
    seed,
    // The slots that this mode leaves empty still need someone for when the mode changes.
    picks: [...fighters.map(({ fighterId }) => fighterId), ...DEFAULT_SETUP.picks.slice(fighters.length)],
    launches: Object.fromEntries(fighters.flatMap(({ launch }, slot) => (launch ? [[slot, launch]] : []))),
  };
}

/** A config with the shipped data it names: from the setup above, a challenge link or a saved replay. Throws on an unknown id. */
export function matchOf(config: MatchConfig): ArenaMatch {
  const map = game.maps.find(({ id }) => id === config.mapId);
  const ruleset = game.rulesets.find(({ id }) => id === config.rulesetId);
  if (!map || !ruleset) throw new Error(`Unknown map ${config.mapId} or ruleset ${config.rulesetId}`);
  return { config, content: { ...game, map, ruleset }, lineup: lineupOf(config, game.roster) };
}
