import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatPuppetReport, parsePuppetCli, processPuppet, type PartReport } from "../scripts/process-puppet";
import { describePathContainment } from "./fixtures/path-containment";
import { canvas, encode, fill, FUR, INK, inked, MAGENTA, PINK, WHITE } from "./fixtures/raw-art";

const FIGHTER = "temple_dog";

async function pixelsOf(file: string) {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  expect(info.channels).toBe(4);
  const at = (x: number, y: number) => [...data.subarray((Math.round(y) * info.width + Math.round(x)) * 4).subarray(0, 4)];
  return { data, width: info.width, height: info.height, at };
}

/** How many pixels are see-through but not clear, and how many still carry the magenta of the screen. */
function flaws(data: Buffer) {
  let [haze, spill] = [0, 0];
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, alpha] = data.subarray(i, i + 4);
    if (alpha! > 0 && alpha! < 255) haze += 1;
    if (alpha! > 0 && Math.min(r!, b!) - g! > 12) spill += 1;
  }
  return { haze, spill };
}

let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "tambonfight-puppet-"));
});
afterAll(() => rm(root, { recursive: true }));

describe("cutting a sheet of parts", () => {
  const NAMES = ["body", "tail", "bowl", "leg", "paw"];
  let sheet: string;
  let reports: PartReport[];
  const cli = (...more: string[]) => parsePuppetCli(["--fighter", FIGHTER, "--sheet", sheet, "--out", join(root, "out"), "--scale", "1", ...more]);

  beforeAll(async () => {
    sheet = join(root, "sheet.jpg");
    const image = canvas(900, 600, MAGENTA);
    // Two rows. The second part of the first row starts higher than the first one, and the third hangs lower.
    inked(image, [40, 60, 200, 160], FUR);
    inked(image, [300, 30, 90, 120], FUR);
    inked(image, [480, 50, 240, 190], WHITE);
    fill(image, [500, 70, 40, 40], PINK);
    // The loop of a chin strap: screen on all sides of which there is ink.
    inked(image, [560, 120, 100, 90], MAGENTA);
    inked(image, [100, 330, 80, 200], FUR);
    inked(image, [400, 360, 120, 120], FUR);
    // Dust, which is no part.
    fill(image, [800, 500, 5, 5], INK);
    await encode(image).jpeg({ quality: 92 }).toFile(sheet);
    reports = await processPuppet(cli("--parts", NAMES.join(",")));
  });

  it("names the parts in reading order and trims each to its own art", () => {
    expect(reports.map(({ part }) => part)).toEqual(NAMES);
    const corners = [[40, 60], [300, 30], [480, 50], [100, 330], [400, 360]];
    for (const [k, { box, height, width }] of reports.entries()) {
      expect(Math.abs(box.left - corners[k]![0]!) + Math.abs(box.top - corners[k]![1]!)).toBeLessThanOrEqual(8);
      expect([width, height]).toEqual([box.right - box.left + 1, box.bottom - box.top + 1]);
    }
    expect(formatPuppetReport(cli("--parts", NAMES.join(",")), reports)).toContain("wrote 5 parts");
  });

  it("leaves no haze and no screen colour in any part, up to its edge", async () => {
    expect(new Set(await readdir(join(root, "out")))).toEqual(new Set(NAMES.map((name) => `${name}.png`)));
    for (const { part } of reports) {
      const { data, height, width } = await pixelsOf(join(root, "out", `${part}.png`));
      expect(flaws(data), part).toEqual({ haze: 0, spill: 0 });
      const alphas = Array.from({ length: width * height }, (_, i) => data[i * 4 + 3]!);
      const edges = [alphas.slice(0, width), alphas.slice(-width), alphas.filter((_, i) => i % width === 0), alphas.filter((_, i) => i % width === width - 1)];
      for (const edge of edges) expect(Math.max(...edge), `${part} is trimmed`).toBe(255);
    }
  });

  it("clears the pocket inside a strap and keeps the white and pink around it solid", async () => {
    const { at } = await pixelsOf(join(root, "out", "bowl.png"));
    const { box } = reports[2]!;
    const on = (x: number, y: number) => at(x - box.left, y - box.top);
    expect(on(610, 165)).toEqual([0, 0, 0, 0]);
    expect(on(580, 140)[3]).toBe(0);
    for (const [x, y] of [[495, 220], [700, 80], [610, 225], [620, 100]] as const) {
      expect(on(x, y)[3]).toBe(255);
      expect(Math.min(...on(x, y))).toBeGreaterThan(240);
    }
    expect(on(520, 90)[3]).toBe(255);
  });

  it("scales the parts down without softening them", async () => {
    const out = join(root, "small");
    const small = await processPuppet({ ...cli("--parts", NAMES.join(",")), out, scale: 0.5 });
    for (const [k, { height, part, width }] of small.entries()) {
      expect([width, height]).toEqual([Math.round(reports[k]!.width / 2), Math.round(reports[k]!.height / 2)]);
      expect(flaws((await pixelsOf(join(out, `${part}.png`))).data).haze).toBe(0);
    }
  });

  it("refuses a sheet with more or fewer parts than names, and one without a chroma screen", async () => {
    await expect(processPuppet(cli("--parts", "body,tail"))).rejects.toThrow("Found 5 parts on the sheet, but --parts names 2");
    const paper = join(root, "paper.png");
    await encode(canvas(64, 64, WHITE)).png().toFile(paper);
    await expect(processPuppet({ ...cli("--parts", "body"), sheet: paper })).rejects.toThrow(/chroma screen/);
  });
});

