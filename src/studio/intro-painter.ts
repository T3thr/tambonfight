import type { Vec2 } from "../core/math/vec2";
import { SAFE, STAGE } from "../render/layout";
import type { Pictures } from "../render/sticker-pose";
import { COLORS, teamColor } from "../render/theme";
import { box, chipHeight, chipRow, chipRows, curb, easeOut, halftone, letter, panel, STICKER_REACH, sticker, trace, type Chip } from "./comic";
import { INTRO, rouletteAt, type IntroCard, type IntroTimeline } from "./intro";

type Context = CanvasRenderingContext2D;

/**
 * Paint the intro as it looks `t` seconds in, over the whole stage, in logical stage pixels. A pure function of its
 * arguments: the live view calls it every frame and an exporter once for each frame index.
 */
export function paintIntro(context: Context, timeline: IntroTimeline, t: number, pictures: Pictures): void {
  context.save();
  context.fillStyle = COLORS.asphalt;
  context.fillRect(0, 0, STAGE.width, STAGE.height);
  if (t < INTRO.slam) paintRoulette(context, timeline, t, pictures);
  else paintVersus(context, timeline, t - INTRO.slam, pictures);
  context.restore();
}

const isSolo = ({ sides }: IntroTimeline) => {
  const cards = sides.flat();
  return cards.length > 2 && new Set(cards.map(({ teamId }) => teamId)).size === cards.length;
};

/* ─── 0.0 – 1.2 s: the roulette ────────────────────────────── */

/** Three by three inside the safe area, clear of the like button: a ring of eight portraits around the logo. */
const GRID = { x: 48, y: 368, w: 280, h: 372, gap: 16, plate: 72 } as const;
const RING: readonly (readonly [number, number])[] = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]];
const PORTRAIT = 276;
/** Kept small enough that the left column never leaves the safe area. */
const LOCK_POP = 1.1;
const CALM_FADE = 0.25;

const cellAt = (col: number, row: number) => box(GRID.x + col * (GRID.w + GRID.gap), GRID.y + row * (GRID.h + GRID.gap), GRID.w, GRID.h);

function paintRoulette(context: Context, timeline: IntroTimeline, t: number, pictures: Pictures): void {
  const { calm, cells } = timeline;
  letter(context, isSolo(timeline) ? "ใครรอด" : "ใครเจอใคร", GRID.x, 300, { size: 144, color: COLORS.paper, maxWidth: 3 * GRID.w + 2 * GRID.gap });
  curb(context, { x: GRID.x, y: 338 }, { x: GRID.x + 3 * GRID.w + 2 * GRID.gap, y: 338 }, 20);

  const logo = cellAt(1, 1);
  panel(context, logo, COLORS.ink, 6, 8);
  letter(context, "ตำบล", logo[0]!.x + GRID.w / 2, logo[0]!.y + 168, { size: 92, color: COLORS.paper, align: "center" });
  letter(context, "ไฟต์", logo[0]!.x + GRID.w / 2, logo[0]!.y + 300, { size: 112, color: COLORS.marigold, align: "center" });

  const roulette = rouletteAt(timeline, t);
  for (const [i, cell] of cells.entries()) paintCell(context, i, cell, roulette, calm, pictures);
}

type RouletteCell = IntroTimeline["cells"][number];

/** One portrait of the ring: lit while the light is on it, striped and popping once a team has locked it. */
function paintCell(context: Context, i: number, { fighterId, name, teams }: RouletteCell, { cursor, locked, settled }: ReturnType<typeof rouletteAt>, calm: boolean, pictures: Pictures): void {
  const points = cellAt(...RING[i]!);
  const [{ x, y }] = points as [Vec2];
  const age = locked.get(i);
  panel(context, points, cursor === i && age === undefined ? COLORS.marigold : COLORS.paper, 0, 8);
  if (age !== undefined) paintLock(context, points, teams, calm ? Math.min(1, age / CALM_FADE) : 1);
  context.fillStyle = COLORS.ink;
  context.fillRect(x, y + GRID.h - GRID.plate, GRID.w, GRID.plate);
  const pop = cellPop(calm, age, cursor === i);
  sticker(context, pictures(fighterId, age === undefined ? "idle" : "charge"), { x: x + GRID.w / 2, y: y + GRID.h - GRID.plate, size: PORTRAIT, scale: pop });
  letter(context, name, x + GRID.w / 2, y + GRID.h - 22, { size: 40, weight: 700, color: COLORS.paper, align: "center", maxWidth: GRID.w - 28 });
  if (settled && teams.length === 0) {
    context.save();
    context.globalAlpha = 0.6;
    context.fillStyle = COLORS.ink;
    context.fillRect(x, y, GRID.w, GRID.h);
    context.restore();
  }
  trace(context, points);
  context.lineWidth = 6;
  context.strokeStyle = COLORS.ink;
  context.stroke();
}

