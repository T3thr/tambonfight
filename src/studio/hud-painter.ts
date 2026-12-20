import { densityOf, verdictOf, type Density, type FighterStatus, type HudState } from "../components/arena/hud-snapshot";
import type { ArenaMatch } from "../components/arena/match-setup";
import { SAFE, STAGE } from "../render/layout";
import type { LineupEntry } from "../render/lineup";
import type { Pictures, StickerState } from "../render/sticker-pose";
import { COLORS, teamColor } from "../render/theme";
import { box, easeOut, halftone, letter, panel, trace } from "./comic";
import type { DirectorOptions } from "./director";

/**
 * The HUD as an exported clip shows it: Hud.tsx in Canvas 2D, in logical stage pixels. Both read the same sizes and
 * words from hud-snapshot.ts. A clip cannot run CSS transitions, so what moves is an argument here. The safe-zone
 * guide is for the preview and has no painter.
 */
type Context = CanvasRenderingContext2D;

export interface Captions {
  mapName: string;
  seed: string;
  /** Over the top of the arena. The caller decides for how long. */
  hookHeadline?: string;
  watermark?: string;
}

/** How long the hook headline stays once the fight has started. After that the arena needs the room. */
const HOOK_SECONDS = 3;

/** The words around the arena `seconds` into the fight. The live preview and the exporter both ask here, so they agree. */
export const captionsOf = ({ config, content }: ArenaMatch, { hookHeadline, watermark }: Pick<DirectorOptions, "hookHeadline" | "watermark">, seconds: number): Captions => ({
  mapName: content.map.nameTh,
  seed: config.seed,
  watermark: watermark.trim(),
  hookHeadline: seconds < HOOK_SECONDS ? hookHeadline.trim() : "",
});

export interface HudOptions extends Captions {
  /** Seconds since the match ended, for the banner's entrance. Left out: the banner has settled. */
  sinceEnd?: number;
  /** Share of hit points still draining on each bar, by entity id. See HpTrail. */
  trail?: ReadonlyMap<number, number>;
  calm?: boolean;
}

/** Every sticker the HUD can show, to load before the first frame. */
export const hudPictures = (lineup: readonly LineupEntry[]): [string, StickerState][] =>
  lineup.flatMap(({ fighter }) => (["idle", "win", "ko"] as const).map((state): [string, StickerState] => [fighter.id, state]));

/** Seconds it waits, and the share of the rest that goes in a second. */
const DRAIN_DELAY = 0.2;
const DRAIN_RATE = 8;

/** What a hit just took stays pale on the bar for a moment, then drains. */
export class HpTrail {
  readonly shares = new Map<number, number>();
  private readonly waits = new Map<number, number>();

  advance({ fighters }: HudState, seconds: number): void {
    for (const { entityId, hp, maxHp } of fighters) {
      const share = Math.max(0, hp / maxHp);
      const shown = this.shares.get(entityId) ?? share;
      const wait = shown <= share ? DRAIN_DELAY : (this.waits.get(entityId) ?? DRAIN_DELAY) - seconds;
      this.waits.set(entityId, wait);
      this.shares.set(entityId, drained(shown, share, wait, seconds));
    }
  }
}

/** A bar that filled up shows it at once. One that lost some keeps the old share until the wait is over, then drains. */
function drained(shown: number, share: number, wait: number, seconds: number): number {
  if (shown <= share) return share;
  if (wait > 0) return shown;
  return shown + (share - shown) * Math.min(1, seconds * DRAIN_RATE);
}

/* ─── Layout ───────────────────────────────────────────────── */

const SHADOW = 6;
const TOP = 132;
/** A little narrower than in Hud.tsx, so that the right column's shadow is inside the safe area too. */
const COLUMN = 412;
const CLOCK = { x: (STAGE.width - 132) / 2, y: TOP, w: 132, h: 124 };
const FOOTER_BASELINE = 1496;
/** The footer is beside the like button. */
const FOOTER_RIGHT = SAFE.railX - 8;

