import { Container, Graphics } from "pixi.js";
import type { Solid, Zone } from "../core/map/loader";
import { nearestSurface } from "../core/math/geometry";
import type { MatchState } from "../core/sim/types";
import { angleOf, boxPoints, cracks, dashes, ellipsePoints, traceCollider } from "./shapes";
import { COLORS, groundOf, PLAIN_ZONE, ZONE_STYLES } from "./theme";

/** Width of the painted curb around the arena, and the length of one of its blocks. */
const CURB = 14;
const CURB_BLOCK = 50;
/** The hard comic shadow falls to the lower right, for everything on the stage. */
const SHADOW = { x: 9, y: 12 };

interface PropView {
  view: Container;
  cracks: Graphics;
  fullHp: number;
  hp: number;
  jolt: number;
}

/** Map layers 1 to 3 and the ring. Drawn once, then only what changes. */
export class MapView {
  readonly ground = new Container();
  readonly solids = new Container();
  /** Over the stickers, so that a fighter outside the ring looks like it is in trouble. */
  readonly ring = new Graphics();
  private readonly props = new Map<string, PropView>();
  private readonly openRadius: number;

  constructor(
    state: MatchState,
    private readonly unit: number,
  ) {
    const { halfH, halfW } = state.arena;
    const style = groundOf(state.zones.map(({ tag }) => tag));
    this.openRadius = state.ringRadius;

    const floor = new Graphics().rect(-halfW * unit, -halfH * unit, 2 * halfW * unit, 2 * halfH * unit).fill(style.floor);
    this.ground.addChild(floor);
    for (const zone of state.zones) this.ground.addChild(drawZone(zone, unit));

    for (const solid of state.solids) {
      if (solid.kind === "obstacle") this.solids.addChild(drawObstacle(solid, unit, style.solid, style.solidSide));
      if (solid.kind === "prop") this.addProp(solid);
    }
  }

  /** The black and white curb of a Thai street, all around the arena and outside the clip of the ground. */
  static curb({ halfH, halfW }: MatchState["arena"], unit: number): Graphics {
    const [w, h] = [halfW * unit, halfH * unit];
    const edge = CURB + 4;
    const g = new Graphics().rect(-w - edge, -h - edge, 2 * (w + edge), 2 * (h + edge)).fill(COLORS.ink);
    for (let x = -w; x < w; x += 2 * CURB_BLOCK) {
      for (const y of [-h - CURB, h + 4]) g.rect(x, y, Math.min(CURB_BLOCK, w - x), CURB - 4);
    }
    for (let y = -h; y < h; y += 2 * CURB_BLOCK) {
      for (const x of [-w - CURB, w + 4]) g.rect(x, y, CURB - 4, Math.min(CURB_BLOCK, h - y));
    }
    return g.fill(COLORS.paper);
  }

  private addProp(solid: Solid): void {
    const { collider, hp, id } = solid;
    const { unit } = this;
    const view = new Container({ x: collider.x * unit, y: collider.y * unit, rotation: angleOf(collider) });
    const shadow = traceCollider(new Graphics(), collider, unit, 3).fill({ color: COLORS.ink, alpha: 0.85 });
    shadow.position.set(SHADOW.x * 0.6, SHADOW.y * 0.6);
    const top = traceCollider(new Graphics(), collider, unit).fill(COLORS.wood).stroke({ width: 6, color: COLORS.ink });
    const [w, h] = [(collider.hw + collider.r) * unit, (collider.hh + collider.r) * unit];
    if (collider.hw === 0 && collider.hh === 0) {
      top.circle(0, 0, w * 0.62).stroke({ width: 5, color: COLORS.woodDark });
      top.moveTo(-w * 0.62, 0).lineTo(w * 0.62, 0).moveTo(0, -w * 0.62).lineTo(0, w * 0.62).stroke({ width: 5, color: COLORS.woodDark });
    } else {
      const across = h > w;
      for (const share of [-0.33, 0.33]) {
        if (across) top.moveTo(w * share, -h * 0.78).lineTo(w * share, h * 0.78);
        else top.moveTo(-w * 0.78, h * share).lineTo(w * 0.78, h * share);
      }
      top.stroke({ width: 5, color: COLORS.woodDark });
    }
    const lines = new Graphics();
    view.addChild(shadow, top, lines);
    this.solids.addChild(view);
    this.props.set(id, { view, cracks: lines, fullHp: hp, hp, jolt: 0 });
  }

  /** After a tick: crack what was damaged and take away what broke. */
  observe(state: MatchState): void {
    for (const [id, prop] of this.props) {
      const solid = state.solids.find((candidate) => candidate.id === id);
      if (!solid) {
        prop.view.destroy({ children: true });
        this.props.delete(id);
        continue;
      }
      if (solid.hp === prop.hp) continue;
      prop.hp = solid.hp;
      prop.jolt = 1;
      const damage = 1 - solid.hp / prop.fullHp;
      const reach = (Math.max(solid.collider.hw, solid.collider.hh) + solid.collider.r) * this.unit * 0.9;
      prop.cracks.clear();
      cracks(prop.cracks, id, 2 + Math.ceil(damage * 5), reach * (0.5 + damage / 2)).stroke({ width: 4, color: COLORS.ink, join: "round" });
    }
  }