function paintLock(context: Context, points: Vec2[], teams: readonly number[], alpha: number): void {
  const [{ x, y }] = points as [Vec2];
  context.save();
  context.globalAlpha = alpha;
  // A fighter picked by several teams gets a stripe of each color.
  for (const [k, teamId] of teams.entries()) {
    const [from, to] = [x + (GRID.w * k) / teams.length, x + (GRID.w * (k + 1)) / teams.length];
    context.fillStyle = teamColor(teamId);
    context.fillRect(from, y, to - from, GRID.h);
  }
  // Dots too, so that a lock reads even in a team color as light as the paper.
  halftone(context, points, { x: 0, y: 1 }, y + GRID.h, y);
  context.restore();
}

/** A locked portrait pops and settles; until then the one under the light is a touch bigger. */
function cellPop(calm: boolean, age: number | undefined, current: boolean): number {
  if (calm || age === undefined) return current ? 1.04 : 1;
  return LOCK_POP - (LOCK_POP - 1) * easeOut(age / 0.12);
}

/* ─── 1.2 – 1.8 s: the VS card ─────────────────────────────── */

/** Two comic panels split by a diagonal curb. The lower one stops short of the like button, so both stay in the safe area. */
const EDGE = 8;
const FRAME = { top: SAFE.top + EDGE, bottom: SAFE.bottom - EDGE, left: SAFE.left + EDGE, right: SAFE.right - EDGE, rail: SAFE.railX - EDGE };
/** The cut climbs to the right, from 935 at the left edge: the upper panel never reaches down to the like button. */
const cutY = (x: number) => 935 - 0.2 * (x - SAFE.left);
const GUTTER = 16;
const LEAN = 28;
/** How far a sticker may move from its place: the slam pop, the jolt and the slow push together. */
const POP = 1.08;
const SWAY = 16;
const BREAKOUT = 80;
/** Through the middle of the cut, along it. */
const NORMAL = { x: 0.196, y: 0.981 };
const CUT_DEPTH = NORMAL.x * SAFE.left + NORMAL.y * cutY(SAFE.left);

interface Slice {
  points: Vec2[];
  card: IntroCard;
  upper: boolean;
  /** Middle of the slice's flat outer edge, and its width. */
  middle: number;
  width: number;
  /** One slice to a side, which gets the whole panel to itself. */
  alone: boolean;
}

function slicesOf(cards: readonly IntroCard[], upper: boolean): Slice[] {
  const [left, right] = [FRAME.left, upper ? FRAME.right : FRAME.rail];
  const width = (right - left) / cards.length;
  const tilt = (i: number, high: boolean) => {
    if (i === 0 || i === cards.length) return 0;
    return high ? LEAN : -LEAN;
  };
  const edge = (i: number, high: boolean) => left + i * width + tilt(i, high);
  const highY = (x: number) => (upper ? FRAME.top : cutY(x) + GUTTER);
  const lowY = (x: number) => (upper ? cutY(x) - GUTTER : FRAME.bottom);
  return cards.map((card, i) => {
    const [a, b, c, d] = [edge(i, true), edge(i + 1, true), edge(i + 1, false), edge(i, false)];
    return {
      points: [{ x: a, y: highY(a) }, { x: b, y: highY(b) }, { x: c, y: lowY(c) }, { x: d, y: lowY(d) }],
      card,
      upper,
      middle: upper ? (a + b) / 2 : (c + d) / 2,
      width,
      alone: cards.length === 1,
    };
  });
}

const chipsOf = ({ badges: { counter, home, species } }: IntroCard): Chip[] => [
  { text: species.label, fill: COLORS.paper, color: COLORS.ink, glyph: species.tag === "species.animal" ? "animal" : "human" },
  ...(home ? [{ text: home, fill: COLORS.ink, color: COLORS.paper }] : []),
  ...(counter ? [{ text: counter, fill: COLORS.marigold, color: COLORS.ink, glyph: "star" as const }] : []),
];

