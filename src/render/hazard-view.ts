import { Container, Graphics } from "pixi.js";
import type { Collider } from "../core/math/geometry";
import type { Hazard } from "../core/sim/types";
import { boxPoints, burst, dashes, ellipsePoints } from "./shapes";
import { COLORS } from "./theme";

interface HazardPhase {
  stage: Hazard["stage"];
  /** Share of the stage that is over. */
  progress: number;
  /** Where the shape is, in world units. */
  x: number;
  y: number;
}

/** Where a hazard stands `alpha` of the way into the tick. Its movement follows strikeWithHazards in the kernel. */
export function hazardPhase({ collider, def, stage, startTick }: Hazard, tick: number, alpha: number): HazardPhase {
  const { activeTicks, recoveryTicks, travel, warningTicks } = def;
  const start = { x: collider.x, y: collider.y };
  if (stage === "idle") return { stage, progress: 0, ...start };
  const since = ((tick - startTick) % (warningTicks + activeTicks + recoveryTicks)) + alpha;
  if (stage === "warning") return { stage, progress: Math.min(1, since / warningTicks), ...start };
  const active = Math.min(1, (since - warningTicks) / activeTicks);
  const at = { x: start.x + travel.x * active, y: start.y + travel.y * active };
  if (stage === "active") return { stage, progress: active, ...at };
  return { stage, progress: Math.min(1, (since - warningTicks - activeTicks) / recoveryTicks), ...at };
}

/** How far a shape reaches from its centre along a direction. */
function extent({ hh, hw, r, ux, uy }: Collider, x: number, y: number): number {
  return Math.abs(hw * (ux * x + uy * y)) + Math.abs(hh * (ux * y - uy * x)) + r;
}

/**
 * One signature hazard. What it looks like follows from its data: something that travels is a vehicle, or a wave
 * if swimmers are immune to it. Something that stays put falls from above.
 */
export class HazardView {
  readonly floor = new Graphics();
  readonly actor = new Container();
  private readonly moves: boolean;
  private readonly angle: number;
  /** The whole strip it will cover, as half sizes along and across its way. */
  private readonly lane: { x: number; y: number; along: number; across: number };

  constructor(
    { collider, def }: Hazard,
    private readonly unit: number,
  ) {
    const { travel } = def;
    const distance = Math.hypot(travel.x, travel.y);
    this.moves = distance > 0;
    this.angle = Math.atan2(travel.y, travel.x);
    const [ux, uy] = this.moves ? [travel.x / distance, travel.y / distance] : [1, 0];
    const along = extent(collider, ux, uy) * unit;
    const across = extent(collider, -uy, ux) * unit;
    this.lane = {
      x: (collider.x + travel.x / 2) * unit,
      y: (collider.y + travel.y / 2) * unit,
      along: along + (distance * unit) / 2,
      across,
    };
    this.floor.position.set(this.lane.x, this.lane.y);
    this.floor.rotation = this.angle;
    const swimmersSafe = def.immuneTags.some((tag) => tag.startsWith("trait.water"));
    this.actor.addChild(hazardActor(this.moves, swimmersSafe, along, across));
    this.actor.rotation = this.moves ? this.angle : 0;
  }

  draw(phase: HazardPhase, time: number, calm: boolean): void {
    const { floor, lane, unit } = this;
    const { progress, stage } = phase;
    this.actor.visible = stage === "active" && this.moves;
    this.actor.position.set(phase.x * unit, phase.y * unit);
    this.actor.zIndex = phase.y * unit + lane.across;
    floor.clear();
    floor.alpha = 1;
    if (stage === "idle") return;
    if (stage === "recovery") return this.drawRecovery(progress);

    const blink = calm ? 1 : 0.72 + 0.28 * Math.sin(time * 14);
    const outline = this.moves ? boxPoints(lane.along, lane.across - 4) : ellipsePoints(lane.along - 4);
    const trace = () => (this.moves ? floor.rect(-lane.along, -lane.across, 2 * lane.along, 2 * lane.across) : floor.circle(0, 0, lane.along));
    trace().fill({ color: COLORS.warning, alpha: (stage === "warning" ? 0.34 : 0.2) * blink });
    if (stage === "warning") this.drawCountdown(progress);
    dashes(floor, outline, 34, 20, calm ? 0 : time * 60).stroke({ width: 13, color: COLORS.ink });
    dashes(floor, outline, 34, 20, calm ? 0 : time * 60).stroke({ width: 7, color: COLORS.warning });
    if (!this.moves) this.drawDrop(phase);
  }

  private drawRecovery(progress: number): void {
    const { floor, lane } = this;
    floor.alpha = Math.max(0, 1 - progress * 2.5);
    if (this.moves) {
      // Skid marks.
      for (const side of [-0.55, 0.55]) dashes(floor, [{ x: -lane.along, y: side * lane.across }, { x: lane.along, y: side * lane.across }], 70, 22);
      floor.stroke({ width: 14, color: COLORS.ink, alpha: 0.28 });
    } else floor.circle(0, 0, lane.along * 0.8).fill({ color: COLORS.ink, alpha: 0.3 });
  }

