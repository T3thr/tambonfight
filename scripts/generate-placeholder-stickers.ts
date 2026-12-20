/**
 * Draws the 48 placeholder stickers: `npm run stickers`. They follow the contract in docs/asset-pipeline.md.
 * The art pack replaces the PNG files one for one, so do not run this again once it has landed.
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { STICKERS } from "./stickers/fighters";
import { compose, PIVOT, SIZE, STATES, svg, type State } from "./stickers/parts";

const ROOT = join(import.meta.dirname, "../public/sprites/fighters");
/** Transparent on every side, so that the white pop around a sticker has somewhere to go. */
const MARGIN = 34;
/** How far a pose may be pushed sideways to stay on the canvas before the whole character has to shrink. */
const MAX_SHIFT = 40;

/** What a standing character's outline adds under its feet. */
const CONTOUR_BELOW = 14;

/** How far the drawing reaches from the pivot: left, right, up and down. */
async function reach(body: string) {
  const around = 256;
  const { data, info } = await sharp(svg(body, [-around, -around, SIZE + 2 * around])).raw().toBuffer({ resolveWithObject: true });
  let [left, right, top, bottom] = [info.width, 0, info.height, 0];
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * info.channels + 3]! === 0) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  }
  const [px, py] = [PIVOT.x + around, PIVOT.y + around];
  return { left: px - left, right: right - px, up: py - top, down: bottom - py };
}

for (const [id, draw] of Object.entries(STICKERS)) {
  const side = SIZE / 2 - MARGIN;
  const poses = await Promise.all(
    STATES.map(async (state: State) => {
      const body = compose(state, draw(state));
      const { down, left, right, up } = await reach(body);
      const centred = (left - right) / 2;
      // A fallen body goes to the middle. The others move sideways only as far as they must.
      const dx = state === "ko" ? centred : Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, Math.min(0, side - right) + Math.max(0, left - side)));
      // Leaning swings one foot below the ground, so every pose is set back down on it. Only a winner is in the air.
      const dy = state === "win" ? 0 : CONTOUR_BELOW - down;
      const room = [side, side, PIVOT.y - MARGIN, SIZE - MARGIN - PIVOT.y];
      // A character in the air reaches less than nothing below the pivot.
      const reaches = [left - dx, right + dx, up - dy, down + dy].map((length) => Math.max(1, length));
      return { state, body, dx, dy, fit: Math.min(1, ...room.map((space, i) => space / reaches[i]!)) };
    }),
  );
  // One scale for all six, or the character would change size with its mood.
  const scale = Math.min(...poses.map(({ fit }) => fit));
  await mkdir(join(ROOT, id), { recursive: true });
  for (const { body, dx, dy, state } of poses) {
    const placed = `<g transform="translate(${PIVOT.x} ${PIVOT.y}) scale(${scale}) translate(${dx - PIVOT.x} ${dy - PIVOT.y})">${body}</g>`;
    await sharp(svg(placed)).png({ compressionLevel: 9, effort: 10 }).toFile(join(ROOT, id, `${state}.png`));
  }
  const tightest = poses.find(({ fit }) => fit === scale);
  console.log(`${id}: ${STATES.length} stickers at ${Math.round(scale * 100)}%, limited by ${tightest?.state}`);
}