  draw(state: MatchState, seconds: number, time: number): void {
    for (const prop of this.props.values()) {
      prop.jolt = Math.max(0, prop.jolt - seconds * 5);
      prop.view.scale.set(1 + Math.sin(prop.jolt * Math.PI) * 0.12);
    }
    this.ring.clear();
    if (state.ringRadius >= this.openRadius) return;
    const radius = state.ringRadius * this.unit;
    // One thick stroke from the ring outward covers everything beyond it, with no hole to cut.
    const reach = this.openRadius * this.unit + 80;
    this.ring.circle(0, 0, radius + reach / 2).stroke({ width: reach, color: COLORS.vermilion, alpha: 0.3 });
    if (radius < 4) return;
    this.ring.circle(0, 0, radius).stroke({ width: 12, color: COLORS.ink });
    dashes(this.ring, ellipsePoints(radius, radius, 72), 30, 18, time * 40).stroke({ width: 6, color: COLORS.warning });
  }
}

function drawObstacle({ collider }: Solid, unit: number, top: string, side: string): Container {
  const rotation = angleOf(collider);
  const at = { x: collider.x * unit, y: collider.y * unit };
  const shadow = new Graphics({ x: at.x + SHADOW.x * 1.6, y: at.y + SHADOW.y * 1.6, rotation });
  traceCollider(shadow, collider, unit, 3).fill({ color: COLORS.ink, alpha: 0.9 });
  const body = new Graphics({ ...at, rotation });
  traceCollider(body, collider, unit).fill(side).stroke({ width: 8, color: COLORS.ink, join: "round" });
  // The top face sits a little higher than the footprint, which is what makes it read as a block.
  const face = new Graphics({ x: at.x, y: at.y - 9, rotation });
  traceCollider(face, collider, unit, -5).fill(top).stroke({ width: 5, color: COLORS.ink, join: "round" });
  traceCollider(face, collider, unit, -17).stroke({ width: 4, color: side, alpha: 0.55 });
  const view = new Container();
  view.addChild(shadow, body, face);
  return view;
}

/** A flat tint with the marks of its terrain. No lettering: Thai text never goes through PixiJS. */
function drawZone({ collider, tag }: Zone, unit: number): Container {
  const { fill, mark } = ZONE_STYLES[tag] ?? PLAIN_ZONE;
  const view = new Container({ x: collider.x * unit, y: collider.y * unit, rotation: angleOf(collider) });
  const base = traceCollider(new Graphics(), collider, unit).fill(fill);
  const g = new Graphics();
  const w = (collider.hw + collider.r) * unit;
  const h = (collider.hh + collider.r) * unit;
  const long = h >= w;
  const [along, across] = long ? [h, w] : [w, h];
  if (!long) g.rotation = Math.PI / 2;
  const stroke = { width: 5, color: mark, cap: "round", join: "round" } as const;

  switch (tag) {
    case "zone.road":
      markRoad(g, along, across, mark);
      break;
    case "zone.alley":
      markAlley(g, along, across, fill, mark, stroke);
      break;
    case "zone.temple":
      markTemple(g, along, mark);
      break;
    case "zone.water":
      // Waves stay level whichever way the pond lies, and only where a whole one fits between the banks.
      g.rotation = -view.rotation;
      markWater(g, collider, unit, along);
      base.stroke({ width: 8, color: mark });
      g.stroke(stroke);
      break;
    default:
      dashes(g, boxPoints(across - 10, along - 10), 24, 18).stroke(stroke);
  }
  view.addChild(base, g);
  return view;
}

type MarkStroke = { readonly width: 5; readonly color: string; readonly cap: "round"; readonly join: "round" };

function markRoad(g: Graphics, along: number, across: number, mark: string): void {
  dashes(g, [{ x: 0, y: -along }, { x: 0, y: along }], 52, 40, 26).stroke({ width: 12, color: mark });
  for (const side of [-1, 1]) g.moveTo(side * (across - 10), -along).lineTo(side * (across - 10), along);
  g.stroke({ width: 5, color: mark });
  for (const end of [-1, 1]) for (let i = -3; i <= 3; i++) g.rect(i * across * 0.25 - 12, end * along * 0.72 - 34, 24, 68);
  g.fill(mark);
}

function markAlley(g: Graphics, along: number, across: number, fill: string, mark: string, stroke: MarkStroke): void {
  for (let row = -Math.ceil(along / 56); row <= along / 56; row++) {
    g.moveTo(-across, row * 56).lineTo(across, row * 56);
    for (let x = -across + (row % 2 === 0 ? 42 : 84); x < across; x += 84) g.moveTo(x, row * 56).lineTo(x, (row + 1) * 56);
  }
  g.stroke({ width: 3, color: mark, alpha: 0.6 });
  g.circle(0, 0, 38).fill(fill).stroke(stroke);
  for (const x of [-18, 0, 18]) g.moveTo(x, -22).lineTo(x, 22);
  g.stroke(stroke);
}

/** Fairground bunting along the middle. */
function markTemple(g: Graphics, along: number, mark: string): void {
  g.moveTo(0, -along).lineTo(0, along).stroke({ width: 4, color: mark });
  for (let y = -along + 24, side = 1; y < along - 24; y += 56, side = -side) g.poly([0, y, 0, y + 40, side * 34, y + 20]);
  g.fill(mark);
}

/** Traces the waves; the caller strokes them. */
function markWater(g: Graphics, collider: Zone["collider"], unit: number, along: number): void {
  for (let row = 0, y = -along + 46; y < along; row++, y += 62) {
    for (let x = -along + (row % 2 === 0 ? 40 : 98); x < along; x += 116) {
      const bank = (dx: number) => nearestSurface(collider, collider.x + (x + dx) / unit, collider.y + y / unit).distance * unit;
      if (Math.max(bank(-24), bank(24)) > -22) continue;
      g.moveTo(x - 24, y).quadraticCurveTo(x - 12, y - 14, x, y).quadraticCurveTo(x + 12, y + 14, x + 24, y);
    }
  }
}