/** Baseline of a line of Kanit centred on `y`. */
const centred = (y: number, size: number) => y + size * 0.353;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const fillRect = (context: Context, { h, w, x, y }: Rect, fill: string) => {
  context.fillStyle = fill;
  context.fillRect(x, y, w, h);
};
const inset = ({ h, w, x, y }: Rect, by: number): Rect => ({ x: x + by, y: y + by, w: w - 2 * by, h: h - 2 * by });
/** A box with its ink line on the inside, as CSS draws borders. */
const bordered = (context: Context, rect: Rect, line: number, fill: string) => {
  fillRect(context, rect, COLORS.ink);
  fillRect(context, inset(rect, line), fill);
};
/** The part of a bar that is full. The right column's bars empty toward the clock as well. */
const filled = ({ h, w, x, y }: Rect, share: number, flipped: boolean): Rect => {
  const shown = w * Math.max(0, Math.min(1, share));
  return { x: flipped ? x + w - shown : x, y, w: shown, h };
};

const widthOf = (context: Context, text: string, size: number, weight: 700 | 900) => {
  context.font = `${weight} ${size}px Kanit`;
  return context.measureText(text).width;
};

/** Cut a text that is too long and mark the cut, as CSS `truncate` does. */
function truncate(context: Context, text: string, size: number, maxWidth: number): string {
  if (widthOf(context, text, size, 700) <= maxWidth) return text;
  const letters = [...text];
  while (letters.length > 0 && widthOf(context, `${letters.join("")}…`, size, 700) > maxWidth) letters.pop();
  return `${letters.join("")}…`;
}

/* ─── The painters ─────────────────────────────────────────── */

/** Paint in logical stage pixels, on top of the finished picture: scale the context beforehand. */
export function paintHud(context: Context, hud: HudState, pictures: Pictures, options: HudOptions): void {
  const { fighters, result } = hud;
  const density = densityOf(fighters.length);
  context.save();
  for (const [i, fighter] of fighters.entries()) {
    const flipped = i % 2 === 1;
    const y = TOP + (i >> 1) * (density.card + density.gap);
    const card = { x: flipped ? SAFE.right - SHADOW - COLUMN : SAFE.left, y, w: COLUMN, h: density.card };
    const won = result?.winnerTeamId === fighter.teamId;
    paintCard(context, pictures, { card, fighter, density, flipped, won, trail: options.trail?.get(fighter.entityId) });
  }
  paintClock(context, hud);
  paintCaptions(context, options);
  paintBanner(context, hud, pictures, options.calm ? Infinity : (options.sinceEnd ?? Infinity));
  context.restore();
}

/** The words around the arena, which a clip keeps with the HUD switched off. */
export function paintCaptions(context: Context, { hookHeadline, mapName, seed, watermark }: Captions): void {
  context.save();
  context.globalAlpha = 0.8;
  let room = FOOTER_RIGHT - SAFE.left;
  if (watermark) {
    const text = truncate(context, watermark, 28, 320);
    letter(context, text, FOOTER_RIGHT, FOOTER_BASELINE, { size: 28, weight: 700, color: COLORS.paper, align: "right" });
    room -= widthOf(context, text, 28, 700) + 28;
  }
  const place = truncate(context, mapName, 30, room);
  letter(context, place, SAFE.left, FOOTER_BASELINE, { size: 30, weight: 700, color: COLORS.paper });
  const used = widthOf(context, place, 30, 700) + 20;
  context.globalAlpha = 0.55;
  // Less than this would show no more than the first few letters of it.
  if (room - used > 120) {
    letter(context, truncate(context, `ซีด ${seed}`, 30, room - used), SAFE.left + used, FOOTER_BASELINE, { size: 30, weight: 700, color: COLORS.paper });
  }
  context.globalAlpha = 1;
  if (hookHeadline) {
    const size = 58;
    const textWidth = Math.min(900, widthOf(context, hookHeadline, size, 900));
    panel(context, box((STAGE.width - textWidth) / 2 - 28, 416, textWidth + 56, 92), COLORS.marigold, 6, 8);
    letter(context, hookHeadline, STAGE.width / 2, centred(462, size), { size, color: COLORS.ink, align: "center", maxWidth: 900 });
  }
  context.restore();
}

