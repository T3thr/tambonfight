import { readdirSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { loadGameContent } from "../src/data/index";
import { puppetOf } from "../src/data/puppets/index";

/** The contract in docs/asset-pipeline.md. Placeholders and the final art pack have to pass the same checks. */
const ROOT = "public/sprites/fighters";
const STATES = ["idle", "charge", "hit", "skill", "win", "ko"];
const SIZE = 512;
const MARGIN = 32;
const GROUND = 440;

const { roster } = loadGameContent();

/** Folders list their files in no set order. */
const sorted = (names: readonly string[]) => names.toSorted((a, b) => a.localeCompare(b));

/** The box around every pixel with any alpha, and how many opaque outline pixels there are and how many of them are dark ink. */
function scanSticker(pixels: Buffer) {
  const alpha = (x: number, y: number) => pixels[(y * SIZE + x) * 4 + 3]!;
  const box = { left: SIZE, right: 0, top: SIZE, bottom: 0 };
  let [edge, inked] = [0, 0];
  for (let y = 1; y < SIZE - 1; y++) {
    for (let x = 1; x < SIZE - 1; x++) {
      if (alpha(x, y) === 0) continue;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
      if (alpha(x, y) < 250 || ![alpha(x - 1, y), alpha(x + 1, y), alpha(x, y - 1), alpha(x, y + 1)].some((a) => a < 250)) continue;
      edge += 1;
      const [r, g, b] = pixels.subarray((y * SIZE + x) * 4);
      if (Math.max(r!, g!, b!) < 70) inked += 1;
    }
  }
  return { box, edge, inked };
}

it("has a folder for every fighter, with the six states and nothing else", () => {
  expect(sorted(readdirSync(ROOT).filter((name) => !name.startsWith(".")))).toEqual(sorted(roster.map(({ id }) => id)));
  for (const { id } of roster) {
    expect(sorted(readdirSync(`${ROOT}/${id}`))).toEqual(sorted(STATES.map((state) => `${state}.png`)));
  }
});

it("has every part of every puppet, and no part that no puppet uses", () => {
  const puppets = "public/sprites/puppets";
  const rigs = roster.flatMap(({ id }) => puppetOf(id) ?? []);
  expect(sorted(readdirSync(puppets).filter((name) => !name.startsWith(".")))).toEqual(sorted(rigs.map(({ id }) => id)));
  for (const { id, parts } of rigs) {
    expect(sorted(readdirSync(`${puppets}/${id}`))).toEqual(sorted(Object.keys(parts).map((part) => `${part}.png`)));
  }
});

describe.each(roster.map(({ id }) => id))("%s", (id) => {
  it("follows the sticker contract in every state", async () => {
    const pictures = new Set<string>();
    for (const state of STATES) {
      const image = sharp(`${ROOT}/${id}/${state}.png`);
      expect(await image.metadata(), state).toMatchObject({ format: "png", width: SIZE, height: SIZE, channels: 4, depth: "uchar" });
      const pixels = await image.raw().toBuffer();
      pictures.add(pixels.toString("base64"));

      const { box, edge, inked } = scanSticker(pixels);
      expect(Math.min(box.left, box.top, SIZE - 1 - box.right, SIZE - 1 - box.bottom), `${state} margin`).toBeGreaterThanOrEqual(MARGIN);
      // In the air only when it has won.
      expect(box.bottom, `${state} ground line`).toBeLessThan(GROUND + 30);
      if (state !== "win") expect(box.bottom, `${state} ground line`).toBeGreaterThan(GROUND - 20);
      expect(inked / edge, `${state} ink outline`).toBeGreaterThan(0.9);
    }
    expect(pictures.size).toBe(STATES.length);
  });
});
