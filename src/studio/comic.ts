import type { Vec2 } from "../core/math/vec2";
import { PIVOT, type Picture } from "../render/sticker-pose";
import { COLORS } from "../render/theme";

/**
 * The Canvas 2D craft shared by the intro and the cut-ins: flat panels in ink, halftone, outlined Thai lettering,
 * stickers with a white die-cut edge and small badges. All of it is drawn in logical stage pixels.
 */
type Context = CanvasRenderingContext2D;

export function trace(context: Context, points: readonly Vec2[]): void {
  context.beginPath();
  for (const [i, { x, y }] of points.entries()) (i === 0 ? context.moveTo(x, y) : context.lineTo(x, y));
  context.closePath();
}

/** A flat panel with an ink line around it, and a hard ink shadow if asked. */
export function panel(context: Context, points: readonly Vec2[], fill: string, line = 6, shadow = 0): void {
  context.lineJoin = "miter";
  if (shadow > 0) {
    trace(context, points.map(({ x, y }) => ({ x: x + shadow, y: y + shadow })));
    context.fillStyle = COLORS.ink;
    context.fill();
  }
  trace(context, points);
  context.fillStyle = fill;
  context.fill();
  if (line > 0) {
    context.lineWidth = line;
    context.strokeStyle = COLORS.ink;
    context.stroke();
  }
}

export const box = (x: number, y: number, w: number, h: number, lean = 0): Vec2[] => [
  { x: x + lean, y },
  { x: x + w, y },
  { x: x + w - lean, y: y + h },
  { x, y: y + h },
];

/**
 * Ink dots inside `points` that grow from nothing at `from` to full size at `to`, both measured along `axis`.
 * Printed comics shade this way, and it survives video compression where a soft gradient bands.
 */
export function halftone(context: Context, points: readonly Vec2[], axis: Vec2, from: number, to: number, gap = 26): void {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  context.save();
  trace(context, points);
  context.clip();
  context.beginPath();
  for (let row = 0, y = top + gap / 2; y < bottom + gap; row++, y += gap * 0.866) {
    for (let x = left + (row % 2 === 0 ? 0 : gap / 2); x < right + gap; x += gap) {
      const share = Math.max(0, Math.min(1, (x * axis.x + y * axis.y - from) / (to - from)));
      const radius = share * gap * 0.36;
      if (radius < 1) continue;
      context.moveTo(x + radius, y);
      context.arc(x, y, radius, 0, 2 * Math.PI);
    }
  }
  context.globalAlpha *= 0.16;
  context.fillStyle = COLORS.ink;
  context.fill();
  context.restore();
}

interface Lettering {
  size: number;
  color: string;
  weight?: 700 | 900;
  align?: CanvasTextAlign;
  /** Shrinks the type until it fits. */
  maxWidth?: number;
  /** An ink outline this share of the size wide, painted under the fill. */
  outline?: number;
}

/** One line of Thai on an alphabetic baseline. Returns the size it was set in. */
export function letter(context: Context, text: string, x: number, y: number, { align = "left", color, maxWidth, outline = 0, size, weight = 900 }: Lettering): number {
  context.font = `${weight} ${size}px Kanit`;
  const width = context.measureText(text).width + size * outline;
  const fitted = maxWidth !== undefined && width > maxWidth ? Math.floor((size * maxWidth) / width) : size;
  context.font = `${weight} ${fitted}px Kanit`;
  context.textAlign = align;
  context.textBaseline = "alphabetic";
  if (outline > 0) {
    context.lineJoin = "round";
    context.lineWidth = fitted * outline;
    context.strokeStyle = COLORS.ink;
    context.strokeText(text, x, y);
  }
  context.fillStyle = color;
  context.fillText(text, x, y);
  return fitted;
}

interface Placement {
  /** Where the character stands: its pivot in stage pixels. */
  x: number;
  y: number;
  /** Width of the whole 512 canvas. */
  size: number;
  flipped?: boolean;
  scale?: number;
}

/** A sticker standing at (x, y), with its white die-cut edge. Never in a circle or a frame. */
export function sticker(context: Context, { art, rim }: Picture, { flipped = false, scale = 1, size, x, y }: Placement): void {
  context.save();
  context.translate(x, y);
  context.scale(flipped ? -scale : scale, scale);
  context.imageSmoothingQuality = "high";
  const [left, top] = [-size * PIVOT.x, -size * PIVOT.y];
  context.drawImage(rim, left, top, size, size);
  context.drawImage(art, left, top, size, size);
  context.restore();
}

