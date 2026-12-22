import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseCli, processStickers, STATES, type PoseReport, type Report, type State } from "../scripts/process-stickers";

/** Synthetic art in a temp folder. Nothing here reads or writes public/sprites. */
const FIGHTER = "temple_dog";
const SIZE = 512;
const INK = [20, 20, 24, 255];
const MAGENTA = [255, 0, 255, 255];
const CREAM = [244, 240, 229, 255];
const WHITE = [255, 255, 255, 255];
const PINK = [244, 160, 200, 255];
const FUR = [224, 150, 70, 255];

type Rect = readonly [x: number, y: number, w: number, h: number];

interface Canvas {
  readonly data: Buffer;
  readonly width: number;
  readonly height: number;
}

function canvas(width: number, height: number, colour: readonly number[]): Canvas {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(colour, i * 4);
  return { data, width, height };
}

function fill({ data, width }: Canvas, [x, y, w, h]: Rect, colour: readonly number[]): void {
  for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) data.set(colour, (row * width + col) * 4);
}

/** A patch of `colour` inside a closed 6px ink border. Returns the patch's centre. */
function inked(image: Canvas, [x, y, w, h]: Rect, colour: readonly number[]): [number, number] {
  fill(image, [x, y, w, h], INK);
  fill(image, [x + 6, y + 6, w - 12, h - 12], colour);
  return [x + w / 2, y + h / 2];
}

const encode = (image: Canvas) => sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } });

/** Reads a written sticker and checks every rule of tests/stickers.test.ts, plus that alpha is only ever 0 or 255. */
async function expectContract(file: string, state: State): Promise<Buffer> {
  const image = sharp(file);
  expect(await image.metadata(), state).toMatchObject({ format: "png", width: SIZE, height: SIZE, channels: 4, depth: "uchar" });
  const pixels = await image.raw().toBuffer();
  const alphaAt = (i: number) => pixels[i * 4 + 3] ?? 0;
  let [left, right, top, bottom] = [SIZE, -1, SIZE, -1];
  let [edge, dark, haze] = [0, 0, 0];
  for (let i = 0; i < SIZE * SIZE; i++) {
    const alpha = alphaAt(i);
    if (alpha > 0 && alpha < 255) haze += 1;
    if (alpha === 0) continue;
    [left, right] = [Math.min(left, i % SIZE), Math.max(right, i % SIZE)];
    [top, bottom] = [Math.min(top, Math.floor(i / SIZE)), Math.max(bottom, Math.floor(i / SIZE))];
    if (alpha < 250 || [i - 1, i + 1, i - SIZE, i + SIZE].every((j) => alphaAt(j) >= 250)) continue;
    edge += 1;
    if (Math.max(pixels[i * 4]!, pixels[i * 4 + 1]!, pixels[i * 4 + 2]!) < 70) dark += 1;
  }
  expect(Math.min(left, top, SIZE - 1 - right, SIZE - 1 - bottom), `${state} margin`).toBeGreaterThanOrEqual(32);
  expect(bottom, `${state} ground line`).toBeLessThan(470);
  if (state !== "win") expect(bottom, `${state} ground line`).toBeGreaterThan(420);
  expect(dark / edge, `${state} ink outline`).toBeGreaterThan(0.9);
  expect(haze, `${state} half-transparent pixels`).toBe(0);
  return pixels;
}

/** Where a source pixel landed on the sticker canvas. */
function landed(pose: PoseReport, [x, y]: readonly [number, number]): number {
  const { left, top, scale, srcLeft, srcTop } = pose.placement;
  return Math.round(top + (y - srcTop) * scale) * SIZE + Math.round(left + (x - srcLeft) * scale);
}

function pose(report: Report, state: State): PoseReport {
  const found = report.poses.find((entry) => entry.state === state);
  if (!found) throw new Error(`no ${state} in the report`);
  return found;
}

