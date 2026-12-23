import sharp from "sharp";

/** Synthetic raw art for the scripts that cut it up. */
export const INK = [20, 20, 24, 255];
export const MAGENTA = [255, 0, 255, 255];
export const CREAM = [244, 240, 229, 255];
export const WHITE = [255, 255, 255, 255];
export const PINK = [244, 160, 200, 255];
export const FUR = [224, 150, 70, 255];

export type Rect = readonly [x: number, y: number, w: number, h: number];

interface Canvas {
  readonly data: Buffer;
  readonly width: number;
  readonly height: number;
}

export function canvas(width: number, height: number, colour: readonly number[]): Canvas {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(colour, i * 4);
  return { data, width, height };
}

export function fill({ data, width }: Canvas, [x, y, w, h]: Rect, colour: readonly number[]): void {
  for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) data.set(colour, (row * width + col) * 4);
}

/** A patch of `colour` inside a closed 6px ink border. Returns the patch's centre. */
export function inked(image: Canvas, [x, y, w, h]: Rect, colour: readonly number[]): [number, number] {
  fill(image, [x, y, w, h], INK);
  fill(image, [x + 6, y + 6, w - 12, h - 12], colour);
  return [x + w / 2, y + h / 2];
}

export const encode = (image: Canvas) => sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } });
