import { nearestSurface, pathTouches, type Collider } from "../math/geometry";
import { length, type Vec2 } from "../math/vec2";
import type { MapDefinition, Shape } from "../schema/map";
import { MAX_FIGHTER_RADIUS } from "../schema/roster";
import { buildArena, type Arena, type Solid } from "./loader";

const FIGHTER_DIAMETER = 2 * MAX_FIGHTER_RADIUS;
export const MIN_CORRIDOR = 2.5 * FIGHTER_DIAMETER;
const TOLERANCE = 1e-6;

/** Every reason a map is unfair or unplayable. Empty means it passes. */
export function validateMap(map: MapDefinition): string[] {
  const arena = buildArena(map, true);
  // Props break, so they can neither form a corridor nor seal one for good.
  const permanent = arena.solids.filter((solid) => solid.kind !== "prop");
  return [
    ...symmetryIssues(map),
    ...corridorIssues(permanent),
    ...spawnIssues(map, arena),
    ...reachabilityIssues(map, permanent),
  ];
}

/* ─── Symmetry ─────────────────────────────────────────────── */

const REFLECTION = { mirror_x: [-1, 1], mirror_y: [1, -1], point: [-1, -1] } as const;

type Placed = { id: string; shape: Shape };

/** Equal text for equal items: capsule ends come in a fixed order, and JSON writes -0 as 0. */
function signature({ id: _, shape, ...rest }: Placed, sx: number, sy: number): string {
  if (shape.kind === "capsule") {
    const ends = [
      { x: shape.x1 * sx, y: shape.y1 * sy },
      { x: shape.x2 * sx, y: shape.y2 * sy },
    ].sort((a, b) => a.x - b.x || a.y - b.y);
    return JSON.stringify(["capsule", ends, shape.radius, rest]);
  }
  return JSON.stringify([{ ...shape, x: shape.x * sx, y: shape.y * sy }, rest]);
}

/**
 * Layers 1 to 3 and the spawns must be exact images, not close ones: a mirrored match only plays out
 * identically when the coordinates are. Hazards are exempt because a bus has to come from one side, and
 * they run only under rulesets that do not promise a fair match.
 */
function symmetryIssues(map: MapDefinition): string[] {
  const [sx, sy] = REFLECTION[map.symmetry];
  const issues: string[] = [];
  for (const layer of [map.obstacles, map.zones, map.destructibles] as Placed[][]) {
    const present = new Set(layer.map((item) => signature(item, 1, 1)));
    for (const item of layer) {
      if (!present.has(signature(item, sx, sy))) issues.push(`${item.id} has no ${map.symmetry} image`);
    }
  }
  map.spawns.forEach((spawn, slot) => {
    const image = map.spawns[slot ^ 1];
    if (!image || image.x !== spawn.x * sx || image.y !== spawn.y * sy) {
      issues.push(`spawn ${slot} is not the ${map.symmetry} image of spawn ${slot ^ 1}`);
    }
  });
  return issues;
}

/* ─── Corridors ────────────────────────────────────────────── */

function coreCorners({ x, y, ux, uy, hw, hh }: Collider): Vec2[] {
  return [
    [hw, hh],
    [-hw, hh],
    [-hw, -hh],
    [hw, -hh],
  ].map(([a, b]) => ({ x: x + a! * ux - b! * uy, y: y + a! * uy + b! * ux }));
}

function overlap(a: Collider, b: Collider): boolean {
  const outline = coreCorners(a);
  return pathTouches(b, [...outline, outline[0]!], a.r) || nearestSurface(a, b.x, b.y).distance < b.r;
}

/**
 * Narrowest gap between two solids that is not filled by a third, or Infinity when they touch. Between two
 * convex boxes the narrowest gap always starts at a corner of one of them.
 */
function narrowestGap(a: Collider, b: Collider, others: Collider[]): number {
  if (overlap(a, b)) return Infinity;
  let narrowest = Infinity;
  for (const [from, to] of [[a, b], [b, a]] as const) {
    for (const corner of coreCorners(from)) {
      const { distance, nx, ny } = nearestSurface(to, corner.x, corner.y);
      const gap = distance - from.r;
      if (gap <= TOLERANCE) return Infinity;
      const across = [
        { x: corner.x - nx * from.r, y: corner.y - ny * from.r },
        { x: corner.x - nx * distance, y: corner.y - ny * distance },
      ];
      // The tolerance counts a block flush with both sides, as in a wall built from three, as filling the gap.
      if (gap < narrowest && !others.some((other) => pathTouches(other, across, TOLERANCE))) narrowest = gap;
    }
  }
  return narrowest;
}

