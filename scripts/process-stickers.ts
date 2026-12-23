/**
 * Turns raw fighter art into the six contract stickers of docs/asset-pipeline.md:
 *
 *   tsx scripts/process-stickers.ts --fighter <id> (--in <rawDir> | --sheet <file>) [--out <outDir>]
 *     [--sheet-map <6-csv>] [--tolerance <n>] [--outline <px>] [--min-island-ratio <float>] [--bg <hex>]
 *
 * `--in` reads `<state>.{png,jpg,jpeg,webp}` for each state. `--sheet` slices a 3 × 2 concept sheet at its empty gutters.
 * Output goes to public/sprites/fighters/<id> unless `--out` says otherwise, so point it elsewhere for a dry run.
 */
import { mkdir, readdir } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { loadGameContent } from "../src/data/index";

export const STATES = ["idle", "charge", "hit", "skill", "win", "ko"] as const;
export type State = (typeof STATES)[number];
export type Rgb = readonly [number, number, number];

const SIZE = 512;
const GROUND = 440;
/** Transparent on every side once the contour is drawn, as the placeholders keep it. */
const MARGIN = 34;
/** The most a standing pose's contour may reach below the ground line. */
const CONTOUR_BELOW = 14;
/** How far above the ground the winner's contour ends. */
const WIN_LIFT = 16;
const INK: Rgb = [20, 20, 24];
const INK_PIXEL = Uint8Array.of(...INK, 255);
/** Below this alpha a pixel is fringe and goes; at or above it, it is art and turns fully opaque. */
const MIN_ALPHA = 40;
/** How far from removed background the chroma despill reaches. */
const DESPILL_REACH = 2;
/** Share of a sticker's height whose pixels count as its feet. */
const FOOT_SHARE = 0.06;
/** Where the command line may point: the working folder, the home folder (raw art in ~/Downloads) and the temp folder. */
const PATH_ROOTS = [resolve(process.cwd()), resolve(homedir()), resolve(tmpdir())];
const DEFAULT_SHEET_MAP = "idle,win,charge,hit,skill,ko";
const USAGE =
  "Usage: tsx scripts/process-stickers.ts --fighter <id> (--in <rawDir> | --sheet <file>) [--out <outDir>] " +
  "[--sheet-map <6-csv>] [--tolerance <n>] [--outline <px>] [--min-island-ratio <float>] [--bg <hex>]";

/** RGBA pixels, and where they sit in the file they came from. */
export interface Raster {
  readonly data: Buffer;
  readonly width: number;
  readonly height: number;
  readonly x: number;
  readonly y: number;
}

export type Source = { readonly mode: "in"; readonly dir: string } | { readonly mode: "sheet"; readonly file: string };

export interface Options {
  readonly fighter: string;
  readonly source: Source;
  readonly out: string;
  readonly sheetMap: readonly State[];
  readonly tolerance?: number;
  readonly outline: number;
  readonly minIslandRatio: number;
  readonly bg?: Rgb;
}

/** An empty band found in a sheet: its first and last clean line, and the line it is cut at. */
export interface Split {
  readonly at: number;
  readonly from: number;
  readonly to: number;
  readonly clean: boolean;
}

export interface Gutters {
  readonly columns: readonly [Split, Split];
  readonly row: Split;
}

export interface PoseReport {
  readonly state: State;
  readonly margin: number;
  readonly bottom: number;
  readonly inkedRatio: number;
  readonly filled: number;
  readonly dropped: number;
  readonly chroma: boolean;
  readonly tolerance: number;
  /** Where the art's box landed on the canvas, and where it came from in the source file. */
  readonly placement: { left: number; top: number; scale: number; srcLeft: number; srcTop: number; srcRight: number; srcBottom: number };
}