let root = "";
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "tambonfight-stickers-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("six poses on a magenta screen", () => {
  /** Each body differs, so the six stickers differ. */
  const BODIES: Record<State, Rect> = {
    idle: [60, 60, 240, 220],
    charge: [70, 80, 230, 200],
    hit: [50, 70, 250, 210],
    skill: [60, 50, 260, 230],
    win: [80, 40, 200, 200],
    ko: [30, 170, 300, 110],
  };
  const marks = new Map<State, { pocket: [number, number]; bowl: [number, number]; pink: [number, number]; haze?: [number, number] }>();
  let report: Report;

  beforeAll(async () => {
    const dir = join(root, "raw-magenta");
    await mkdir(dir);
    for (const state of STATES) {
      const image = canvas(360, 320, MAGENTA);
      const [x, y, w, h] = BODIES[state];
      inked(image, [x, y, w, h], FUR);
      const bowl = inked(image, [x + 20, y + 20, 70, 50], WHITE);
      const pocket = inked(image, [x + w - 90, y + 20, 60, 50], MAGENTA);
      fill(image, [x + 110, y + h - 60, 50, 30], PINK);
      const pink: [number, number] = [x + 135, y + h - 45];
      if (state === "charge") fill(image, [12, 150, 4, 4], INK);
      if (state === "idle") {
        // PNG keeps alpha, so this pose carries the half-transparent haze a JPEG cannot.
        fill(image, [x + 110, y + 90, 40, 30], [FUR[0]!, FUR[1]!, FUR[2]!, 120]);
        marks.set(state, { pocket, bowl, pink, haze: [x + 130, y + 105] });
        await encode(image).png().toFile(join(dir, "idle.png"));
        continue;
      }
      marks.set(state, { pocket, bowl, pink });
      await encode(image).jpeg({ quality: 88 }).toFile(join(dir, `${state}.jpg`));
    }
    report = await processStickers(parseCli(["--fighter", FIGHTER, "--in", dir, "--out", join(root, "out-magenta")]));
  });

  it("keys the chroma screen, its enclosed pockets and the stray speck, and nothing else", async () => {
    const pictures = new Set<string>();
    for (const state of STATES) {
      const pixels = await expectContract(join(root, "out-magenta", `${state}.png`), state);
      pictures.add(pixels.toString("base64"));
      const entry = pose(report, state);
      const mark = marks.get(state)!;
      expect(entry.chroma, state).toBe(true);
      expect(entry.tolerance, state).toBe(55);
      expect(pixels[landed(entry, mark.pocket) * 4 + 3], `${state} enclosed magenta pocket`).toBe(0);
      const bowl = landed(entry, mark.bowl) * 4;
      expect([...pixels.subarray(bowl, bowl + 4)].every((value) => value > 230), `${state} white bowl`).toBe(true);
      const pink = landed(entry, mark.pink) * 4;
      expect(pixels[pink + 3], `${state} pink accent`).toBe(255);
      expect(pixels[pink + 1], `${state} pink accent stays pink`).toBeGreaterThan(120);
      if (mark.haze) expect(pixels[landed(entry, mark.haze) * 4 + 3], "idle haze").toBe(255);
    }
    expect(pictures.size).toBe(STATES.length);
    expect(pose(report, "charge").dropped).toBeGreaterThanOrEqual(1);
    expect(pose(report, "charge").placement.srcLeft).toBeGreaterThanOrEqual(BODIES.charge[0] - 2);
  });

  it("puts all six at one scale, standing poses on the ground and the fallen one in the middle", () => {
    expect(report.mode).toBe("in");
    for (const entry of report.poses) expect(entry.placement.scale).toBeCloseTo(report.scale, 1);
    expect(report.tightest).toBe("ko");
    for (const state of STATES.filter((name) => name !== "win")) expect(pose(report, state).bottom, state).toBe(448);
    expect(pose(report, "win").bottom).toBeLessThan(440);
    const ko = pose(report, "ko");
    const width = (ko.placement.srcRight - ko.placement.srcLeft + 1) * ko.placement.scale;
    expect(Math.abs(ko.placement.left + width / 2 - SIZE / 2)).toBeLessThanOrEqual(1);
  });
});

describe("a 3 × 2 concept sheet on cream paper", () => {
  /** Columns and rows of art. The gutters sit far from the thirds and the half, so a naive cut would slice through figures. */
  const COLUMNS = [
    [20, 318],
    [345, 840],
    [880, 1180],
  ] as const;
  const ROWS = [
    [60, 360],
    [430, 680],
  ] as const;
  /** The default sheet map: reading order to engine state. */
  const ORDER: readonly State[] = ["idle", "win", "charge", "hit", "skill", "ko"];
  const bowls = new Map<State, [number, number]>();
  const figures = new Map<State, Rect>();
  let report: Report;

  beforeAll(async () => {
    const sheet = canvas(1200, 700, CREAM);
    ROWS.forEach(([top, bottom], r) =>
      COLUMNS.forEach(([left, right], c) => {
        const state = ORDER[r * 3 + c]!;
        const body: Rect = [left, top, right - left + 1, bottom - top + 1];
        figures.set(state, body);
        inked(sheet, body, FUR);
        bowls.set(state, inked(sheet, [left + 20, top + 20, 80, 60], CREAM));
        // Two detached pencil motion lines above the figure, each about 0.1–0.25% of its area.
        fill(sheet, [left + 20, top - 25, 60, 3], INK);
        fill(sheet, [left + 120, top - 25, 60, 3], INK);
      }),
    );
    const file = join(root, "sheet.jpg");
    await encode(sheet).jpeg({ quality: 88 }).toFile(file);
    report = await processStickers(
      parseCli(["--fighter", FIGHTER, "--sheet", file, "--out", join(root, "out-sheet"), "--min-island-ratio", "0.01"]),
    );
  });

  it("cuts at the empty gutters, not at the thirds", () => {
    const gutters = report.gutters!;
    expect(report.mode).toBe("sheet");
    expect(gutters.columns.every(({ clean }) => clean) && gutters.row.clean).toBe(true);
    expect(gutters.columns[0].at).toBeGreaterThan(COLUMNS[0][1]);
    expect(gutters.columns[0].at).toBeLessThan(COLUMNS[1][0]);
    expect(gutters.columns[1].at).toBeGreaterThan(COLUMNS[1][1]);
    expect(gutters.columns[1].at).toBeLessThan(COLUMNS[2][0]);
    expect(gutters.row.at).toBeGreaterThan(ROWS[0][1]);
    expect(gutters.row.at).toBeLessThan(ROWS[1][0] - 25);
  });

  it("keeps every figure whole and its cream bowl opaque, and drops the motion lines", async () => {
    const pictures = new Set<string>();
    for (const state of STATES) {
      const pixels = await expectContract(join(root, "out-sheet", `${state}.png`), state);
      pictures.add(pixels.toString("base64"));
      const entry = pose(report, state);
      const [x, y, w, h] = figures.get(state)!;
      const { srcLeft, srcTop, srcRight, srcBottom } = entry.placement;
      // The art box is the figure itself: nothing clipped by the cut, nothing added by a motion line above it.
      const expected = [x, y, x + w - 1, y + h - 1];
      const drift = [srcLeft, srcTop, srcRight, srcBottom].map((value, k) => Math.abs(value - expected[k]!));
      expect(Math.max(...drift), `${state} art box`).toBeLessThanOrEqual(2);
      expect(entry.chroma, `${state} pocket keying stays off on paper`).toBe(false);
      expect(entry.tolerance).toBe(26);
      expect(entry.dropped, `${state} motion lines`).toBeGreaterThanOrEqual(2);
      const bowl = landed(entry, bowls.get(state)!) * 4;
      expect(pixels[bowl + 3], `${state} cream bowl`).toBe(255);
      expect(pixels[bowl], `${state} cream bowl stays cream`).toBeGreaterThan(225);
    }
    expect(pictures.size).toBe(STATES.length);
  });
});

