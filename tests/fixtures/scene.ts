import { loadMap } from "../../src/core/map/loader";
import { normalize, type Vec2 } from "../../src/core/math/vec2";
import type { MapDefinition, Shape } from "../../src/core/schema/map";
import type { MatchConfig } from "../../src/core/schema/match";
import { createMatch, stepMatch, type MatchContent } from "../../src/core/sim/match";
import { loadRuleset } from "../../src/core/sim/rulesets";
import type { Body, MatchState, SimulationEvent } from "../../src/core/sim/types";
import trainingYard from "../../src/data/maps/training_yard.json";
import { fighters } from "./fighters";

export type RulesetId = Parameters<typeof loadRuleset>[0];
export type Mode = "1v1" | "3v3" | "royale";

/** A full match on the practice yard, or on `map`. Even slots are team 0 and odd slots team 1, except in a royale. */
export function setup(
  mode: Mode,
  seed: string,
  rulesetId: RulesetId = "standard_balanced",
  map: MapDefinition = loadMap(trainingYard),
): { config: MatchConfig; content: MatchContent } {
  const size = { "1v1": 2, "3v3": 6, royale: 8 }[mode];
  return {
    config: {
      seed,
      rulesetId,
      mapId: map.id,
      fighters: Array.from({ length: size }, (_, slot) => ({
        // Different builds face each other, so a side swap is visible in the result.
        fighterId: fighters[(slot + (slot >> 1)) % fighters.length]!.id,
        teamId: mode === "royale" ? slot : slot % 2,
        spawnSlot: slot,
      })),
    },
    content: { ruleset: loadRuleset(rulesetId), map, roster: fighters },
  };
}

export const box = (x: number, y: number, halfW: number, halfH: number, cornerRadius = 0): Shape => ({
  kind: "aabb",
  x,
  y,
  halfW,
  halfH,
  cornerRadius,
});

interface SceneOptions {
  /** Team of each body, in entity order. */
  teams?: number[];
  fighterId?: string;
  rulesetId?: RulesetId;
  layers?: Partial<Pick<MapDefinition, "obstacles" | "zones" | "destructibles" | "hazards">>;
}

/**
 * A 20 x 20 yard for staging one situation. Every body starts parked, rooted and out of the way along the
 * top edge; `place` puts the ones under test where they are needed.
 */
export function scene({ teams = [0, 1], fighterId = "middleweight", rulesetId, layers }: SceneOptions = {}): MatchState {
  const map = loadMap({
    id: "scene",
    nameTh: "ลานทดสอบ",
    symmetry: "mirror_x",
    arena: { width: 20, height: 20 },
    spawns: teams.map((_, i) => ({ x: -9 + i * 1.5, y: -9 })),
    obstacles: [],
    zones: [],
    destructibles: [],
    hazards: [],
    ...layers,
  });
  const ruleset = loadRuleset(rulesetId ?? "standard_balanced");
  const config: MatchConfig = {
    seed: "scene",
    rulesetId: ruleset.id,
    mapId: map.id,
    fighters: teams.map((teamId, spawnSlot) => ({ fighterId, teamId, spawnSlot })),
  };
  const state = createMatch(config, { ruleset, map, roster: fighters });
  for (const body of state.bodies) {
    place(body, body.position, { x: 0, y: 0 });
    body.immobileTicks = 1e6;
  }
  return state;
}

export const obstacle = (id: string, shape: Shape) => ({ id, shape, blocksLos: true });

/** Put a body somewhere, free to move. */
export function place(body: Body, at: Vec2, velocity: Vec2): Body {
  body.position = { ...at };
  body.path = [body.position];
  body.anchor = { at: body.position, tick: 0 };
  body.velocity = { ...velocity };
  body.heading = normalize(velocity.x, velocity.y, body.heading);
  body.immobileTicks = 0;
  return body;
}

/** Step the match and return every event along the way. `until` stops early. */
export function play(state: MatchState, ticks: number, until: () => boolean = () => false): SimulationEvent[] {
  const events: SimulationEvent[] = [];
  for (let i = 0; i < ticks && !until(); i++) {
    stepMatch(state);
    events.push(...state.events);
  }
  return events;
}

export function ofType<T extends SimulationEvent["type"]>(
  events: SimulationEvent[],
  type: T,
): Extract<SimulationEvent, { type: T }>[] {
  return events.filter((event): event is Extract<SimulationEvent, { type: T }> => event.type === type);
}