export interface Report {
  readonly fighter: string;
  readonly mode: Source["mode"];
  readonly out: string;
  readonly gutters?: Gutters;
  readonly scale: number;
  readonly tightest: State;
  readonly poses: readonly PoseReport[];
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Cut {
  readonly state: State;
  readonly raster: Raster;
  readonly bg: Rgb;
}

interface Pose extends Cut {
  readonly mask: Uint8Array;
  readonly box: Box;
  readonly footX: number;
  readonly dropped: number;
  readonly chroma: boolean;
  readonly tolerance: number;
}

interface Placement {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

// ---------- CLI ----------

export function parseCli(argv: readonly string[]): Options {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      fighter: { type: "string" },
      in: { type: "string" },
      sheet: { type: "string" },
      out: { type: "string" },
      "sheet-map": { type: "string" },
      tolerance: { type: "string" },
      outline: { type: "string" },
      "min-island-ratio": { type: "string" },
      bg: { type: "string" },
    },
  });
  const fighter = knownFighter(values.fighter, USAGE);
  const outline = parseNumber("--outline", values.outline ?? "8", 0, 20);
  if (!Number.isInteger(outline)) throw new Error(`--outline must be a whole number of pixels, got "${values.outline}"`);
  return {
    fighter,
    source: pickSource(values.in, values.sheet),
    out: containPath("--out", values.out ?? join(import.meta.dirname, "../public/sprites/fighters", fighter)),
    sheetMap: parseSheetMap(values["sheet-map"] ?? DEFAULT_SHEET_MAP),
    tolerance: values.tolerance === undefined ? undefined : parseNumber("--tolerance", values.tolerance, 0, 442),
    outline,
    minIslandRatio: parseNumber("--min-island-ratio", values["min-island-ratio"] ?? "0.0015", 0, 1),
    bg: values.bg === undefined ? undefined : parseHex(values.bg),
  };
}

export function knownFighter(fighter: string | undefined, usage: string): string {
  if (!fighter) throw new Error(usage);
  if (!loadGameContent().roster.some(({ id }) => id === fighter)) throw new Error(`Unknown fighter "${fighter}": no such id in src/data/roster.`);
  return fighter;
}

/** `raw` as an absolute path. Throws if it lies outside the roots. */
export function containPath(flag: string, raw: string): string {
  if (raw.includes("\0")) throw new Error(`${flag} must not contain a NUL byte`);
  const resolved = resolve(raw);
  for (const root of PATH_ROOTS) {
    if (resolved === root) return root;
    if (resolved.startsWith(root + sep)) return resolved;
  }
  throw new Error(`${flag} must be inside the working, home or temp folder, got ${resolved}`);
}

function pickSource(dir: string | undefined, file: string | undefined): Source {
  if (dir !== undefined && file === undefined) return { mode: "in", dir: containPath("--in", dir) };
  if (file !== undefined && dir === undefined) return { mode: "sheet", file: containPath("--sheet", file) };
  throw new Error(`Pass exactly one of --in <rawDir> or --sheet <file>.\n${USAGE}`);
}

