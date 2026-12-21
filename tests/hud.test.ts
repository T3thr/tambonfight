import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ArenaHarness } from "../src/components/arena/ArenaHarness";
import { Hud } from "../src/components/arena/Hud";
import { hudSnapshot } from "../src/components/arena/hud-snapshot";
import { buildMatch, changeSetup, DEFAULT_SETUP, game, MODES } from "../src/components/arena/match-setup";
import { matchConfigSchema } from "../src/core/schema/match";
import { createMatch, stepMatch } from "../src/core/sim/match";
import { shortName } from "../src/render/lineup";
import { COLORS, groundOf, PLAIN_ZONE, teamColor, ZONE_STYLES } from "../src/render/theme";

describe("the match setup", () => {
  it("builds a valid match for every mode on every map it offers", () => {
    for (const { fighters, id, maps } of MODES) {
      for (const mapId of maps) {
        for (const { id: rulesetId } of game.rulesets) {
          const { config, content } = buildMatch(changeSetup(DEFAULT_SETUP, { mode: id, mapId, rulesetId }));
          expect(matchConfigSchema.parse(config)).toEqual(config);
          expect(config.fighters).toHaveLength(fighters);
          expect(content.map.spawns.length).toBeGreaterThanOrEqual(fighters);
          expect(new Set(config.fighters.map(({ teamId }) => teamId)).size).toBe(id === "royale" ? 8 : 2);
          expect(() => createMatch(config, content)).not.toThrow();
        }
      }
    }
  });

  it("offers the four launch maps, and moves to one that fits when the mode changes", () => {
    expect(new Set(MODES.flatMap(({ maps }) => maps))).toEqual(new Set(game.maps.map(({ id }) => id).filter((id) => id !== "training_yard")));
    const squad = changeSetup(DEFAULT_SETUP, { mode: "3v3" });
    expect(squad.mapId).toBe("soi_and_mainroad_squad");
    expect(changeSetup(squad, { mode: "1v1" }).mapId).toBe("soi_and_mainroad_duel");
    expect(changeSetup({ ...DEFAULT_SETUP, mapId: "zoo_lagoon_duel" }, { mode: "2v2" }).mapId).toBe("zoo_lagoon_duel");
  });
});

describe("the HUD", () => {
  it("follows every fighter from full health to the knockout", () => {
    const match = buildMatch(changeSetup(DEFAULT_SETUP, { mode: "royale", seed: "hud" }));
    const state = createMatch(match.config, match.content);
    const start = hudSnapshot(state, match.lineup);
    expect(start).toMatchObject({ secondsLeft: 60, ringIn: 25, result: null });
    expect(start.fighters.map(({ hp, maxHp }) => hp === maxHp)).toEqual(Array(8).fill(true));
    expect(start.fighters.every(({ charge }) => charge === 0)).toBe(true);

    const labels = new Set<string>();
    while (!state.result) {
      stepMatch(state);
      for (const { charge, chips, stacks } of hudSnapshot(state, match.lineup).fighters) {
        expect(charge).toBeGreaterThanOrEqual(0);
        expect(charge).toBeLessThanOrEqual(1);
        for (const { count, id, max } of stacks) expect([Number.isInteger(count), count <= max, labels.add(id) && true]).toEqual([true, true, true]);
        expect(new Set(chips.map(({ id }) => id)).size).toBe(chips.length);
      }
    }
    expect([...labels]).toEqual(expect.arrayContaining(["merit", "rage", "ricochet_rush"]));
    const end = hudSnapshot(state, match.lineup);
    const standing = end.fighters.filter(({ hp }) => hp > 0).map(({ teamId }) => teamId);
    expect(standing.every((teamId) => teamId === state.result!.winnerTeamId)).toBe(true);
    expect(end.result).toEqual(state.result);
    expect(end.result).not.toBe(state.result);
  });

  it("shows Thai nicknames, a meter for every bar and the winner", () => {
    expect(shortName("น้องทอง (เจ้าสระ)")).toBe("น้องทอง");
    const match = buildMatch(changeSetup(DEFAULT_SETUP, { mode: "2v2" }));
    const state = createMatch(match.config, match.content);
    const draw = () => renderToStaticMarkup(createElement(Hud, { hud: hudSnapshot(state, match.lineup) }));
    const before = draw();
    for (const { fighter } of match.lineup) expect(before).toContain(`พลังชีวิต ${shortName(fighter.nameTh)}`);
    expect(before.match(/<meter\b/g)).toHaveLength(8);
    expect(before).not.toContain('role="meter"');
    expect(before).not.toContain("<output");
    while (!state.result) stepMatch(state);
    const after = draw();
    expect(after).toMatch(/<output\b.*(ทีมแดงชนะ|ทีมน้ำเงินชนะ|เสมอ)/);
    expect(after).not.toContain('role="status"');
  });
});