function paintClock(context: Context, { ringIn, secondsLeft }: HudState): void {
  const closing = ringIn === 0;
  const middle = CLOCK.x + CLOCK.w / 2;
  fillRect(context, { ...CLOCK, x: CLOCK.x + SHADOW, y: CLOCK.y + SHADOW }, COLORS.ink);
  fillRect(context, CLOCK, COLORS.ink);
  letter(context, `${secondsLeft}`, middle, centred(CLOCK.y + 45, 64), { size: 64, color: COLORS.paper, align: "center" });
  const label = { x: CLOCK.x + 3, y: CLOCK.y + 87, w: CLOCK.w - 6, h: 34 };
  fillRect(context, label, closing ? COLORS.warning : COLORS.paper);
  letter(context, closing ? "วงบีบแล้ว" : `วงบีบใน ${ringIn}`, middle, centred(label.y + 17, 19), { size: 19, weight: 700, color: COLORS.ink, align: "center", maxWidth: label.w - 8 });
}

/** One fighter's card: where it goes, whose it is, and what it shows. */
interface CardSpec {
  card: Rect;
  fighter: FighterStatus;
  density: Density;
  flipped: boolean;
  won: boolean;
  /** The pale share a hit just took, still on the bar. */
  trail?: number;
}

const poseOf = (fallen: boolean, won: boolean): StickerState => {
  if (fallen) return "ko";
  return won ? "win" : "idle";
};

function paintCard(context: Context, pictures: Pictures, spec: CardSpec): void {
  const { card, density, fighter, flipped, trail = 0 } = spec;
  const { charge, hp, name } = fighter;
  const fallen = hp <= 0;
  fillRect(context, { ...card, x: card.x + SHADOW, y: card.y + SHADOW }, COLORS.ink);
  bordered(context, card, 3, COLORS.paper);

  const inner = inset(card, 3);
  const portrait = paintPortrait(context, pictures, spec, inner);

  // The rows beside the portrait, centred as a block.
  const left = flipped ? inner.x + 12 : portrait.x + portrait.w + 12;
  const width = inner.w - density.portrait - 24;
  const chipRow = Math.ceil(density.chip * 1.45) + 4;
  const nameRow = density.below ? density.name * 1.3 : Math.max(density.name * 1.25, chipRow);
  const rows = [nameRow, density.hp, ...(charge === null ? [] : [density.charge]), ...(density.below ? [chipRow * density.chipRows] : [])];
  const gap = density.below ? 5 : 2;
  let y = inner.y + (inner.h - rows.reduce((sum, row) => sum + row, 0) - gap * (rows.length - 1)) / 2;
  const next = (height: number): Rect => {
    const row = { x: left, y, w: width, h: height };
    y += height + gap;
    return row;
  };

  const title = next(nameRow);
  letter(context, name, flipped ? left + width : left, centred(title.y + nameRow / 2, density.name), {
    size: density.name,
    weight: 700,
    color: COLORS.ink,
    align: flipped ? "right" : "left",
    maxWidth: density.below ? width : width * 0.6,
  });
  const nameWidth = Math.min(width * 0.6, widthOf(context, name, density.name, 700));

  paintHpBar(context, next(density.hp), spec, trail);
  if (charge !== null) paintCharge(context, next(density.charge), fallen ? 0 : charge, charge >= 1, flipped);

  if (fallen) return paintFallen(context, card);
  const room = density.below
    ? next(chipRow * density.chipRows)
    : { x: flipped ? left : left + nameWidth + 8, y: title.y, w: width - nameWidth - 8, h: chipRow };
  paintEffects(context, fighter, room, density, chipRow, flipped);
}