  /** Fills up as the strike gets closer. */
  private drawCountdown(progress: number): void {
    const { floor, lane } = this;
    if (!this.moves) {
      floor.circle(0, 0, lane.along * progress).fill({ color: COLORS.warning, alpha: 0.45 });
      return;
    }
    floor.rect(-lane.along, -lane.across, 2 * lane.along * progress, 2 * lane.across).fill({ color: COLORS.warning, alpha: 0.4 });
    for (let x = -lane.along + 70; x < lane.along; x += 150) {
      floor.moveTo(x - 24, -34).lineTo(x + 12, 0).lineTo(x - 24, 34);
    }
    floor.stroke({ width: 13, color: COLORS.ink, alpha: 0.55, cap: "round", join: "round" });
  }

  /** It drops out of the sky over the last third of the warning and bursts where it lands. */
  private drawDrop({ progress, stage, y }: HazardPhase): void {
    const fall = stage === "active" ? 1 : Math.max(0, progress * 3 - 2);
    this.actor.visible = fall > 0;
    this.actor.y = y * this.unit - (1 - fall * fall) * 900;
    this.actor.alpha = stage === "active" ? Math.max(0, 1 - progress * 3) : 1;
    this.actor.scale.set(stage === "active" ? 1 + progress : 1);
    if (stage === "active") burst(this.floor, this.lane.along * (0.7 + 0.5 * Math.min(1, progress * 4)), COLORS.marigold, 14);
  }
}

/** Something that stays put is a lantern; something that travels is a wave if swimmers are immune to it, else a vehicle. */
function hazardActor(moves: boolean, swimmersSafe: boolean, along: number, across: number): Graphics {
  if (!moves) return lantern(along);
  return swimmersSafe ? wave(along, across) : vehicle(along, across);
}

/** A shared pickup seen from above, driving toward +x. */
function vehicle(along: number, across: number): Graphics {
  const g = new Graphics();
  g.roundRect(-along + 9, -across + 12, 2 * along, 2 * across, 18).fill({ color: COLORS.ink, alpha: 0.9 });
  for (const x of [-0.62, 0.56]) for (const side of [-1, 1]) g.roundRect(along * x - 22, side * across - 11, 44, 22, 7);
  g.fill(COLORS.ink);
  g.roundRect(-along, -across, 2 * along, 2 * across, 18).fill("#23897E").stroke({ width: 8, color: COLORS.ink });
  g.roundRect(-along + 12, -across + 13, along * 1.12, 2 * across - 26, 10).fill(COLORS.paper).stroke({ width: 6, color: COLORS.ink });
  for (let i = 1; i < 5; i++) g.moveTo(-along + 12 + (along * 1.12 * i) / 5, -across + 16).lineTo(-along + 12 + (along * 1.12 * i) / 5, across - 16);
  g.stroke({ width: 4, color: "#C9C2B0" });
  g.poly([along * 0.26, -across + 18, along * 0.5, -across + 26, along * 0.5, across - 26, along * 0.26, across - 18]).fill("#9CC3D6").stroke({ width: 6, color: COLORS.ink, join: "round" });
  for (const side of [-1, 1]) g.circle(along - 13, side * (across - 22), 9);
  g.fill(COLORS.warning).stroke({ width: 5, color: COLORS.ink });
  return g;
}

/** A wall of water rolling toward +x, with a row of foam in front. */
function wave(along: number, across: number): Graphics {
  const g = new Graphics();
  const crests = Math.max(3, Math.round(across / 34));
  const step = (2 * across) / crests;
  g.moveTo(-along, -across);
  g.lineTo(along * 0.5, -across);
  for (let i = 0; i < crests; i++) g.quadraticCurveTo(along * 1.5, -across + step * (i + 0.5), along * 0.5, -across + step * (i + 1));
  g.lineTo(-along, across).closePath().fill(COLORS.splash).stroke({ width: 8, color: COLORS.ink, join: "round" });
  for (let i = 0; i < crests; i++) {
    const y = -across + step * (i + 0.5);
    g.moveTo(along * 0.2, y - step * 0.28).quadraticCurveTo(along * 0.95, y, along * 0.2, y + step * 0.28);
  }
  g.stroke({ width: 8, color: COLORS.white, cap: "round" });
  return g;
}

/** A paper fair lantern, pivoted at its foot. */
function lantern(reach: number): Graphics {
  const size = Math.min(90, reach * 0.75);
  return new Graphics()
    .moveTo(0, -size * 2.7)
    .lineTo(0, -size * 2)
    .stroke({ width: 7, color: COLORS.ink })
    .roundRect(-size * 0.72, -size * 1.9, size * 1.44, size * 1.6, size * 0.6)
    .fill("#F07A28")
    .stroke({ width: 8, color: COLORS.ink })
    .moveTo(-size * 0.28, -size * 1.84)
    .quadraticCurveTo(-size * 0.48, -size * 1.1, -size * 0.28, -size * 0.36)
    .moveTo(size * 0.28, -size * 1.84)
    .quadraticCurveTo(size * 0.48, -size * 1.1, size * 0.28, -size * 0.36)
    .stroke({ width: 5, color: COLORS.ink })
    .rect(-size * 0.4, -size * 2.06, size * 0.8, size * 0.22)
    .rect(-size * 0.4, -size * 0.36, size * 0.8, size * 0.22)
    .fill(COLORS.marigold)
    .stroke({ width: 6, color: COLORS.ink });
}