interface SliceLayout {
  name: { x: number; y: number; size: number; align: CanvasTextAlign; maxWidth: number };
  chips: { rows: Chip[][]; x: number; top: number; size: number; align: "left" | "center" | "right" };
  figure: { x: number; ground: number; size: number; flipped: boolean };
}

/** A slice alone in its panel puts its name toward the outer corner, away from the cut; shared slices centre it. */
function nameAnchor(alone: boolean, upper: boolean, middle: number): { align: "left" | "center" | "right"; x: number } {
  if (!alone) return { align: "center", x: middle };
  return upper ? { align: "right", x: FRAME.right - 28 } : { align: "left", x: FRAME.left + 28 };
}

const reach = (size: number) => STICKER_REACH.side * size * POP + SWAY;

/** Where a sticker may stand across its panel, and how big it may grow. */
interface FigureRoom {
  left: number;
  right: number;
  middle: number;
  alone: boolean;
  largest: number;
  widest: number;
}

const placeIn = ({ left, right }: FigureRoom, x: number, size: number) => Math.max(left + reach(size), Math.min(right - reach(size), x));

/** On the cut, under its name. A slice of its own may stand in front of its name. Shared slices keep their names clear. */
function upperFigure(room: FigureRoom, textBottom: number): SliceLayout["figure"] {
  const { alone, largest, left, middle, widest } = room;
  let size = Math.min(largest, alone ? 660 : widest);
  let x = alone ? left + reach(size) : placeIn(room, middle, size);
  const ground = cutY(x) - GUTTER - 10;
  const ceiling = alone ? FRAME.top + 150 : textBottom + 12;
  size = Math.min(size, (ground - ceiling - SWAY) / (STICKER_REACH.up * POP));
  x = alone ? left + reach(size) : placeIn(room, middle, size);
  return { x, ground: cutY(x) - GUTTER - 10, size, flipped: false };
}

/** It stands on its name. A fighter alone in its panel may break out over the curb, as comic panels do. */
function lowerFigure(room: FigureRoom, ground: number): SliceLayout["figure"] {
  const { alone, largest, middle, right, widest } = room;
  const ceiling = (x: number, size: number) => cutY(x - reach(size)) + (alone ? -BREAKOUT : GUTTER + 10 + SWAY);
  const most = Math.min(largest, alone ? 640 : widest);
  let size = most;
  let x = alone ? right - reach(size) : placeIn(room, middle, size);
  for (let pass = 0; pass < 2; pass++) {
    size = Math.min(most, (ground - ceiling(x, size)) / (STICKER_REACH.up * POP));
    x = alone ? right - reach(size) : placeIn(room, middle, size);
  }
  return { x, ground, size, flipped: true };
}

/** `largest` caps the sticker: two fighters alone in their panels are drawn at one scale, or one would look stronger. */
function layOut(context: Context, slice: Slice, largest = Infinity): SliceLayout {
  const { alone, card, middle, upper, width } = slice;
  // Neighbors may overlap by their tails and props, like a crowd posing for one photo.
  const widest = width * 1.35;
  const nameSize = alone ? 120 : Math.min(76, Math.round(width * 0.2));
  const chipSize = alone ? 40 : Math.max(24, Math.round(nameSize * 0.45));
  const textWidth = alone ? 600 : width - 40;
  const { align, x: textX } = nameAnchor(alone, upper, middle);
  const rows = chipRows(context, chipsOf(card), chipSize, textWidth);
  const rowsHeight = rows.length * chipHeight(chipSize) + (rows.length - 1) * 8;

  // Thai stacks vowels and tone marks a long way above and below the line.
  const [ascent, descent] = [nameSize * 1.1, nameSize * 0.42];
  const baseline = upper ? FRAME.top + 20 + ascent : FRAME.bottom - 22 - rowsHeight - 6 - descent;
  const chipsTop = baseline + descent + 6;

  const room: FigureRoom = { left: FRAME.left, right: upper ? FRAME.right : FRAME.rail, middle, alone, largest, widest };
  const figure = upper ? upperFigure(room, chipsTop + rowsHeight) : lowerFigure(room, baseline - ascent - 8);
  return {
    name: { x: textX, y: baseline, size: nameSize, align, maxWidth: textWidth },
    chips: { rows, x: textX, top: chipsTop, size: chipSize, align },
    figure,
  };
}

