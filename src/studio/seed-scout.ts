import { matchOf } from "../components/arena/match-setup";
import type { MatchConfig } from "../core/schema/match";
import { TICKS_PER_SECOND } from "../core/sim/constants";
import { createMatch, stepMatch, type MatchContent, type MatchOptions } from "../core/sim/match";
import type { MatchState, SimulationEvent } from "../core/sim/types";
import { breathe, SLICE_MS } from "./breathe";

/**
 * SeedScout plays matches without drawing them and looks for the ones worth a clip. Everything it knows comes from
 * the events and the hit points, so it needs no change for a new fighter, ability or map.
 */

/** What the studio can filter by (docs/05 §4). */
export interface Highlights {
  /** A big move the data marks as cinematic, such as an overflow ultimate. */
  hasCinematicUlt: boolean;
  /** Buffs stripped off somebody. */
  hasBuffPurge: boolean;
  /** A fighter knocked out by the wall it was thrown into. */
  hasWallSlamKo: boolean;
  hasCloseComeback: boolean;
  /** 18 to 42 seconds of fight. */
  isIdealLength: boolean;
}
export type HighlightFlag = keyof Highlights;

export interface MatchAnalysis extends Highlights {
  /** null is a draw. */
  winnerTeamId: number | null;
  durationSeconds: number;
  /** From 0, a winner without a scratch, to 1, a draw or a winner on its last hit point. */
  closeness: number;
  comeback: boolean;
  leadChanges: number;
  /** From 0 to 100. */
  highlightScore: number;
}

/** Trailing by this share of a team's hit points counts as losing. */
const COMEBACK_DEFICIT = 0.25;
/** So does a winner with no more than this left. */
const COMEBACK_SURVIVAL = 0.15;
/** A lead smaller than this does not show on the bars, so it is not a lead yet. */
const LEAD_MARGIN = 0.03;
const PHOTO_FINISH = 0.95;
const IDEAL_SECONDS = { min: 18, max: 42 };

/** Each team's share of the hit points it started with. Summons do not count, and a fallen team stays in the list at 0. */
const sharesOf = ({ bodies, teams }: MatchState) =>
  teams.map(({ maxHp, teamId }) => ({
    teamId,
    share: bodies.reduce((sum, body) => (body.teamId === teamId && body.ownerId === body.entityId ? sum + body.hp : sum), 0) / maxHp,
  }));

/** What a match has shown so far. */
interface Seen {
  ults: number;
  purges: number;
  slams: number;
  slamKos: number;
  chain: number;
}

interface TeamWatch {
  teamId: number;
  /** The most it has trailed the leader by. */
  deficit: number;
  /** The least it has had left while still standing. */
  lowest: number;
}

interface LeadWatch {
  leader: number | null;
  changes: number;
}

/** Count what one tick showed. A fighter knocked out in the tick it was slammed counts as a slam knockout. */
function tally(events: readonly SimulationEvent[], seen: Seen, isFighter: (entityId: number) => boolean): void {
  const slammed = new Set<number>();
  const fallen: number[] = [];
  for (const event of events) {
    if (event.type === "ABILITY_TELEGRAPH" && event.cinematic) seen.ults += 1;
    else if (event.type === "PURGE" && event.count >= 1) seen.purges += 1;
    else if (event.type === "PINBALL_BOUNCE") seen.chain = Math.max(seen.chain, event.chain);
    else if (event.type === "WALL_SLAM") {
      seen.slams += 1;
      slammed.add(event.entityId);
    } else if (event.type === "KO" && isFighter(event.entityId)) fallen.push(event.entityId);
  }
  seen.slamKos += fallen.filter((entityId) => slammed.has(entityId)).length;
}

/** Follow each team's worst moments, and who leads by enough to show on the bars. */
function watchShares(state: MatchState, teams: readonly TeamWatch[], lead: LeadWatch): void {
  const ranked = sharesOf(state).sort((a, b) => b.share - a.share);
  const [first, second] = [ranked[0]!, ranked[1]!];
  for (const team of teams) {
    const { share } = ranked.find(({ teamId }) => teamId === team.teamId)!;
    team.deficit = Math.max(team.deficit, first.share - share);
    if (share > 0) team.lowest = Math.min(team.lowest, share);
  }
  if (first.share - second.share >= LEAD_MARGIN && first.teamId !== lead.leader) {
    if (lead.leader !== null) lead.changes += 1;
    lead.leader = first.teamId;
  }
}

const NO_CHECKSUMS: MatchOptions = { checksums: false };