export function parseNumber(flag: string, text: string, min: number, max: number): number {
  const value = Number(text);
  if (text.trim() === "" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${flag} must be a number from ${min} to ${max}, got "${text}"`);
  }
  return value;
}

function parseHex(text: string): Rgb {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(text);
  if (!match) throw new Error(`--bg must be a hex colour such as #F4F0E5, got "${text}"`);
  const [r = 0, g = 0, b = 0] = match.slice(1, 4).map((hex) => Number.parseInt(hex, 16));
  return [r, g, b];
}

function isState(name: string): name is State {
  return (STATES as readonly string[]).includes(name);
}

function parseSheetMap(text: string): State[] {
  const names = text.split(",").map((name) => name.trim());
  const states = names.filter(isState);
  if (names.length !== STATES.length || states.length !== STATES.length || new Set(states).size !== STATES.length) {
    throw new Error(`--sheet-map must list ${STATES.join(",")} once each, in sheet reading order; got "${text}"`);
  }
  return states;
}

// ---------- Colour ----------

function hue(r: number, g: number, b: number, max: number, delta: number): number {
  if (delta === 0) return 0;
  if (max === r) return 60 * (((g - b) / delta + 6) % 6);
  if (max === g) return 60 * ((b - r) / delta + 2);
  return 60 * ((r - g) / delta + 4);
}

function hsv([r, g, b]: Rgb) {
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  return { h: hue(r, g, b, max, delta), s: max === 0 ? 0 : delta / max, v: max / 255 };
}

/** A green-screen or magenta-screen colour, as opposed to paper. Only these get pocket keying and despill. */
export function isChroma(bg: Rgb): boolean {
  const { s, v } = hsv(bg);
  return s >= 0.75 && v >= 0.65;
}

/** Chroma screens ring hard under JPEG, so they get the wider net. Paper sits next to cream art, so it gets the tight one. */
export function defaultTolerance(bg: Rgb): number {
  return isChroma(bg) ? 55 : 26;
}

function rgbAt(data: Buffer, i: number): Rgb {
  return [data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!];
}

function distance2(data: Buffer, i: number, bg: Rgb): number {
  const [dr, dg, db] = [data[i * 4]! - bg[0], data[i * 4 + 1]! - bg[1], data[i * 4 + 2]! - bg[2]];
  return dr * dr + dg * dg + db * db;
}

/** The median colour of the four corner patches. */
export function detectBackground(image: Raster): Rgb {
  const patch = Math.max(2, Math.min(16, Math.floor(Math.min(image.width, image.height) / 20)));
  const [far, low] = [image.width - patch, image.height - patch];
  const channels: number[][] = [[], [], []];
  for (const corner of [{ x: 0, y: 0 }, { x: far, y: 0 }, { x: 0, y: low }, { x: far, y: low }]) {
    for (let y = corner.y; y < corner.y + patch; y++) {
      for (let x = corner.x; x < corner.x + patch; x++) {
        rgbAt(image.data, y * image.width + x).forEach((value, c) => channels[c]?.push(value));
      }
    }
  }
  const [r = 0, g = 0, b = 0] = channels.map((values) => values.toSorted((p, q) => p - q)[Math.floor(values.length / 2)] ?? 0);
  return [r, g, b];
}

// ---------- Keying ----------

/** Every pixel reachable from the image border through `open` pixels. */
function floodFromBorder(width: number, height: number, open: (i: number) => boolean): Uint8Array {
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let tail = 0;
  const visit = (i: number) => {
    if (seen[i] || !open(i)) return;
    seen[i] = 1;
    queue[tail] = i;
    tail += 1;
  };
  for (let x = 0; x < width; x++) {
    visit(x);
    visit((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    visit(y * width);
    visit(y * width + width - 1);
  }
  for (let head = 0; head < tail; head++) {
    const i = queue[head]!;
    const x = i % width;
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < (height - 1) * width) visit(i + width);
  }
  return seen;
}

/** Whether anything `removed` lies within DESPILL_REACH. */
export function nearRemoved(removed: Uint8Array, width: number, i: number): boolean {
  const height = removed.length / width;
  const x = i % width;
  const y = (i - x) / width;
  for (let ny = Math.max(0, y - DESPILL_REACH); ny <= Math.min(height - 1, y + DESPILL_REACH); ny++) {
    for (let nx = Math.max(0, x - DESPILL_REACH); nx <= Math.min(width - 1, x + DESPILL_REACH); nx++) {
      if (removed[ny * width + nx]) return true;
    }
  }
  return false;
}

/** Pulls the screen colour's bleed out of the pixels `stained` picks: the screen's strong channels drop to its weak ones. */
export function despill({ data }: Raster, bg: Rgb, stained: (i: number) => boolean): void {
  const strong = [0, 1, 2].filter((c) => bg[c]! >= 128);
  const weak = [0, 1, 2].filter((c) => bg[c]! < 128);
  for (let i = 0; i < data.length / 4; i++) {
    if (!stained(i)) continue;
    const spill = Math.min(...strong.map((c) => data[i * 4 + c]!)) - Math.max(...weak.map((c) => data[i * 4 + c]!));
    if (spill <= 0) continue;
    for (const c of strong) data[i * 4 + c] = data[i * 4 + c]! - spill;
  }
}

/**
 * Pass 1 removes background reachable from the border. Pass 2, on chroma screens only, also removes enclosed pockets of the
 * screen colour, but only pixels that match its hue and saturation, so white and pastel art survive. Despills chroma rims in place.
 * Returns the foreground: 1 for art, 0 for background or fringe.
 */
export function keyBackground(image: Raster, bg: Rgb, tolerance: number): { mask: Uint8Array; chroma: boolean } {
  const { data, width, height } = image;
  const limit = tolerance * tolerance;
  const near = (i: number) => data[i * 4 + 3]! < MIN_ALPHA || distance2(data, i, bg) <= limit;
  const removed = floodFromBorder(width, height, near);
  const chroma = isChroma(bg);
  if (chroma) {
    const screen = hsv(bg);
    for (let i = 0; i < removed.length; i++) {
      if (removed[i] || !near(i)) continue;
      const { h, s } = hsv(rgbAt(data, i));
      const turn = Math.abs(h - screen.h);
      if (s >= 0.7 && Math.min(turn, 360 - turn) <= 12) removed[i] = 1;
    }
    despill(image, bg, (i) => !removed[i] && nearRemoved(removed, width, i));
  }
  const mask = new Uint8Array(removed.length);
  for (let i = 0; i < mask.length; i++) mask[i] = removed[i] || data[i * 4 + 3]! < MIN_ALPHA ? 0 : 1;
  return { mask, chroma };
}

interface Grid {
  readonly mask: Uint8Array;
  readonly label: Int32Array;
  readonly queue: Int32Array;
  readonly width: number;
}

/** Labels the 8-connected component at `start` and returns its area. */
function labelComponent({ mask, label, queue, width }: Grid, start: number, id: number): number {
  const height = mask.length / width;
  label[start] = id;
  queue[0] = start;
  let tail = 1;
  for (let head = 0; head < tail; head++) {
    const i = queue[head]!;
    const x = i % width;
    const y = (i - x) / width;
    for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
        const j = ny * width + nx;
        if (!mask[j] || label[j] !== -1) continue;
        label[j] = id;
        queue[tail] = j;
        tail += 1;
      }
    }
  }
  return tail;
}