/** The slam: everything lands at once and the stickers pop past full size, then settle. */
function slamPop(p: number, calm: boolean): number {
  if (calm) return 1;
  if (p < 0.06) return 0.84 + (POP - 0.84) * (p / 0.06);
  return POP - (POP - 1) * easeOut((p - 0.06) / 0.1);
}

function stampScale(p: number, calm: boolean): number {
  if (calm) return 1;
  return p < 0.08 ? 1.6 - 0.6 * easeOut(p / 0.08) : 1;
}

function paintPanels(context: Context, slices: readonly Slice[]): void {
  for (const { card, points, upper } of slices) {
    panel(context, points, teamColor(card.teamId), 0);
    halftone(context, points, NORMAL, CUT_DEPTH + (upper ? -640 : 640), CUT_DEPTH);
  }
  for (const { points } of slices) {
    trace(context, points);
    context.lineJoin = "miter";
    context.lineWidth = 8;
    context.strokeStyle = COLORS.ink;
    context.stroke();
  }
  curb(context, { x: FRAME.left, y: cutY(FRAME.left) }, { x: FRAME.right, y: cutY(FRAME.right) }, 2 * GUTTER);
}

function paintNames(context: Context, slices: readonly Slice[], layouts: readonly SliceLayout[]): void {
  for (const [i, { card }] of slices.entries()) {
    const { chips, name } = layouts[i]!;
    letter(context, card.name, name.x, name.y, { size: name.size, color: COLORS.white, align: name.align, maxWidth: name.maxWidth, outline: 0.2 });
    for (const [row, list] of chips.rows.entries()) {
      chipRow(context, list, chips.x, chips.top + row * (chipHeight(chips.size) + 8), chips.size, chips.align);
    }
  }
}

function paintVersus(context: Context, timeline: IntroTimeline, p: number, pictures: Pictures): void {
  const { calm, sides } = timeline;
  const slices = [...slicesOf(sides[0], true), ...slicesOf(sides[1], false)];
  let layouts = slices.map((slice) => layOut(context, slice));
  if (slices.length === 2) {
    const largest = Math.min(...layouts.map(({ figure }) => figure.size));
    layouts = slices.map((slice) => layOut(context, slice, largest));
  }
  paintPanels(context, slices);

  // The slam: everything lands at once, the stickers pop and shake, then lean in toward the other side.
  const shake = calm ? 0 : 10 * (1 - easeOut(p / 0.25));
  const pop = slamPop(p, calm);
  const lean = calm ? 0 : 4 * Math.min(1, p / (INTRO.end - INTRO.slam));
  // Faces lead: the upper row faces right and is drawn from the right, so no neighbor covers a face.
  const order = slices.map((_, i) => i).sort((a, b) => (slices[a]!.upper && slices[b]!.upper ? b - a : a - b));
  for (const i of order) {
    const { card, upper } = slices[i]!;
    const { figure } = layouts[i]!;
    const side = upper ? 1 : -1;
    const x = figure.x + side * lean + Math.sin(p * 91 + i) * shake;
    const y = figure.ground + Math.cos(p * 73 + i) * shake * 0.6;
    sticker(context, pictures(card.fighterId, "charge"), { x, y, size: figure.size, flipped: figure.flipped, scale: pop });
  }
  paintNames(context, slices, layouts);
  stamp(context, stampScale(p, calm));
}

/** "VS" on a star burst, on the curb. */
function stamp(context: Context, scale: number): void {
  context.save();
  context.translate(STAGE.width / 2, cutY(STAGE.width / 2));
  context.rotate(Math.atan(-0.2));
  context.scale(scale, scale);
  context.beginPath();
  for (let i = 0; i < 24; i++) {
    const [angle, reach] = [(i / 24) * 2 * Math.PI, i % 2 === 0 ? 118 : 78];
    context.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
  }
  context.closePath();
  context.fillStyle = COLORS.marigold;
  context.fill();
  context.lineJoin = "miter";
  context.lineWidth = 8;
  context.strokeStyle = COLORS.ink;
  context.stroke();
  letter(context, "VS", 0, 46, { size: 132, color: COLORS.ink, align: "center" });
  context.restore();
}