/** Play a match to its end and say what there was to see in it. The same config and content always give the same answer. */
export function analyzeMatch(config: MatchConfig, content: MatchContent): MatchAnalysis {
  // Nothing here reads state.checksums, so skip hashing the whole state every few ticks.
  const state = createMatch(config, content, NO_CHECKSUMS);
  // A body takes its entity id from its place in the config, so whatever comes after the picks is a summon.
  const isFighter = (entityId: number) => entityId <= config.fighters.length;
  const teams: TeamWatch[] = state.teams.map(({ teamId }) => ({ teamId, deficit: 0, lowest: 1 }));
  const seen: Seen = { ults: 0, purges: 0, slams: 0, slamKos: 0, chain: 0 };
  const lead: LeadWatch = { leader: null, changes: 0 };

  while (!state.result) {
    stepMatch(state, NO_CHECKSUMS);
    tally(state.events, seen, isFighter);
    watchShares(state, teams, lead);
  }
  const leadChanges = lead.changes;

  const { endTick, winnerTeamId } = state.result;
  const shares = sharesOf(state);
  const won = shares.find(({ teamId }) => teamId === winnerTeamId)?.share ?? 0;
  const runnerUp = Math.max(...shares.filter(({ teamId }) => teamId !== winnerTeamId).map(({ share }) => share));
  const closeness = winnerTeamId === null ? 1 : 1 - Math.max(0, won - runnerUp);
  const winner = teams.find(({ teamId }) => teamId === winnerTeamId);
  const comeback = winner !== undefined && (winner.deficit >= COMEBACK_DEFICIT || winner.lowest <= COMEBACK_SURVIVAL);
  const durationSeconds = endTick / TICKS_PER_SECOND;

  const highlights: Highlights = {
    hasCinematicUlt: seen.ults > 0,
    hasBuffPurge: seen.purges > 0,
    hasWallSlamKo: seen.slamKos > 0,
    hasCloseComeback: comeback,
    isIdealLength: durationSeconds >= IDEAL_SECONDS.min && durationSeconds <= IDEAL_SECONDS.max,
  };
  // The points add up to 100. A count stops paying once there has been plenty of it.
  const upTo = (count: number, plenty: number) => Math.min(1, count / plenty);
  const score =
    20 * closeness +
    15 * Number(comeback) +
    10 * upTo(leadChanges, 4) +
    12 * upTo(seen.slams, 6) +
    10 * upTo(seen.slamKos, 1) +
    8 * upTo(Math.max(0, seen.chain - 1), 3) +
    10 * upTo(seen.ults, 1) +
    5 * upTo(seen.purges, 2) +
    5 * Number(closeness >= PHOTO_FINISH) +
    5 * Number(highlights.isIdealLength);
  return { ...highlights, winnerTeamId, durationSeconds, closeness, comeback, leadChanges, highlightScore: Math.round(score * 10) / 10 };
}

/* ─── Scouting ─────────────────────────────────────────────── */

/** Plain data, so that it can be posted to a worker as it is. */
export interface ScoutRequest {
  /** The match to look for, with the seed that the candidates are made from. */
  config: MatchConfig;
  /** How many seeds to try. */
  count: number;
  /** How many of the best to keep. */
  top: number;
  /** A match has to have all of these. */
  filters: HighlightFlag[];
}

export interface ScoutHit {
  seed: string;
  analysis: MatchAnalysis;
}

export interface ScoutProgress {
  done: number;
  total: number;
  /** The best so far, best first. */
  hits: ScoutHit[];
}

const LONGEST_SEED = 64;

/** The `i`th seed to try: readable, and the same for everyone who starts from the same one. */
export function candidateSeed(base: string, i: number): string {
  const suffix = `-${i + 1}`;
  // Cut short, it must not end in half an emoji.
  return base.slice(0, LONGEST_SEED - suffix.length).replace(/[\uD800-\uDBFF]$/, "") + suffix;
}

/**
 * Play every candidate and return the best, best first. Equal scores keep the order of the candidates. It pauses now
 * and then, so that it can be aborted and the page stays alive where there is no worker to run it in.
 */
export async function scoutSeeds({ config, count, filters, top }: ScoutRequest, onProgress?: (progress: ScoutProgress) => void, signal?: AbortSignal): Promise<ScoutHit[]> {
  signal?.throwIfAborted();
  const { content } = matchOf(config);
  let hits: ScoutHit[] = [];
  let rested = performance.now();
  for (let i = 0; i < count; i++) {
    const seed = candidateSeed(config.seed, i);
    const analysis = analyzeMatch({ ...config, seed }, content);
    if (filters.every((flag) => analysis[flag])) {
      // The sort is stable, so an equal score stays behind the candidate that came first.
      hits = [...hits, { seed, analysis }].sort((a, b) => b.analysis.highlightScore - a.analysis.highlightScore).slice(0, top);
    }
    if (performance.now() - rested < SLICE_MS && i < count - 1) continue;
    onProgress?.({ done: i + 1, total: count, hits });
    await breathe();
    signal?.throwIfAborted();
    rested = performance.now();
  }
  return hits;
}