/** Every 8-connected island: its number at each of its pixels (-1 off the art), and its area. */
export function islands(mask: Uint8Array, width: number): { label: Int32Array; areas: number[] } {
  const grid: Grid = { mask, label: new Int32Array(mask.length).fill(-1), queue: new Int32Array(mask.length), width };
  const areas: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] && grid.label[start] === -1) areas.push(labelComponent(grid, start, areas.length));
  }
  return { label: grid.label, areas };
}

/** Drops every island smaller than `ratio` of the largest one: specks, stray dots, detached motion lines. */
export function despeckle(mask: Uint8Array, width: number, ratio: number): { mask: Uint8Array; dropped: number } {
  const { label, areas } = islands(mask, width);
  const main = areas.reduce((most, area) => Math.max(most, area), 0);
  const keep = areas.map((area) => area >= ratio * main);
  const cleaned = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) cleaned[i] = keep[label[i]!] ? 1 : 0;
  return { mask: cleaned, dropped: keep.filter((kept) => !kept).length };
}

export function bounds(mask: Uint8Array, width: number, name: string): Box {
  const box = { left: width, top: mask.length, right: -1, bottom: -1 };
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const x = i % width;
    const y = (i - x) / width;
    box.left = Math.min(box.left, x);
    box.right = Math.max(box.right, x);
    box.top = Math.min(box.top, y);
    box.bottom = Math.max(box.bottom, y);
  }
  if (box.right < 0) throw new Error(`${name}: no art left after keying out the background. Check --bg and --tolerance.`);
  return box;
}

/** The mean x of the art in the bottom rows: where the feet are. */
function footCentre(mask: Uint8Array, width: number, box: Box): number {
  const rows = Math.max(1, Math.round((box.bottom - box.top + 1) * FOOT_SHARE));
  let [sum, count] = [0, 0];
  for (let y = box.bottom - rows + 1; y <= box.bottom; y++) {
    for (let x = box.left; x <= box.right; x++) {
      if (!mask[y * width + x]) continue;
      sum += x;
      count += 1;
    }
  }
  return sum / count;
}

function prepare(cut: Cut, options: Options): Pose {
  const tolerance = options.tolerance ?? defaultTolerance(cut.bg);
  const keyed = keyBackground(cut.raster, cut.bg, tolerance);
  const { mask, dropped } = despeckle(keyed.mask, cut.raster.width, options.minIslandRatio);
  const box = bounds(mask, cut.raster.width, cut.state);
  return { ...cut, mask, box, footX: footCentre(mask, cut.raster.width, box), dropped, chroma: keyed.chroma, tolerance };
}

// ---------- Sheet ----------

