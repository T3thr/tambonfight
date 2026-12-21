import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import { runInThisContext } from "node:vm";
import type { runGolden, runLaunch, runMirrors } from "./determinism-runs";

declare global {
  var tambonfight: { runGolden: typeof runGolden; runLaunch: typeof runLaunch; runMirrors: typeof runMirrors };
}

// The pins of tests/determinism.test.ts, in its order: plain 1v1/3v3/royale, then casters.
const GOLDEN_DIGESTS = ["4a173327", "921d525c", "e29d5713", "b19686d8", "1bbf427f", "287793cf"];

const bundle = build({
  entryPoints: ["e2e/determinism-browser.ts"],
  bundle: true,
  format: "iife",
  platform: "browser",
  write: false,
}).then(({ outputFiles }) => outputFiles[0]!.text);

/** The same bundle run in Node (V8), as the reference the browsers must match. */
const node = bundle.then((code) => {
  runInThisContext(code);
  return globalThis.tambonfight;
});

let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await page.goto("about:blank");
  await page.addScriptTag({ content: await bundle });
});

test.afterAll(async () => {
  await page.close();
});

test("plays the 6 golden digests of engine 1.2.0 bit for bit", async () => {
  const { engineVersion, runs } = await page.evaluate(() => globalThis.tambonfight.runGolden());
  expect(engineVersion).toBe("1.2.0");
  // Per-seed finals first, so a divergence names the mode and seed.
  expect(runs.map(({ name, finals }) => [name, finals])).toEqual((await node).runGolden().runs.map(({ name, finals }) => [name, finals]));
  expect(runs.map(({ digest }) => digest)).toEqual(GOLDEN_DIGESTS);
});

test("plays every mirror image exactly reflected, down to the winner, on all 3 symmetries", async () => {
  const runs = await page.evaluate(() => globalThis.tambonfight.runMirrors());
  expect(runs).toHaveLength(18);
  expect(runs.filter(({ mismatch, winnerMismatch }) => mismatch ?? winnerMismatch)).toEqual([]);
});

test("ends shipped launch-content matches on the hashes Node computes", async () => {
  const hashes = await page.evaluate(() => globalThis.tambonfight.runLaunch());
  expect(hashes).toEqual((await node).runLaunch());
});