/** How far a sticker's visible art reaches past its pivot, as shares of its size. The 512 canvas keeps a 32 margin, of which the rim takes 15. */
export const STICKER_REACH = { side: 0.5 - 17 / 512, up: PIVOT.y - 17 / 512, down: 1 - PIVOT.y - 17 / 512 };

export type Glyph = "animal" | "human" | "star";

export interface Chip {
  text: string;
  fill: string;
  color: string;
  glyph?: Glyph;
}

const chipWidth = (context: Context, { glyph, text }: Chip, size: number) => {
  context.font = `700 ${size}px Kanit`;
  return context.measureText(text).width + size * (glyph ? 1.55 : 0.8);
};

/** Lays chips out in rows no wider than `width`. */
export function chipRows(context: Context, chips: readonly Chip[], size: number, width: number): Chip[][] {
  const rows: Chip[][] = [];
  let used = Infinity;
  for (const chip of chips) {
    const w = chipWidth(context, chip, size) + size * 0.3;
    if (used + w > width + size * 0.3) {
      rows.push([]);
      used = 0;
    }
    rows.at(-1)!.push(chip);
    used += w;
  }
  return rows;
}

export const chipHeight = (size: number) => Math.round(size * 1.5);

/** Where a row `total` wide starts, to sit on `x` as `align` says. */
function alignedLeft(align: "left" | "center" | "right", x: number, total: number): number {
  if (align === "left") return x;
  if (align === "right") return x - total;
  return x - total / 2;
}

/** One row of chips with its top at `y`, aligned on `x`. */
export function chipRow(context: Context, chips: readonly Chip[], x: number, y: number, size: number, align: "left" | "center" | "right"): void {
  const gap = size * 0.3;
  const widths = chips.map((chip) => chipWidth(context, chip, size));
  const total = widths.reduce((sum, w) => sum + w, 0) + gap * (chips.length - 1);
  let left = alignedLeft(align, x, total);
  const h = chipHeight(size);
  for (const [i, chip] of chips.entries()) {
    const w = widths[i]!;
    panel(context, box(left, y, w, h), chip.fill, Math.max(3, size * 0.12));
    let textX = left + size * 0.4;
    if (chip.glyph) {
      glyph(context, chip.glyph, left + size * 0.75, y + h / 2, size * 0.36, chip.color);
      textX = left + size * 1.15;
    }
    context.font = `700 ${size}px Kanit`;
    context.textAlign = "left";
    context.textBaseline = "alphabetic";
    context.fillStyle = chip.color;
    context.fillText(chip.text, textX, y + h / 2 + size * 0.36);
    left += w + gap;
  }
}

/** Tiny flat pictograms: a paw, a head and shoulders, a star. */
function glyph(context: Context, kind: Glyph, x: number, y: number, r: number, color: string): void {
  context.fillStyle = color;
  context.beginPath();
  if (kind === "animal") {
    context.ellipse(x, y + r * 0.35, r * 0.55, r * 0.45, 0, 0, 2 * Math.PI);
    for (const [dx, dy] of [[-0.62, -0.2], [-0.22, -0.62], [0.22, -0.62], [0.62, -0.2]] as const) {
      context.moveTo(x + dx * r + r * 0.2, y + dy * r);
      context.arc(x + dx * r, y + dy * r, r * 0.2, 0, 2 * Math.PI);
    }
  } else if (kind === "human") {
    context.arc(x, y - r * 0.42, r * 0.42, 0, 2 * Math.PI);
    context.moveTo(x + r * 0.85, y + r);
    context.arc(x, y + r, r * 0.85, 0, Math.PI, true);
  } else {
    for (let i = 0; i < 10; i++) {
      const [angle, reach] = [(i / 10) * 2 * Math.PI - Math.PI / 2, i % 2 === 0 ? r : r * 0.45];
      context.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
    }
  }
  context.closePath();
  context.fill();
}

/** The painted curb of a Thai street, as around the arena: ink and paper blocks along a line. */
export function curb(context: Context, from: Vec2, to: Vec2, width: number, block = 40): void {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  context.save();
  context.translate(from.x, from.y);
  context.rotate(Math.atan2(to.y - from.y, to.x - from.x));
  for (let at = 0, i = 0; at < length; at += block, i++) {
    context.fillStyle = i % 2 === 0 ? COLORS.paper : COLORS.ink;
    context.fillRect(at, -width / 2, Math.min(block, length - at), width);
  }
  context.lineWidth = 4;
  context.strokeStyle = COLORS.ink;
  context.strokeRect(0, -width / 2, length, width);
  context.restore();
}

export const easeOut = (t: number) => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;
