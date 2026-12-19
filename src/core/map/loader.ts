import type { Collider } from "../math/geometry";
import { length } from "../math/vec2";
import { mapSchema, type HazardDef, type MapDefinition, type Shape } from "../schema/map";

export interface Solid {
  id: string;
  kind: "wall" | "obstacle" | "prop";
  collider: Collider;
  blocksLos: boolean;
  restitution: number;
  /** Props only: walls and obstacles never break. */
  hp: number;
  /** Damage taken this tick, applied at the end of it so that no body moves through a prop another just broke. */
  pendingDamage: number;
}

export interface Zone {
  id: string;
  tag: string;
  collider: Collider;
}

export interface Arena {
  halfW: number;
  halfH: number;
  solids: Solid[];
  zones: Zone[];
  hazards: { def: HazardDef; collider: Collider }[];
}

/** Parse untrusted map JSON. Throws a ZodError that names every bad field. */
export function loadMap(json: unknown): MapDefinition {
  return mapSchema.parse(json);
}

function toCollider(shape: Shape): Collider {
  switch (shape.kind) {
    case "circle":
      return { x: shape.x, y: shape.y, ux: 1, uy: 0, hw: 0, hh: 0, r: shape.radius };
    case "aabb": {
      const { x, y, halfW, halfH, cornerRadius } = shape;
      return { x, y, ux: 1, uy: 0, hw: halfW - cornerRadius, hh: halfH - cornerRadius, r: cornerRadius };
    }
    case "capsule": {
      const dx = shape.x2 - shape.x1;
      const dy = shape.y2 - shape.y1;
      const span = length(dx, dy);
      const x = (shape.x1 + shape.x2) / 2;
      const y = (shape.y1 + shape.y2) / 2;
      return { x, y, ux: dx / span, uy: dy / span, hw: span / 2, hh: 0, r: shape.radius };
    }
  }
}

/** Outer walls are ordinary solids one unit thick, so bodies, sight lines and the validator need no special case. */
function outerWalls(halfW: number, halfH: number): Solid[] {
  const wall = (id: string, x: number, y: number, hw: number, hh: number): Solid => ({
    id,
    kind: "wall",
    collider: { x, y, ux: 1, uy: 0, hw, hh, r: 0 },
    blocksLos: true,
    restitution: 1,
    hp: 0,
    pendingDamage: 0,
  });
  return [
    wall("wall_left", -halfW - 1, 0, 1, halfH + 2),
    wall("wall_right", halfW + 1, 0, 1, halfH + 2),
    wall("wall_top", 0, -halfH - 1, halfW + 2, 1),
    wall("wall_bottom", 0, halfH + 1, halfW + 2, 1),
  ];
}

/** Runtime form of a map. Layers 3 and 4 exist only when the ruleset turns dynamic hazards on. */
export function buildArena(map: MapDefinition, dynamicHazards: boolean): Arena {
  const halfW = map.arena.width / 2;
  const halfH = map.arena.height / 2;
  const solids = outerWalls(halfW, halfH);
  for (const { id, shape, blocksLos } of map.obstacles) {
    solids.push({ id, kind: "obstacle", collider: toCollider(shape), blocksLos, restitution: 1, hp: 0, pendingDamage: 0 });
  }
  for (const { id, shape, hp, restitution } of dynamicHazards ? map.destructibles : []) {
    solids.push({ id, kind: "prop", collider: toCollider(shape), blocksLos: true, restitution, hp, pendingDamage: 0 });
  }
  return {
    halfW,
    halfH,
    solids,
    zones: map.zones.map(({ id, tag, shape }) => ({ id, tag, collider: toCollider(shape) })),
    hazards: (dynamicHazards ? map.hazards : []).map((def) => ({ def, collider: toCollider(def.shape) })),
  };
}