/** The longest clean run in the window around `expected`, or the exact split when the window has none. */
function findSplit(profile: Int32Array, expected: number, radius: number, length: number): Split {
  const noise = Math.floor(length * 0.002);
  const [low, high] = [Math.max(0, Math.round(expected - radius)), Math.min(profile.length - 1, Math.round(expected + radius))];
  let best: { from: number; to: number } | undefined;
  let start = -1;
  for (let i = low; i <= high + 1; i++) {
    const clean = i <= high && profile[i]! <= noise;
    if (clean && start < 0) start = i;
    if (clean || start < 0) continue;
    if (!best || i - start > best.to - best.from + 1) best = { from: start, to: i - 1 };
    start = -1;
  }
  if (!best) return { at: Math.round(expected), from: Math.round(expected), to: Math.round(expected), clean: false };
  return { ...best, at: Math.round((best.from + best.to) / 2), clean: true };
}

/** Projects the art onto both axes and cuts a 3 × 2 sheet at the empty valleys nearest its thirds and half. */
export function findGutters(sheet: Raster, bg: Rgb, tolerance: number): Gutters {
  const { data, width, height } = sheet;
  const [columns, rows] = [new Int32Array(width), new Int32Array(height)];
  const limit = tolerance * tolerance;
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3]! < MIN_ALPHA || distance2(data, i, bg) <= limit) continue;
    const [x, y] = [i % width, Math.floor(i / width)];
    columns[x] = columns[x]! + 1;
    rows[y] = rows[y]! + 1;
  }
  return {
    columns: [findSplit(columns, width / 3, width / 8, height), findSplit(columns, (2 * width) / 3, width / 8, height)],
    row: findSplit(rows, height / 2, height / 8, width),
  };
}

function cutOut(source: Raster, x: number, y: number, width: number, height: number): Raster {
  const data = Buffer.alloc(width * height * 4);
  for (let row = 0; row < height; row++) {
    const from = ((y + row) * source.width + x) * 4;
    source.data.copy(data, row * width * 4, from, from + width * 4);
  }
  return { data, width, height, x, y };
}

/** The six cells in reading order: left to right, top to bottom. */
function sliceSheet(sheet: Raster, { columns, row }: Gutters): Raster[] {
  const xs = [0, columns[0].at, columns[1].at, sheet.width];
  const ys = [0, row.at, sheet.height];
  const cells: Raster[] = [];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) cells.push(cutOut(sheet, xs[c]!, ys[r]!, xs[c + 1]! - xs[c]!, ys[r + 1]! - ys[r]!));
  }
  return cells;
}

export async function decode(file: string): Promise<Raster> {
  const { data, info } = await sharp(file).toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, x: 0, y: 0 };
}

async function findPoseFiles(dir: string): Promise<string[]> {
  const names = await readdir(dir);
  return STATES.map((state) => {
    const pattern = new RegExp(String.raw`^${state}\.(png|jpe?g|webp)$`, "i");
    const matches = names.filter((name) => pattern.test(name));
    if (matches.length === 0) throw new Error(`Missing ${state} pose in ${dir}: expected ${state}.png, .jpg, .jpeg or .webp`);
    if (matches.length > 1) throw new Error(`Ambiguous ${state} pose in ${dir}: ${matches.join(", ")}`);
    return join(dir, matches[0]!);
  });
}

async function loadCuts(options: Options): Promise<{ cuts: Cut[]; gutters?: Gutters }> {
  const { source } = options;
  if (source.mode === "in") {
    const files = await findPoseFiles(source.dir);
    const rasters = await Promise.all(files.map(decode));
    return { cuts: rasters.map((raster, k) => ({ state: STATES[k]!, raster, bg: options.bg ?? detectBackground(raster) })) };
  }
  const sheet = await decode(source.file);
  const bg = options.bg ?? detectBackground(sheet);
  const gutters = findGutters(sheet, bg, options.tolerance ?? defaultTolerance(bg));
  const cells = sliceSheet(sheet, gutters);
  const cuts = options.sheetMap.map((state, k) => ({ state, raster: cells[k]!, bg }));
  return { cuts: cuts.toSorted((a, b) => STATES.indexOf(a.state) - STATES.indexOf(b.state)), gutters };
}

// ---------- Framing ----------

/** The canvas row the art's lowest pixel lands on, so that the contour's lowest row ends where the contract wants it. */
function artBottom(state: State, outline: number): number {
  if (state === "win") return GROUND - WIN_LIFT - outline;
  return GROUND + Math.min(outline, CONTOUR_BELOW) - outline;
}

