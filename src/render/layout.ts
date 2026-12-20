import type { Vec2 } from "../core/math/vec2";

/** The logical stage. Everything is laid out in these pixels and scaled as one to whatever the screen offers. */
export const STAGE = { width: 1080, height: 1920 } as const;

/** What TikTok puts on top of a clip (docs/05 §4). */
export const SAFE = { top: 130, bottom: 1540, left: 40, right: 1040, railX: 930, railY: STAGE.height * 0.44 } as const;

/** Where the arena goes: under the fighter cards, above the caption area. */
const ARENA_BOX = { x: 40, y: 422, size: 1000 } as const;

export interface WorldView {
  /** Stage pixels per world unit. */
  unit: number;
  /** Stage position of the arena centre, which is (0, 0) in the world. */
  x: number;
  y: number;
}

export function worldView({ halfW, halfH }: { halfW: number; halfH: number }): WorldView {
  const unit = ARENA_BOX.size / (2 * Math.max(halfW, halfH));
  return { unit, x: ARENA_BOX.x + ARENA_BOX.size / 2, y: ARENA_BOX.y + ARENA_BOX.size / 2 };
}

export const toStage = ({ unit, x, y }: WorldView, at: Vec2): Vec2 => ({ x: x + at.x * unit, y: y + at.y * unit });

/** The fighter cards end here, and text in the arena stays below them. */
const CARDS_BOTTOM = 406;

/** Move a box of text, given by its centre and half size, to the nearest place neither the cards nor TikTok cover. */
export function keepSafe({ x, y }: Vec2, halfW: number, halfH: number): Vec2 {
  const safeY = Math.min(SAFE.bottom - halfH, Math.max(CARDS_BOTTOM + halfH, y));
  const right = safeY + halfH > SAFE.railY ? SAFE.railX : SAFE.right;
  return { x: Math.max(SAFE.left + halfW, Math.min(right - halfW, x)), y: safeY };
}