/** The team's window beside the rows, with the sticker in its pose. Returns the portrait's whole column. */
function paintPortrait(context: Context, pictures: Pictures, { density, fighter, flipped, won }: CardSpec, inner: Rect): Rect {
  const portrait = { x: flipped ? inner.x + inner.w - density.portrait : inner.x, y: inner.y, w: density.portrait, h: inner.h };
  fillRect(context, portrait, COLORS.ink);
  const window = { ...portrait, x: flipped ? portrait.x + 3 : portrait.x, w: portrait.w - 3 };
  fillRect(context, window, teamColor(fighter.teamId));
  context.save();
  trace(context, box(window.x, window.y, window.w, window.h));
  context.clip();
  context.translate(window.x + window.w / 2, window.y + window.h * 1.04);
  context.scale(flipped ? -1 : 1, 1);
  context.imageSmoothingQuality = "high";
  const art = density.portrait * density.art;
  context.drawImage(pictures(fighter.fighterId, poseOf(fighter.hp <= 0, won)).art, -art / 2, -art, art, art);
  context.restore();
  return portrait;
}

function paintHpBar(context: Context, bar: Rect, { density, fighter, flipped }: CardSpec, trail: number): void {
  const { hp, maxHp, teamId } = fighter;
  const { x: left, w: width } = bar;
  fillRect(context, bar, COLORS.ink);
  context.save();
  context.globalAlpha = 0.45;
  fillRect(context, filled(inset(bar, 3), Math.max(trail, hp / maxHp), flipped), COLORS.paper);
  context.restore();
  fillRect(context, filled(inset(bar, 3), hp / maxHp, flipped), teamColor(teamId));
  letter(context, `${Math.max(0, hp)}`, flipped ? left + 11 : left + width - 11, centred(bar.y + bar.h / 2, density.hpText), {
    size: density.hpText,
    color: COLORS.white,
    align: flipped ? "left" : "right",
    outline: 5 / density.hpText,
  });
}

function paintCharge(context: Context, meter: Rect, share: number, full: boolean, flipped: boolean): void {
  fillRect(context, meter, COLORS.ink);
  context.save();
  context.globalAlpha = full ? 1 : 0.75;
  fillRect(context, filled(inset(meter, 2), share, flipped), COLORS.marigold);
  context.restore();
}

/** Out of the match: gray and faded, as the HUD does it with a CSS filter. Not every browser has one for canvas. */
function paintFallen(context: Context, card: Rect): void {
  context.save();
  context.globalCompositeOperation = "saturation";
  fillRect(context, card, "#808080");
  context.restore();
  context.save();
  context.globalAlpha = 0.45;
  fillRect(context, { ...card, w: card.w + SHADOW, h: card.h + SHADOW }, COLORS.asphalt);
  context.restore();
}

/** Pips for what builds up and chips for what is simply on. One that does not fit is left out whole. */
function paintEffects(context: Context, { chips, stacks }: FighterStatus, room: Rect, density: Density, rowHeight: number, flipped: boolean): void {
  const size = density.chip;
  const pip = size * 0.82 + 3;
  const items = [
    ...stacks.map(({ count, max, name }) => {
      const label = widthOf(context, name, size, 700);
      const draw = (x: number, y: number) => {
        letter(context, name, x, centred(y + rowHeight / 2, size), { size, weight: 700, color: COLORS.ink });
        for (let i = 0; i < max; i++) diamond(context, x + label + 6 + pip * i + size * 0.41, y + rowHeight / 2, size * 0.62, i < count ? COLORS.marigold : COLORS.ink);
      };
      return { w: label + 6 + pip * max, draw };
    }),
    ...chips.map(({ good, name }) => {
      const w = widthOf(context, name, size, 700) + 16;
      const draw = (x: number, y: number) => {
        bordered(context, { x, y, w, h: rowHeight - 4 }, 2, good ? COLORS.marigold : COLORS.ink);
        letter(context, name, x + 8, centred(y + (rowHeight - 4) / 2, size), { size, weight: 700, color: good ? COLORS.ink : COLORS.paper });
      };
      return { w, draw };
    }),
  ].filter(({ w }) => w <= room.w);

  const rows = packRows(items, room, rowHeight);
  for (const [i, row] of rows.entries()) {
    // From the portrait's side in a row of their own, and from the far side when they share the name's.
    const fromRight = density.below === flipped;
    let x = fromRight ? room.x + room.w : room.x;
    for (const { draw, w } of row) {
      draw(fromRight ? x - w : x, room.y + i * rowHeight);
      x += fromRight ? -w - 6 : w + 6;
    }
  }
}