function place(pose: Pose, scale: number, outline: number): Placement {
  const inset = MARGIN + outline;
  const [boxWidth, boxHeight] = [pose.box.right - pose.box.left + 1, pose.box.bottom - pose.box.top + 1];
  const width = Math.max(1, Math.floor(boxWidth * scale));
  const height = Math.max(1, Math.floor(boxHeight * scale));
  // A fallen body goes to the middle. A standing one puts its feet under the pivot, then moves only as far as the margin makes it.
  const anchor = pose.state === "ko" ? width / 2 : ((pose.footX - pose.box.left + 0.5) * width) / boxWidth;
  const left = Math.min(SIZE - inset - width, Math.max(inset, Math.round(SIZE / 2 - anchor)));
  return { left, top: artBottom(pose.state, outline) - height + 1, width, height };
}

/** One scale for all six, or the character would change size with its mood. The contour comes out of the room first. */
function frame(poses: readonly Pose[], outline: number) {
  const inset = MARGIN + outline;
  const fits = poses.map(({ box, state }) =>
    Math.min((SIZE - 2 * inset) / (box.right - box.left + 1), (artBottom(state, outline) - inset + 1) / (box.bottom - box.top + 1)),
  );
  const scale = Math.min(...fits);
  return { scale, tightest: poses[fits.indexOf(scale)]!.state, placements: poses.map((pose) => place(pose, scale, outline)) };
}

// ---------- Rendering ----------

/** The art inside its box, with every kept pixel fully opaque and everything else fully clear. */
export function cropArt({ box, raster, mask }: Pick<Pose, "box" | "raster" | "mask">): { data: Buffer; width: number; height: number } {
  const [width, height] = [box.right - box.left + 1, box.bottom - box.top + 1];
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (box.top + y) * raster.width + box.left + x;
      if (!mask[i]) continue;
      raster.data.copy(data, (y * width + x) * 4, i * 4, i * 4 + 3);
      data[(y * width + x) * 4 + 3] = 255;
    }
  }
  return { data, width, height };
}

/** Lays the scaled art on the canvas: its soft edge is flattened onto ink, so alpha is only ever 0 or 255. */
function blit(scaled: Buffer, at: Placement): { pixels: Buffer; solid: Uint8Array } {
  const pixels = Buffer.alloc(SIZE * SIZE * 4);
  const solid = new Uint8Array(SIZE * SIZE);
  for (let k = 0; k < at.width * at.height; k++) {
    const alpha = scaled[k * 4 + 3]!;
    if (alpha < 128) continue;
    const x = k % at.width;
    const i = (at.top + (k - x) / at.width) * SIZE + at.left + x;
    solid[i] = 1;
    for (let c = 0; c < 3; c++) pixels[i * 4 + c] = Math.round((scaled[k * 4 + c]! * alpha + INK[c]! * (255 - alpha)) / 255);
    pixels[i * 4 + 3] = 255;
  }
  return { pixels, solid };
}

/** A closed ink contour around the outside only. Holes in the art stay holes. */
function drawContour(pixels: Buffer, solid: Uint8Array, radius: number): void {
  const outside = floodFromBorder(SIZE, SIZE, (i) => !solid[i]);
  const disc: number[] = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) if (dx * dx + dy * dy <= radius * radius + radius) disc.push(dy * SIZE + dx);
  }
  // The art sits at least MARGIN from every side, so no offset wraps a row.
  for (let i = 0; i < solid.length; i++) {
    if (!solid[i] || !(outside[i - 1] || outside[i + 1] || outside[i - SIZE] || outside[i + SIZE])) continue;
    for (const offset of disc) if (outside[i + offset]) pixels.set(INK_PIXEL, (i + offset) * 4);
  }
}

async function render(pose: Pose, at: Placement, outline: number): Promise<Buffer> {
  const art = cropArt(pose);
  const scaled = await sharp(art.data, { raw: { width: art.width, height: art.height, channels: 4 } })
    .resize(at.width, at.height, { fit: "fill", kernel: "lanczos3" })
    .raw()
    .toBuffer();
  const { pixels, solid } = blit(scaled, at);
  if (outline > 0) drawContour(pixels, solid, outline);
  return pixels;
}