it("uses the same colors in CSS and on the canvas", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  for (const name of ["ink", "asphalt", "paper", "vermilion", "cobalt", "marigold", "warning"] as const) {
    expect(css).toContain(`--color-${name}: ${COLORS[name].toLowerCase()};`);
  }
});

/* ─── WCAG 2.1 contrast ────────────────────────────────────── */

const channel = (value: number) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
/** WCAG 2.1 relative luminance, of `hex` laid at `alpha` over `under`. */
function luminance(hex: string, alpha = 1, under = "#000000"): number {
  const [top, bottom] = [rgb(hex), rgb(under)];
  const [r, g, b] = top.map((c, i) => channel(Math.round(c * alpha + bottom[i]! * (1 - alpha))));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contrast = (fg: string, bg: string, alpha = 1) => {
  const [a, b] = [luminance(fg, alpha, bg), luminance(bg)].sort((x, y) => y - x);
  return (a! + 0.05) / (b! + 0.05);
};

const css = readFileSync("src/app/globals.css", "utf8");
const TOKENS = Object.fromEntries([...css.matchAll(/--color-([a-z]+): (#[0-9a-f]{6});/g)].map(([, name, hex]) => [name!, hex!.toUpperCase()]));
const token = (name: string) => TOKENS[name] ?? (() => { throw new Error(`no --color-${name}`); })();

/** Body and small text 4.5:1. Large bold display text, and UI parts and graphics that carry meaning, 3:1. */
const TEXT = 4.5;
const LARGE = 3;
const PART = 3;

interface Pair {
  fg: string;
  bg: string;
  alpha?: number;
  min: number;
  where: string;
}

/**
 * Every pairing of a color with what it sits on, in the app shell, the HUD, the arena, the intro and the cut-ins.
 * Text with an ink outline counts against the outline. Team colors are in the arena as fills inside ink lines.
 */
const PAIRS: Pair[] = [
  { fg: token("paper"), bg: token("asphalt"), min: TEXT, where: "page text, intro headline, a hovered tab or delete button" },
  { fg: token("paper"), bg: token("asphalt"), alpha: 0.8, min: TEXT, where: "home tagline, header links, map name under the arena" },
  { fg: token("paper"), bg: token("asphalt"), alpha: 0.7, min: TEXT, where: "footers" },
  { fg: token("paper"), bg: token("asphalt"), alpha: 0.55, min: TEXT, where: "seed under the arena" },
  { fg: token("ink"), bg: token("paper"), min: TEXT, where: "panels, HUD cards, clock label, intro chips" },
  { fg: token("pencil"), bg: token("paper"), min: TEXT, where: "field labels, hints, error detail" },
  { fg: token("ink"), bg: COLORS.white, min: TEXT, where: "buttons, choices, fields, stickers to pick, highlight badges" },
  { fg: token("pencil"), bg: COLORS.white, min: TEXT, where: "a disabled button or choice, species tags, steps still out of reach" },
  { fg: token("ink"), bg: token("putty"), min: TEXT, where: "a hovered button, the main button while disabled" },
  { fg: token("paper"), bg: token("ink"), min: TEXT, where: "chosen option, closed tabs, slot numbers, clock, debuff chips, name plates, cut-in name chip" },
  { fg: token("paper"), bg: token("ink"), alpha: 0.8, min: TEXT, where: "species tags on the chosen sticker" },
  { fg: COLORS.white, bg: token("ink"), min: TEXT, where: "safe-zone labels; HP numbers, names and winner in white over ink outlines" },
  { fg: token("ink"), bg: token("marigold"), min: TEXT, where: "main buttons, team bonus and export badges, buff chips, counter badge, VS, move cut-in" },
  { fg: token("ink"), bg: "#FFC04D", min: TEXT, where: "a hovered play button" },
  { fg: token("ink"), bg: token("warning"), min: TEXT, where: "clock once the ring closes" },
  { fg: token("ink"), bg: COLORS.splash, min: TEXT, where: "purge cut-in" },
  { fg: token("marigold"), bg: token("ink"), min: LARGE, where: "logo, purge count, combo and slam callouts" },
  { fg: token("vermilion"), bg: token("ink"), min: LARGE, where: "knockout callout over its ink outline" },
  { fg: COLORS.warning, bg: token("ink"), min: LARGE, where: "pinball callout; hazard and ring dashes, cased in ink" },
  { fg: COLORS.splash, bg: token("ink"), min: LARGE, where: "purge callout over its ink outline" },
  { fg: token("marigold"), bg: token("asphalt"), min: PART, where: "focus ring, outer, on the page" },
  { fg: token("ink"), bg: token("paper"), min: PART, where: "focus ring, inner, on panels" },
  { fg: token("marigold"), bg: token("ink"), min: PART, where: "charge bar, progress bars, filled stack pips" },
  ...Array.from({ length: 8 }, (_, team) => ({ fg: teamColor(team), bg: token("ink"), min: PART, where: `team ${team}: HP bar on its ink track, panels and rims inside ink lines` })),
  ...[groundOf([]), groundOf(["zone.temple"]), groundOf(["zone.water"])].flatMap(({ floor, solid }) => [
    { fg: token("ink"), bg: floor, min: PART, where: "ink outlines on the arena floor" },
    { fg: token("ink"), bg: solid, min: PART, where: "ink outlines on top of an obstacle" },
  ]),
  ...[...Object.values(ZONE_STYLES), PLAIN_ZONE].map(({ fill }) => ({ fg: token("ink"), bg: fill, min: PART, where: "ink outlines on a tag zone" })),
  ...[COLORS.wood, COLORS.woodDark, COLORS.toxin, COLORS.toxinLight, COLORS.smoke].map((fill) => ({ fg: token("ink"), bg: fill, min: PART, where: "arena props and effects inside ink lines" })),
];

/** Colors that are never asked to stand out from what they touch, and why. */
const EXEMPT: Record<string, string> = {
  ...Object.fromEntries([...Object.values(ZONE_STYLES), PLAIN_ZONE].map(({ mark }) => [mark.toUpperCase(), "zone emblems stay faint on purpose (docs/05 §1)"])),
  ...Object.fromEntries([groundOf([]), groundOf(["zone.temple"]), groundOf(["zone.water"])].map(({ solidSide }) => [solidSide.toUpperCase(), "the shaded side of an obstacle, where no fighter stands"])),
};

describe("WCAG 2.1 contrast", () => {
  const alphaNote = (alpha: number | undefined) => (alpha ? ` at ${alpha}` : "");
  it.each(PAIRS.map((pair) => [`${pair.where} (${pair.fg} on ${pair.bg}${alphaNote(pair.alpha)})`, pair] as const))("%s", (_, { alpha, bg, fg, min }) => {
    expect(contrast(fg, bg, alpha)).toBeGreaterThanOrEqual(min);
  });

  it("checks every color the CSS and the canvas define", () => {
    const checked = new Set(PAIRS.flatMap(({ bg, fg }) => [fg.toUpperCase(), bg.toUpperCase()]));
    const defined = [
      ...Object.values(TOKENS),
      ...Object.values(COLORS),
      ...Array.from({ length: 8 }, (_, team) => teamColor(team)),
      ...[groundOf([]), groundOf(["zone.temple"]), groundOf(["zone.water"])].flatMap(Object.values),
      ...[...Object.values(ZONE_STYLES), PLAIN_ZONE].flatMap(Object.values),
    ].map((hex) => hex.toUpperCase());
    expect(defined.filter((hex) => !checked.has(hex) && !EXEMPT[hex])).toEqual([]);
  });

  it("measures what WCAG measures", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrast("#767676", "#FFFFFF")).toBeCloseTo(4.54, 2);
    expect(contrast(COLORS.white, token("vermilion"))).toBeLessThan(TEXT);
  });
});

/* ─── Server render ────────────────────────────────────────── */

describe("the arena page on the server", () => {
  it("renders the same markup every time, without touching a browser API", () => {
    expect(typeof window).toBe("undefined");
    const random = vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random during render");
    });
    const now = vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("Date.now during render");
    });
    try {
      const first = renderToStaticMarkup(createElement(ArenaHarness));
      expect(renderToStaticMarkup(createElement(ArenaHarness))).toBe(first);
      expect(first).toContain('data-testid="arena"');
      for (const label of ["อินโทรอาเขต (1.8วิ)", "เสียง SFX", "แสดงเส้นเซฟโซน TikTok"]) expect(first).toContain(label);
      // The HUD and the error only appear once the browser has a match running.
      expect(first).not.toContain('role="timer"');
      expect(first).not.toContain('role="alert"');
    } finally {
      random.mockRestore();
      now.mockRestore();
    }
  });

  it("lets only the root elements ignore attributes that extensions add", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name));
    const users = files.flatMap((name) => [...readFileSync(join("src", name), "utf8").matchAll(/<(\w+)[^>]*suppressHydrationWarning/g)].map(([, tag]) => `${name}: ${tag}`));
    expect(users.sort()).toEqual(["app/layout.tsx: body", "app/layout.tsx: html"]);
  });
});