/** Items in order, row after row, as many rows as fit. Where the next one starts a row that does not fit, the rest are left out. */
function packRows<T extends { w: number }>(items: readonly T[], room: Rect, rowHeight: number): T[][] {
  const rows: T[][] = [];
  let used = Infinity;
  for (const item of items) {
    if (used + item.w > room.w) {
      if ((rows.length + 1) * rowHeight > room.h + 0.5) break;
      rows.push([]);
      used = 0;
    }
    rows.at(-1)!.push(item);
    used += item.w + 6;
  }
  return rows;
}

function diamond(context: Context, x: number, y: number, size: number, fill: string): void {
  const reach = size * Math.SQRT1_2;
  for (const [r, color] of [[reach, COLORS.ink], [reach - 2 * Math.SQRT2, fill]] as const) {
    trace(context, [{ x, y: y - r }, { x: x + r, y }, { x, y: y + r }, { x: x - r, y }]);
    context.fillStyle = color;
    context.fill();
  }
}

/* ─── The winner ───────────────────────────────────────────── */

const BANNER = { w: 968, h: 232, y: 560, delay: 0.7, seconds: 0.26 };

/** It waits for the last hit to land, then pops in: sliding in as in the HUD would take it out of the safe area. */
function paintBanner(context: Context, hud: HudState, pictures: Pictures, since: number): void {
  const verdict = verdictOf(hud);
  const entrance = easeOut((since - BANNER.delay) / BANNER.seconds);
  if (!verdict || entrance <= 0) return;
  const { reason, title, winners } = verdict;
  const { h, w } = BANNER;
  context.save();
  context.globalAlpha = entrance;
  context.translate(STAGE.width / 2, BANNER.y + h / 2);
  context.rotate((-3 * Math.PI) / 180);
  context.scale(0.85 + 0.15 * entrance, 0.85 + 0.15 * entrance);

  const [left, top] = [-w / 2, -h / 2];
  fillRect(context, { x: left + SHADOW, y: top + SHADOW, w, h }, COLORS.ink);
  bordered(context, { x: left, y: top, w, h }, 5, winners.length === 0 ? COLORS.paper : teamColor(winners[0]!.teamId));
  halftone(context, box(left + 5, top + 5, w - 10, h - 10), { x: 1, y: 0 }, left + w * 0.3, w / 2);

  let textLeft = left + 33;
  for (const [i, { fighterId }] of winners.entries()) {
    const x = left + 25 + i * 120;
    context.drawImage(pictures(fighterId, "win").art, x, top + h - 5 - 250, 250, 250);
    textLeft = x + 250 + 28;
  }
  const maxWidth = w / 2 - 33 - textLeft;
  const chip = { x: textLeft, y: top + 28, w: widthOf(context, reason, 34, 700) + 38, h: 56 };
  fillRect(context, chip, COLORS.ink);
  letter(context, reason, chip.x + 19, centred(chip.y + 28, 34), { size: 34, weight: 700, color: COLORS.paper });
  const size = hud.solo ? 84 : 66;
  letter(context, title, textLeft, centred(chip.y + chip.h + 60, size), { size, color: COLORS.white, maxWidth, outline: 14 / size });
  context.restore();
}