function isEdge(pixels: Buffer, i: number): boolean {
  return [i - 1, i + 1, i - SIZE, i + SIZE].some((j) => (pixels[j * 4 + 3] ?? 0) < 250);
}

/** The same reading tests/stickers.test.ts takes: margin, lowest row, share of opaque edge in ink, share of canvas filled. */
export function scanSticker(pixels: Buffer) {
  const box = { left: SIZE, top: SIZE, right: -1, bottom: -1 };
  let [edge, inked, filled] = [0, 0, 0];
  for (let i = 0; i < SIZE * SIZE; i++) {
    const alpha = pixels[i * 4 + 3]!;
    if (alpha === 0) continue;
    filled += 1;
    const x = i % SIZE;
    const y = (i - x) / SIZE;
    [box.left, box.right, box.top, box.bottom] = [Math.min(box.left, x), Math.max(box.right, x), Math.min(box.top, y), Math.max(box.bottom, y)];
    if (alpha < 250 || !isEdge(pixels, i)) continue;
    edge += 1;
    if (Math.max(...rgbAt(pixels, i)) < 70) inked += 1;
  }
  return {
    margin: Math.min(box.left, box.top, SIZE - 1 - box.right, SIZE - 1 - box.bottom),
    bottom: box.bottom,
    inkedRatio: edge === 0 ? 0 : inked / edge,
    filled: filled / (SIZE * SIZE),
  };
}

// ---------- Pipeline ----------

export async function processStickers(options: Options): Promise<Report> {
  const { cuts, gutters } = await loadCuts(options);
  const poses = cuts.map((cut) => prepare(cut, options));
  const { scale, tightest, placements } = frame(poses, options.outline);
  await mkdir(options.out, { recursive: true });
  const reports = await Promise.all(
    poses.map(async (pose, k): Promise<PoseReport> => {
      const at = placements[k]!;
      const pixels = await render(pose, at, options.outline);
      await sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 4 } })
        .png({ compressionLevel: 9 })
        .toFile(join(options.out, `${pose.state}.png`));
      const { box, raster } = pose;
      return {
        state: pose.state,
        ...scanSticker(pixels),
        dropped: pose.dropped,
        chroma: pose.chroma,
        tolerance: pose.tolerance,
        placement: {
          left: at.left,
          top: at.top,
          scale: at.width / (box.right - box.left + 1),
          srcLeft: raster.x + box.left,
          srcTop: raster.y + box.top,
          srcRight: raster.x + box.right,
          srcBottom: raster.y + box.bottom,
        },
      };
    }),
  );
  return { fighter: options.fighter, mode: options.source.mode, out: options.out, gutters, scale, tightest, poses: reports };
}

function describeSplit(axis: string, split: Split): string {
  return split.clean ? `${axis} ${split.from}..${split.to} → ${split.at}` : `${axis} ${split.at} (no clean gutter: exact split)`;
}

export function formatReport(report: Report): string {
  const { gutters } = report;
  const cuts = gutters ? `, gutters ${[...gutters.columns.map((split) => describeSplit("x", split)), describeSplit("y", gutters.row)].join(", ")}` : "";
  const idle = report.poses.find(({ state }) => state === "idle");
  const lines = [
    `${report.fighter}: ${report.mode} mode${cuts}`,
    `shared scale ${(report.scale * 100).toFixed(1)}%, limited by ${report.tightest}; idle fills ${((idle?.filled ?? 0) * 100).toFixed(1)}% of the canvas`,
    ...report.poses.map(
      (pose) =>
        `  ${pose.state.padEnd(6)} margin ${pose.margin}  bottom ${pose.bottom}  inked/edge ${pose.inkedRatio.toFixed(3)}  ` +
        `islands dropped ${pose.dropped}  tolerance ${pose.tolerance}  chroma ${pose.chroma ? "on" : "off"}`,
    ),
    `wrote ${report.poses.length} stickers to ${report.out}`,
  ];
  return lines.join("\n");
}

/** Prints what `run` has to say, or its error and exit code 1. */
export async function printReport(run: () => Promise<string>): Promise<void> {
  try {
    console.log(await run());
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await printReport(async () => formatReport(await processStickers(parseCli(process.argv.slice(2)))));
}
