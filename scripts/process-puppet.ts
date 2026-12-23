/**
 * Cuts a chroma-screen sheet of loose body parts into the trimmed PNGs a paper puppet is built from (docs/asset-pipeline.md §9):
 *
 *   tsx scripts/process-puppet.ts --fighter <id> --sheet <file> --parts <csv> [--out <outDir>]
 *     [--scale <float>] [--tolerance <n>] [--min-island-ratio <float>]
 *
 * `--parts` names the parts in reading order. The sheet has to hold exactly that many, each in one piece and apart from the others.
 * Output goes to public/sprites/puppets/<id> unless `--out` says otherwise, so point it elsewhere for a dry run.
 */
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";
import {
  bounds,
  containPath,
  cropArt,
  decode,
  defaultTolerance,
  despeckle,
  despill,
  detectBackground,
  isChroma,
  islands,
  keyBackground,
  knownFighter,
  nearRemoved,
  parseNumber,
  printReport,
  type Box,
} from "./process-stickers";

const USAGE =
  "Usage: tsx scripts/process-puppet.ts --fighter <id> --sheet <file> --parts <csv> [--out <outDir>] " +
  "[--scale <float>] [--tolerance <n>] [--min-island-ratio <float>]";

export interface PuppetOptions {
  readonly fighter: string;
  readonly sheet: string;
  readonly parts: readonly string[];
  readonly out: string;
  readonly scale: number;
  readonly tolerance?: number;
  readonly minIslandRatio: number;
}

export interface PartReport {
  readonly part: string;
  /** Of the written PNG. */
  readonly width: number;
  readonly height: number;
  /** Where it was found on the sheet. */
  readonly box: Box;
}

interface Piece {
  readonly mask: Uint8Array;
  readonly box: Box;
}

export function parsePuppetCli(argv: readonly string[]): PuppetOptions {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      fighter: { type: "string" },
      sheet: { type: "string" },
      parts: { type: "string" },
      out: { type: "string" },
      scale: { type: "string" },
      tolerance: { type: "string" },
      "min-island-ratio": { type: "string" },
    },
  });
  const fighter = knownFighter(values.fighter, USAGE);
  if (values.sheet === undefined || values.parts === undefined) throw new Error(USAGE);
  return {
    fighter,
    sheet: containPath("--sheet", values.sheet),
    parts: parseParts(values.parts),
    out: containPath("--out", values.out ?? join(import.meta.dirname, "../public/sprites/puppets", fighter)),
    scale: parseNumber("--scale", values.scale ?? "0.5", 0.05, 1),
    tolerance: values.tolerance === undefined ? undefined : parseNumber("--tolerance", values.tolerance, 0, 442),
    minIslandRatio: parseNumber("--min-island-ratio", values["min-island-ratio"] ?? "0.01", 0, 1),
  };
}

/** Each name becomes a file name, so it may hold nothing a path could be made of. */
function parseParts(text: string): string[] {
  const names = text.split(",").map((name) => name.trim());
  if (new Set(names).size !== names.length || !names.every((name) => /^[a-z][a-z0-9_]*$/.test(name))) {
    throw new Error(`--parts must list different names in lower case, digits and underscores; got "${text}"`);
  }
  return names;
}

/** Left to right, top to bottom. A piece whose middle is above the bottom of a row's highest piece is in that row. */
function readingOrder(pieces: readonly Piece[]): Piece[] {
  const rows: Piece[][] = [];
  for (const piece of pieces.toSorted((a, b) => a.box.top - b.box.top)) {
    const row = rows.at(-1);
    if (row && (piece.box.top + piece.box.bottom) / 2 < row[0]!.box.bottom) row.push(piece);
    else rows.push([piece]);
  }
  return rows.flatMap((row) => row.toSorted((a, b) => a.box.left - b.box.left));
}

/** Scaled down, with every pixel either fully opaque or fully clear. Edge pixels keep their own colour: a seam must not darken. */
async function render(art: ReturnType<typeof cropArt>, scale: number) {
  const { data, info } = await sharp(art.data, { raw: { width: art.width, height: art.height, channels: 4 } })
    .resize(Math.max(1, Math.round(art.width * scale)), Math.max(1, Math.round(art.height * scale)), { fit: "fill", kernel: "lanczos3" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! >= 128) data[i + 3] = 255;
    else data.fill(0, i, i + 4);
  }
  return { data, width: info.width, height: info.height };
}

export async function processPuppet(options: PuppetOptions): Promise<PartReport[]> {
  const { minIslandRatio, out, parts, scale } = options;
  const sheet = await decode(options.sheet);
  const bg = detectBackground(sheet);
  if (!isChroma(bg)) throw new Error(`The sheet needs a chroma screen such as #FF00FF, found rgb(${bg.join(", ")})`);
  const keyed = keyBackground(sheet, bg, options.tolerance ?? defaultTolerance(bg));
  // The screen also shines through small shaded holes, such as an eyelet, that are too dark to key.
  despill(sheet, bg, (i) => keyed.mask[i] === 1);
  // The outermost pixels are half screen. Around a part that ends without an ink line they would show as a seam.
  const cleared = keyed.mask.map((kept) => 1 - kept);
  const solid = keyed.mask.map((kept, i) => (kept && !nearRemoved(cleared, sheet.width, i) ? 1 : 0));
  const { areas, label } = islands(despeckle(solid, sheet.width, minIslandRatio).mask, sheet.width);
  if (areas.length !== parts.length) throw new Error(`Found ${areas.length} parts on the sheet, but --parts names ${parts.length}`);
  const pieces = areas.map((_, id): Piece => {
    const mask = Uint8Array.from(label, (value) => (value === id ? 1 : 0));
    return { mask, box: bounds(mask, sheet.width, `part ${id + 1}`) };
  });

  await mkdir(out, { recursive: true });
  return Promise.all(
    readingOrder(pieces).map(async ({ box, mask }, k) => {
      const part = parts[k]!;
      const { data, height, width } = await render(cropArt({ box, mask, raster: sheet }), scale);
      await sharp(data, { raw: { width, height, channels: 4 } })
        .png({ compressionLevel: 9 })
        .toFile(containPath("--out", join(out, `${part}.png`)));
      return { part, width, height, box };
    }),
  );
}

export function formatPuppetReport({ fighter, out }: PuppetOptions, reports: readonly PartReport[]): string {
  const lines = reports.map(({ box, height, part, width }) => `  ${part.padEnd(16)} ${width} × ${height}  from (${box.left}, ${box.top}) to (${box.right}, ${box.bottom})`);
  return [`${fighter}: puppet parts`, ...lines, `wrote ${reports.length} parts to ${out}`].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await printReport(async () => {
    const options = parsePuppetCli(process.argv.slice(2));
    return formatPuppetReport(options, await processPuppet(options));
  });
}