describe("the parts of the shipped puppet", () => {
  const FOLDER = `public/sprites/puppets/${FIGHTER}`;

  it("carry no haze and no screen colour", async () => {
    for (const file of await readdir(FOLDER)) expect(flaws((await pixelsOf(join(FOLDER, file))).data), file).toEqual({ haze: 0, spill: 0 });
  });

  it("include a bowl that is open inside its strap and solid everywhere else", async () => {
    const { at } = await pixelsOf(join(FOLDER, "bowl_helmet.png"));
    for (const [x, y] of [[130, 190], [140, 210], [155, 175], [120, 175]] as const) expect(at(x, y), `strap ${x},${y}`).toEqual([0, 0, 0, 0]);
    // Every pixel of a box around the flower decal: enamel, petals and leaves.
    for (let y = 40; y <= 90; y++) for (let x = 60; x <= 155; x++) expect(at(x, y)[3], `enamel ${x},${y}`).toBe(255);
    expect(Math.min(...at(90, 67)), "white heart of the flower").toBeGreaterThan(230);
    const [r, g] = at(90, 50);
    expect(r! - g!, "red petal").toBeGreaterThan(100);
  });
});

describe("the command line", () => {
  const args = (...more: string[]) => ["--fighter", FIGHTER, ...more];

  it("rejects an unknown fighter, missing arguments and part names that could leave the folder", () => {
    expect(() => parsePuppetCli(["--fighter", "nobody", "--sheet", "s.jpg", "--parts", "body"])).toThrow(/Unknown fighter "nobody"/);
    expect(() => parsePuppetCli(args("--sheet", "s.jpg"))).toThrow(/Usage/);
    expect(() => parsePuppetCli(args("--parts", "body"))).toThrow(/Usage/);
    for (const parts of ["body,body", "../body", "body,", "a/b", "Body", "body\0"]) {
      expect(() => parsePuppetCli(args("--sheet", "s.jpg", "--parts", parts)), parts).toThrow(/--parts/);
    }
    expect(() => parsePuppetCli(args("--sheet", "s.jpg", "--parts", "body", "--scale", "3"))).toThrow(/--scale/);
  });

  it("keeps the default output in the fighter's own puppet folder", () => {
    expect(parsePuppetCli(args("--sheet", "s.jpg", "--parts", "body")).out).toBe(resolve("public/sprites/puppets", FIGHTER));
  });

  describePathContainment("--sheet", (path) => parsePuppetCli(args("--parts", "body", "--sheet", path)).sheet);
  describePathContainment("--out", (path) => parsePuppetCli(args("--parts", "body", "--sheet", "s.jpg", "--out", path)).out);
});
