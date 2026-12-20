import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Hud } from "../src/components/arena/Hud";
import { hudSnapshot, shortName } from "../src/components/arena/hud-snapshot";
import { buildMatch, changeSetup, DEFAULT_SETUP, game, MODES } from "../src/components/arena/match-setup";
import { matchConfigSchema } from "../src/core/schema/match";
import { createMatch, stepMatch } from "../src/core/sim/match";
import { COLORS } from "../src/render/theme";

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
    expect(before.match(/role="meter"/g)).toHaveLength(8);
    expect(before).not.toContain('role="status"');
    while (!state.result) stepMatch(state);
    expect(draw()).toMatch(/role="status".*(ทีมแดงชนะ|ทีมน้ำเงินชนะ|เสมอ)/);
  });
});

it("uses the same colors in CSS and on the canvas", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  for (const name of ["ink", "asphalt", "paper", "vermilion", "cobalt", "marigold"] as const) {
    expect(css).toContain(`--color-${name}: ${COLORS[name].toLowerCase()};`);
  }
});