describe("bad input", () => {
  it("rejects an unknown fighter, a bad sheet map and a double source", () => {
    expect(() => parseCli(["--fighter", "nobody", "--in", root])).toThrow(/Unknown fighter "nobody"/);
    expect(() => parseCli(["--fighter", FIGHTER, "--sheet", "s.jpg", "--sheet-map", "idle,idle,charge,hit,skill,ko"])).toThrow(/--sheet-map/);
    expect(() => parseCli(["--fighter", FIGHTER, "--sheet", "s.jpg", "--sheet-map", "idle,win,charge"])).toThrow(/--sheet-map/);
    expect(() => parseCli(["--fighter", FIGHTER, "--in", root, "--sheet", "s.jpg"])).toThrow(/exactly one/);
    expect(() => parseCli(["--fighter", FIGHTER, "--in", root, "--outline", "21"])).toThrow(/--outline/);
  });

  /** A command line whose path under test sits behind `flag`. `--out` still needs a source. */
  const withPath = (flag: string, path: string) =>
    parseCli(["--fighter", FIGHTER, ...(flag === "--out" ? ["--in", root] : []), flag, path]);

  describe.each(["--in", "--sheet", "--out"])("%s path containment", (flag) => {
    it("rejects a NUL byte", () => {
      expect(() => withPath(flag, join(root, "art\0.png"))).toThrow(`${flag} must not contain a NUL byte`);
    });

    it.each([
      ["an absolute path", "/etc/passwd"],
      ["a traversal out of the home folder", `${homedir()}${"/..".repeat(20)}/etc/passwd`],
      ["a sibling that shares the home folder's prefix", `${homedir()}-other/art`],
    ])("rejects %s outside every root", (_name, path) => {
      expect(() => withPath(flag, path)).toThrow(`${flag} must be inside`);
      expect(() => withPath(flag, path)).toThrow(resolve(path));
    });

    it.each([
      ["the temp folder", tmpdir()],
      ["the working folder", process.cwd()],
      ["the home folder", homedir()],
    ])("accepts %s and paths under it", (_name, base) => {
      for (const path of [base, join(base, "art", "raw")]) {
        const { source, out } = withPath(flag, path);
        const sourcePath = source.mode === "in" ? source.dir : source.file;
        expect(flag === "--out" ? out : sourcePath).toBe(resolve(path));
      }
    });
  });

  it("keeps the default output in the fighter's own sprite folder", () => {
    expect(parseCli(["--fighter", FIGHTER, "--in", root]).out).toBe(resolve("public/sprites/fighters", FIGHTER));
  });

  it("rejects a missing or ambiguous pose file", async () => {
    const dir = join(root, "raw-incomplete");
    await mkdir(dir);
    const tile = encode(canvas(64, 64, MAGENTA)).png();
    for (const state of STATES.filter((name) => name !== "ko")) await tile.clone().toFile(join(dir, `${state}.png`));
    const run = () => processStickers(parseCli(["--fighter", FIGHTER, "--in", dir, "--out", join(root, "out-incomplete")]));
    await expect(run()).rejects.toThrow(/Missing ko pose/);
    await tile.clone().toFile(join(dir, "ko.png"));
    await tile.clone().jpeg().toFile(join(dir, "idle.jpg"));
    await expect(run()).rejects.toThrow(/Ambiguous idle pose/);
  });
});