function corridorIssues(solids: Solid[]): string[] {
  const issues: string[] = [];
  solids.forEach((a, i) => {
    for (const b of solids.slice(i + 1)) {
      const others = solids.filter((solid) => solid !== a && solid !== b).map((solid) => solid.collider);
      const gap = narrowestGap(a.collider, b.collider, others);
      if (gap < MIN_CORRIDOR - TOLERANCE) {
        const required = MIN_CORRIDOR.toFixed(2);
        issues.push(`gap between ${a.id} and ${b.id} is ${gap.toFixed(2)}, must be 0 or at least ${required}`);
      }
    }
  });
  return issues;
}

/* ─── Spawns ───────────────────────────────────────────────── */

function spawnIssues(map: MapDefinition, arena: Arena): string[] {
  const issues: string[] = [];
  const room = MAX_FIGHTER_RADIUS - TOLERANCE;
  map.spawns.forEach((spawn, slot) => {
    if (arena.halfW - Math.abs(spawn.x) < room || arena.halfH - Math.abs(spawn.y) < room) {
      issues.push(`spawn ${slot} is not clear of the arena edge`);
    }
    for (const { id, kind, collider } of arena.solids) {
      if (kind !== "wall" && nearestSurface(collider, spawn.x, spawn.y).distance < room) {
        issues.push(`spawn ${slot} is blocked by ${id}`);
      }
    }
    for (const { def, collider } of arena.hazards) {
      // A hazard sweeping past a still spawn is the spawn sweeping the other way past a still hazard.
      const sweep = [spawn, { x: spawn.x - def.travel.x, y: spawn.y - def.travel.y }];
      if (pathTouches(collider, sweep, room)) issues.push(`spawn ${slot} is inside hazard ${def.id}`);
    }
    map.spawns.forEach((other, otherSlot) => {
      const apart = length(other.x - spawn.x, other.y - spawn.y);
      if (otherSlot > slot && apart < 2 * room) issues.push(`spawn ${slot} overlaps spawn ${otherSlot}`);
    });
  });
  return issues;
}

/* ─── Reachability ─────────────────────────────────────────── */

const CELL = MAX_FIGHTER_RADIUS / 4;

/** Flood fill the places the largest fighter's centre can be, starting from spawn 0. */
function reachabilityIssues(map: MapDefinition, solids: Solid[]): string[] {
  const { width, height } = map.arena;
  const columns = Math.floor(width / CELL) + 1;
  const rows = Math.floor(height / CELL) + 1;
  // One cell of slack, because spawns rarely sit on a grid point. Gaps that tight already failed as corridors.
  const isOpen = (column: number, row: number) =>
    solids.every(({ collider }) => {
      const { distance } = nearestSurface(collider, column * CELL - width / 2, row * CELL - height / 2);
      return distance >= MAX_FIGHTER_RADIUS - CELL;
    });
  const cellOf = (spawn: Vec2): [number, number] => [
    Math.round((spawn.x + width / 2) / CELL),
    Math.round((spawn.y + height / 2) / CELL),
  ];

  const reached = new Set<number>();
  const frontier = [cellOf(map.spawns[0]!)];
  for (let cell = frontier.pop(); cell; cell = frontier.pop()) {
    const [column, row] = cell;
    const key = row * columns + column;
    const inside = column >= 0 && column < columns && row >= 0 && row < rows;
    if (!inside || reached.has(key) || !isOpen(column, row)) continue;
    reached.add(key);
    frontier.push([column + 1, row], [column - 1, row], [column, row + 1], [column, row - 1]);
  }

  return map.spawns.flatMap((spawn, slot) => {
    const [column, row] = cellOf(spawn);
    return reached.has(row * columns + column) ? [] : [`spawn ${slot} cannot be reached from spawn 0`];
  });
}
