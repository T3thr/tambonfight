import type { Registry } from "../core/gas/registry";
import { createRng, nextInt } from "../core/math/random";
import type { RosterEntry } from "../core/schema/roster";
import { TICKS_PER_SECOND } from "../core/sim/constants";
import { shortName, type LineupEntry } from "../render/lineup";
import type { StickerState } from "../render/sticker-pose";
import { badgesOf, type Badges } from "./badges";

/**
 * The 90s arcade intro (docs/05 §3): a light runs round the roster like the light of a fruit machine at a Thai
 * street arcade, slows down and locks the picks in, then the VS card slams down. The match starts at `end`.
 *
 * Everything here is a pure function of the seed and the lineup, so an export paints frame `i` at `i / 60` and gets
 * the same picture as the live view, and the tick sounds land on the frames where the light moves.
 */
export const INTRO = { slam: 1.2, end: 1.8 } as const;

/** The grid is a ring of eight around the logo. */
export const RING_CELLS = 8;
/** The light takes at least this many frames per cell, or a 30 fps clip would drop some. */
const FASTEST_FRAMES = 2;
/** The last pick locks here, and the grid holds still until the slam. */
const LAST_LOCK_FRAME = 63;
/** With reduced motion there is no running light: the picks light up together. */
const CALM_LOCK = 0.35;

const at = (frame: number) => frame / TICKS_PER_SECOND;

export interface IntroCell {
  fighterId: string;
  name: string;
  /** Team of every fighter picked here, in lineup order. Empty for a fighter left out. */
  teams: number[];
}

export interface IntroCard {
  entityId: number;
  teamId: number;
  fighterId: string;
  name: string;
  badges: Badges;
}

export interface IntroTimeline {
  calm: boolean;
  /** The roster in ring order: the top left cell first, the rest clockwise. */
  cells: IntroCell[];
  /** Where the light is from each moment on. The first is at 0. */
  hops: { at: number; cell: number }[];
  /** When each picked cell lights up for good, in that order. */
  locks: { at: number; cell: number }[];
  /** The two halves of the VS card: the first team, or every other fighter when there are more than two teams. */
  sides: [IntroCard[], IntroCard[]];
}

interface IntroInput {
  seed: string;
  lineup: readonly LineupEntry[];
  /** The whole roster, in the order of docs/01. */
  roster: readonly RosterEntry[];
  registry: Registry;
}

export function introTimeline({ lineup, registry, roster, seed }: IntroInput, calm: boolean): IntroTimeline {
  if (roster.length !== RING_CELLS) throw new Error(`The intro grid has ${RING_CELLS} cells, and the roster has ${roster.length} fighters`);
  const cells = roster.map(({ id, nameTh }) => ({
    fighterId: id,
    name: shortName(nameTh),
    teams: lineup.filter(({ fighter }) => fighter.id === id).map(({ teamId }) => teamId),
  }));
  const picked = (cell: number) => cells[cell]!.teams.length > 0;

  const teams = [...new Set(lineup.map(({ teamId }) => teamId))];
  const card = ({ entityId, fighter, teamId }: LineupEntry): IntroCard => ({
    entityId,
    teamId,
    fighterId: fighter.id,
    name: shortName(fighter.nameTh),
    badges: badgesOf(fighter, registry),
  });
  const first = (entry: LineupEntry, i: number) => (teams.length === 2 ? entry.teamId === teams[0] : i % 2 === 0);
  const sides: IntroTimeline["sides"] = [lineup.filter((entry, i) => first(entry, i)).map(card), lineup.filter((entry, i) => !first(entry, i)).map(card)];

  if (calm) {
    const locks = cells.flatMap((_, cell) => (picked(cell) ? [{ at: CALM_LOCK, cell }] : []));
    return { calm, cells, hops: [], locks, sides };
  }

  // One lap that shows everyone, then a second one that locks each pick as the light passes it.
  const rng = createRng(`${seed}:intro`);
  const start = nextInt(rng, 0, RING_CELLS - 1);
  const turn = nextInt(rng, 0, 1) === 0 ? 1 : RING_CELLS - 1;
  const cellAt = (move: number) => (start + move * turn) % RING_CELLS;
  let moves = RING_CELLS;
  for (let move = RING_CELLS; move < 2 * RING_CELLS; move++) if (picked(cellAt(move))) moves = move;

  const frames = slowingDown(moves, LAST_LOCK_FRAME);
  const hops = frames.map((frame, move) => ({ at: at(frame), cell: cellAt(move) }));
  const locks = hops.filter(({ cell }, move) => move >= RING_CELLS && picked(cell));
  return { calm, cells, hops, locks, sides };
}

/**
 * Frames of `moves` steps that start at a run and slow down to land on `last`. Every gap is the fastest one plus
 * a share of the time left over that grows with the square of the step, in whole frames, so that no gap is ever
 * shorter than the one before it.
 */
function slowingDown(moves: number, last: number): number[] {
  const spare = last - moves * FASTEST_FRAMES;
  const total = (moves * (moves + 1) * (2 * moves + 1)) / 6;
  const extra = Array.from({ length: moves }, (_, i) => Math.floor((spare * (i + 1) ** 2) / total));
  // What the rounding down left over goes to the slowest steps.
  for (let i = 0, left = spare - extra.reduce((sum, e) => sum + e, 0); i < left; i++) extra[moves - 1 - i]! += 1;
  const frames = [0];
  for (const e of extra) frames.push(frames.at(-1)! + FASTEST_FRAMES + e);
  return frames;
}

/** Where the light is, and which cells are locked, at `t`. */
export function rouletteAt({ hops, locks }: IntroTimeline, t: number) {
  let cursor: number | null = null;
  let since = 0;
  for (const hop of hops) {
    if (hop.at > t) break;
    cursor = hop.cell;
    since = t - hop.at;
  }
  const locked = new Map(locks.filter((lock) => lock.at <= t).map((lock) => [lock.cell, t - lock.at]));
  return { cursor, since, locked, settled: locks.length > 0 && locks.at(-1)!.at <= t };
}

/** Every picture the intro paints, so that an exporter can load them before the first frame. */
export function introPictures({ cells }: IntroTimeline): [string, StickerState][] {
  return cells.flatMap(({ fighterId, teams }) => [[fighterId, "idle"], ...(teams.length > 0 ? [[fighterId, "charge"] as [string, StickerState]] : [])]);
}
