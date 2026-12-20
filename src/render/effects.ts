import { Container, Graphics } from "pixi.js";
import { hasTag } from "../core/gas/tags";
import { createRng, nextFloat, type Rng } from "../core/math/random";
import type { Vec2 } from "../core/math/vec2";
import type { Field, MatchState, Projectile, SimulationEvent } from "../core/sim/types";
import { burst, cracks, dashes, ellipsePoints } from "./shapes";
import type { Frame, StickerRig } from "./sticker-rig";
import { COLORS, teamColor } from "./theme";

/** A short animation. `draw` gets the share of its life that is over. */
interface Effect {
  view: Container;
  age: number;
  life: number;
  draw: (progress: number) => void;
}

/** Older ones give way, so that a royale full of sparks cannot slow the stage down. */
const MAX_EFFECTS = 160;

const out = (t: number) => 1 - (1 - t) ** 3;
const around = (angle: number, reach: number): Vec2 => ({ x: Math.cos(angle) * reach, y: Math.sin(angle) * reach });

/** Everything short-lived, and the things abilities leave in the arena. */
export class Effects {
  /** Zones, trails and cracks: under the stickers. */
  readonly ground = new Container();
  /** Projectiles, flashes, smoke and sparks: over them. */
  readonly air = new Container();
  private effects: Effect[] = [];
  private readonly shots = new Map<number, Graphics>();
  private readonly fields = new Map<number, { view: Container; age: number }>();
  /** Its own stream: the match's streams are not for decoration. */
  private readonly rng: Rng = createRng("effects");

  constructor(private readonly unit: number) {}

  private random(min: number, max: number): number {
    return min + (max - min) * nextFloat(this.rng);
  }

  private add(layer: Container, view: Container, at: Vec2, life: number, draw: Effect["draw"]): void {
    view.position.set(at.x * this.unit, at.y * this.unit);
    layer.addChild(view);
    this.effects.push({ view, age: 0, life, draw });
    draw(0);
    if (this.effects.length > MAX_EFFECTS) this.effects.shift()!.view.destroy({ children: true });
  }

  /* ─── Building blocks ────────────────────────────────────── */

  private flash(at: Vec2, radius: number, fill: string = COLORS.marigold, life = 0.24): void {
    const g = burst(new Graphics({ rotation: this.random(0, 3) }), radius, fill);
    burst(g, radius * 0.55, COLORS.white);
    this.add(this.air, g, at, life, (t) => {
      g.scale.set(0.45 + 0.75 * out(Math.min(1, t * 2.4)));
      g.alpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
    });
  }

  private sparks(at: Vec2, count: number, reach: number, color: string, towards: number | null = null): void {
    for (let i = 0; i < count; i++) {
      const angle = towards === null ? this.random(0, 2 * Math.PI) : towards + this.random(-0.9, 0.9);
      const far = reach * this.random(0.6, 1.2);
      const g = new Graphics({ rotation: angle }).roundRect(-13, -5, 26, 10, 5).fill(color).stroke({ width: 4, color: COLORS.ink });
      this.add(this.air, g, at, this.random(0.22, 0.4), (t) => {
        const { x, y } = around(angle, far * out(t));
        g.position.set(at.x * this.unit + x, at.y * this.unit + y);
        g.scale.set(1 - t);
      });
    }
  }

  private smoke(at: Vec2, count: number, reach: number, color: string = COLORS.smoke): void {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * 2 * Math.PI + this.random(-0.3, 0.3);
      const size = this.random(16, 30);
      const g = new Graphics().circle(0, 0, size).fill(color).stroke({ width: 5, color: COLORS.ink });
      this.add(this.air, g, at, this.random(0.34, 0.55), (t) => {
        const { x, y } = around(angle, reach * out(t));
        g.position.set(at.x * this.unit + x, at.y * this.unit + y - 20 * t);
        g.scale.set(t < 0.3 ? 0.5 + t * 1.8 : 1.04 * (1 - (t - 0.3) / 0.7));
      });
    }
  }

  private shards(at: Vec2): void {
    for (let i = 0; i < 9; i++) {
      const angle = this.random(0, 2 * Math.PI);
      const far = this.random(50, 130);
      const spin = this.random(-9, 9);
      const [w, h] = [this.random(12, 26), this.random(8, 14)];
      const g = new Graphics().rect(-w, -h, 2 * w, 2 * h).fill(i % 2 ? COLORS.wood : COLORS.woodDark).stroke({ width: 5, color: COLORS.ink, join: "round" });
      this.add(this.air, g, at, this.random(0.45, 0.75), (t) => {
        const { x, y } = around(angle, far * out(t));
        g.position.set(at.x * this.unit + x, at.y * this.unit + y - Math.sin(t * Math.PI) * 46);
        g.rotation = spin * t;
        g.alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      });
    }
  }

  /** What a slam leaves on the wall. It spreads away from the surface and fades slowly. */
  private wallCrack(at: Vec2, normal: Vec2, damage: number, name: string): void {
    const inward = Math.atan2(normal.y, normal.x);
    const g = new Graphics();
    const reach = Math.min(130, 64 + damage * 3);
    cracks(g, name, 6, reach, inward, Math.PI * 0.95).stroke({ width: 9, color: COLORS.ink, cap: "round", join: "round" });
    cracks(g, name, 6, reach * 0.9, inward, Math.PI * 0.95).stroke({ width: 3, color: COLORS.paper, cap: "round", join: "round" });
    this.add(this.ground, g, at, 2.6, (t) => {
      g.scale.set(out(Math.min(1, t * 16)));
      g.alpha = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
    });
  }

  /** The sweep of a burst: a full circle or the slice in front of the caster. */
  private sweep(at: Vec2, aim: Vec2, radius: number, degrees: number, color: string): void {
    const g = new Graphics();
    const half = (degrees * Math.PI) / 360;
    const heading = Math.atan2(aim.y, aim.x);
    this.add(this.ground, g, at, 0.3, (t) => {
      const r = radius * this.unit * (0.55 + 0.45 * out(Math.min(1, t * 2)));
      g.clear();
      if (degrees >= 360) g.circle(0, 0, r);
      else g.moveTo(0, 0).arc(0, 0, r, heading - half, heading + half).lineTo(0, 0);
      g.fill({ color: COLORS.white, alpha: 0.5 }).stroke({ width: 9, color, join: "round" });
      g.alpha = 1 - t * t;
    });
  }

  private line(from: Vec2, to: Vec2, color: string, life: number, zigzag: boolean): void {
    const g = new Graphics();
    const end = { x: (to.x - from.x) * this.unit, y: (to.y - from.y) * this.unit };
    const span = Math.hypot(end.x, end.y);
    if (span < 1) return;
    const side = { x: -end.y / span, y: end.x / span };
    const bends = zigzag ? 6 : 1;
    const points = Array.from({ length: bends + 1 }, (_, i) => {
      const share = i / bends;
      const sign = i % 2 ? 1 : -1;
      const off = zigzag && share > 0 && share < 1 ? sign * this.random(8, 18) : 0;
      return { x: end.x * share + side.x * off, y: end.y * share + side.y * off };
    });
    const trace = () => {
      if (!zigzag) return dashes(g, points, 26, 18);
      g.moveTo(0, 0);
      for (const { x, y } of points) g.lineTo(x, y);
      return g;
    };
    trace().stroke({ width: 13, color: COLORS.ink, cap: "round", join: "round" });
    trace().stroke({ width: 6, color, cap: "round", join: "round" });
    this.add(this.air, g, from, life, (t) => (g.alpha = 1 - t * t));
  }

  /* ─── Events ─────────────────────────────────────────────── */

  react(event: SimulationEvent, state: MatchState, rigs: ReadonlyMap<number, StickerRig>): void {
    const whereIs = (entityId: number) => rigs.get(entityId)?.at;
    switch (event.type) {
      case "WALL_SLAM":
        this.wallCrack(event.at, event.normal, event.damage, `${event.tick}:${event.entityId}`);
        this.flash(event.at, 78);
        this.sparks(event.at, 7, 130, COLORS.paper, Math.atan2(event.normal.y, event.normal.x));
        break;
      case "PINBALL_BOUNCE": {
        this.sparks(event.at, 4 + event.chain * 2, 70 + event.chain * 22, COLORS.warning);
        const [carrier, target] = [whereIs(event.carrierId), whereIs(event.entityId)];
        if (carrier && target) this.line(carrier, target, COLORS.warning, 0.28, true);
        break;
      }
      case "BODY_COLLISION":
        if (event.speed > 3) this.sparks(event.at, Math.min(6, Math.round(event.speed * 0.6)), 48 + event.speed * 5, COLORS.paper);
        break;
      case "WALL_BOUNCE":
        if (event.speed > 4.5) this.smoke(event.at, 2, 26);
        break;
      case "ABILITY_CAST":
        this.onCast(event, state);
        break;
      case "PROJECTILE_SPAWN":
        this.shots.set(event.projectileId, this.air.addChild(drawShot(event, this.unit)));
        break;
      case "PROJECTILE_HIT":
        this.sparks(event.at, 3, 60, COLORS.marigold);
        break;
      case "PROJECTILE_BLOCKED":
        this.sparks(event.at, 3, 52, COLORS.paper, Math.atan2(event.normal.y, event.normal.x));
        break;
      case "FIELD_SPAWN":
        this.onFieldSpawn(event, state);
        break;
      case "FIELD_EXPIRE":
        this.onFieldExpire(event);
        break;
      case "BLINK":
        this.line(event.from, event.to, COLORS.paper, 0.6, false);
        this.smoke(event.from, 8, 70);
        this.smoke(event.to, 6, 54);
        break;
      case "SPAWN":
        this.smoke(event.at, 4, 34);
        break;
      case "EXPIRE":
        this.smoke(event.at, 5, 36);
        break;
      case "PROMOTE": {
        const at = whereIs(event.entityId);
        if (at) this.sparks(at, 5, 54, COLORS.marigold);
        break;
      }
      case "DODGE": {
        const at = whereIs(event.entityId);
        if (at) this.smoke(at, 5, 52);
        break;
      }
      case "PURGE": {
        const at = whereIs(event.entityId);
        if (at) this.sparks(at, 10, 96, COLORS.splash);
        break;
      }
      case "KO":
        this.onKo(event, rigs.get(event.entityId)?.isFighter);
        break;
      case "MATCH_END":
        this.dropShots();
        break;
      case "PROP_SHATTER":
        this.flash(event.at, 60, COLORS.paper, 0.18);
        this.shards(event.at);
        break;
    }
  }

  private onCast(event: Extract<SimulationEvent, { type: "ABILITY_CAST" }>, state: MatchState): void {
    const ability = state.registry.abilities.find(({ id }) => id === event.abilityId);
    const caster = state.bodies.find(({ entityId }) => entityId === event.entityId);
    if (!ability || !caster) return;
    const { delivery } = ability;
    if (delivery.kind === "burst") this.sweep(event.at, event.aim, delivery.radius, delivery.arcDegrees, COLORS.marigold);
    if (delivery.kind === "dash") this.smoke(event.at, 5, 48);
    if (delivery.kind === "projectiles") {
      const muzzle = { x: event.at.x + event.aim.x * caster.stats.radius, y: event.at.y + event.aim.y * caster.stats.radius };
      this.flash(delivery.spreadDegrees >= 360 ? event.at : muzzle, delivery.spreadDegrees >= 360 ? 120 : 58);
    }
  }

  private onFieldSpawn(event: Extract<SimulationEvent, { type: "FIELD_SPAWN" }>, state: MatchState): void {
    const field = state.fields.find(({ entityId }) => entityId === event.fieldId);
    if (!field) return;
    const view = this.ground.addChild(drawField(field, this.unit));
    const runner = event.kind === "trail" && state.bodies.find(({ entityId }) => entityId === field.cast.casterId);
    if (runner) view.rotation = Math.atan2(runner.heading.y, runner.heading.x);
    this.fields.set(event.fieldId, { view, age: 0 });
  }

  private onFieldExpire(event: Extract<SimulationEvent, { type: "FIELD_EXPIRE" }>): void {
    const field = this.fields.get(event.fieldId);
    if (!field) return;
    this.fields.delete(event.fieldId);
    const { view } = field;
    this.add(this.ground, view, event.at, 0.22, (t) => {
      view.alpha = 1 - t;
      view.scale.set(1 - 0.3 * t);
    });
  }

  private onKo(event: Extract<SimulationEvent, { type: "KO" }>, isFighter: boolean | undefined): void {
    this.flash(event.at, isFighter ? 130 : 56, isFighter ? COLORS.vermilion : COLORS.marigold, isFighter ? 0.36 : 0.2);
    this.smoke(event.at, isFighter ? 9 : 4, isFighter ? 100 : 40);
  }

  /** The kernel stops with them in mid-air. */
  private dropShots(): void {
    for (const view of this.shots.values()) view.destroy();
    this.shots.clear();
  }

  /* ─── Every frame ────────────────────────────────────────── */

  draw({ alpha, calm, seconds, state, time }: Frame): void {
    this.effects = this.effects.filter((effect) => {
      effect.age += seconds;
      if (effect.age >= effect.life) {
        effect.view.destroy({ children: true });
        return false;
      }
      effect.draw(effect.age / effect.life);
      return true;
    });

    const flying = new Map(state.projectiles.map((shot) => [shot.entityId, shot]));
    for (const [id, view] of this.shots) {
      const shot = flying.get(id);
      if (shot) view.position.copyFrom(shotPosition(shot, alpha, this.unit));
      else {
        view.destroy();
        this.shots.delete(id);
      }
    }

    const live = new Map(state.fields.map((field) => [field.entityId, field]));
    for (const [id, field] of this.fields) {
      field.age += seconds;
      const left = live.get(id)?.ticksLeft ?? 0;
      const arrival = Math.min(1, field.age / 0.2);
      // A last-second flicker, so that it is no surprise when the zone goes.
      field.view.alpha = left < 45 && !calm ? 0.65 + 0.35 * Math.sin(time * 24) : 1;
      field.view.scale.set(0.5 + 0.5 * out(arrival));
    }
  }
}

/** Between its last two positions. It flies straight, so its velocity is enough to find the earlier one. */
function shotPosition({ position, velocity }: Projectile, alpha: number, unit: number): Vec2 {
  const behind = (1 - alpha) / 60;
  return { x: (position.x - velocity.x * behind) * unit, y: (position.y - velocity.y * behind) * unit };
}

function drawShot({ at, radius, teamId, velocity }: Extract<SimulationEvent, { type: "PROJECTILE_SPAWN" }>, unit: number): Graphics {
  const r = Math.max(9, radius * unit);
  // Long enough to read as a streak of light. A short one looks like a pill.
  const tail = r + Math.hypot(velocity.x, velocity.y) * 6;
  return new Graphics({ x: at.x * unit, y: at.y * unit, rotation: Math.atan2(velocity.y, velocity.x) })
    .roundRect(-tail, -r, tail + r, 2 * r, r)
    .fill(teamColor(teamId))
    .stroke({ width: 6, color: COLORS.ink })
    .roundRect(-tail * 0.7, -r * 0.45, tail * 0.7 + r * 0.6, r * 0.9, r * 0.45)
    .fill(COLORS.white);
}

/** What an ability left on the ground, told apart by its tags. */
function drawField({ cast, collider }: Field, unit: number): Container {
  const { ability, teamId } = cast;
  const view = new Container({ x: collider.x * unit, y: collider.y * unit });
  const g = view.addChild(new Graphics());
  const r = collider.r * unit;
  const color = teamColor(teamId);

  if (ability.delivery.kind === "trail") {
    g.circle(0, 0, r).fill({ color, alpha: 0.2 });
    for (const [y, w] of [[-0.42, 0.5], [0, 0.78], [0.42, 0.5]] as const) g.moveTo(-r * w, r * y).lineTo(r * w, r * y);
    g.stroke({ width: 7, color: COLORS.white, alpha: 0.85, cap: "round" });
    return view;
  }
  if (hasTag(ability.tags, "trait.toxin")) {
    const edge = ellipsePoints(1, 1, 64).map(({ x, y }, i) => {
      const reach = r * (0.95 + 0.05 * Math.sin((i * Math.PI) / 6.4) + 0.03 * Math.sin((i * Math.PI) / 3.2 + 1));
      return { x: x * reach, y: y * reach };
    });
    g.poly(edge).fill({ color: COLORS.toxin, alpha: 0.86 }).stroke({ width: 8, color: COLORS.ink, join: "round" });
    g.poly(edge.map(({ x, y }) => ({ x: x * 0.8 - r * 0.04, y: y * 0.76 - r * 0.05 }))).fill({ color: COLORS.toxinLight, alpha: 0.8 });
    for (const [x, y, size] of [[-0.4, -0.2, 0.12], [0.3, 0.34, 0.16], [0.42, -0.38, 0.09], [-0.18, 0.46, 0.08]] as const) g.circle(x * r, y * r, size * r);
    g.fill(COLORS.paper).stroke({ width: 5, color: COLORS.ink });
    dashes(g, ellipsePoints(r * 1.07), 22, 16).stroke({ width: 6, color });
    return view;
  }

  g.circle(0, 0, r).fill({ color: hasTag(ability.tags, "trait.checkpoint") ? COLORS.warning : color, alpha: 0.28 });
  dashes(g, ellipsePoints(r), 30, 18).stroke({ width: 13, color: COLORS.ink });
  dashes(g, ellipsePoints(r), 30, 18).stroke({ width: 7, color });
  if (hasTag(ability.tags, "trait.checkpoint")) view.addChild(drawBarrier(r));
  return view;
}

/** Rubber cones around a striped barrier. */
function drawBarrier(r: number): Graphics {
  const g = new Graphics();
  const w = r * 0.86;
  for (const x of [-w * 0.7, w * 0.7]) g.rect(x - 6, -10, 12, 48);
  g.fill(COLORS.ink);
  g.roundRect(-w, -26, 2 * w, 36, 8).fill(COLORS.paper).stroke({ width: 7, color: COLORS.ink });
  const stripe = w / 4;
  for (let x = -w + 12; x < w - stripe; x += stripe * 1.7) g.poly([x, 7, x + stripe * 0.5, -23, x + stripe, -23, x + stripe * 0.5, 7]);
  g.fill(COLORS.vermilion);
  for (let i = 0; i < 6; i++) {
    const { x, y } = around((i / 6) * 2 * Math.PI + Math.PI / 6, r * 0.92);
    g.poly([x - 7, y - 34, x + 7, y - 34, x + 19, y + 8, x - 19, y + 8]).fill("#F07A28").stroke({ width: 6, color: COLORS.ink, join: "round" });
    g.poly([x - 11, y - 18, x + 11, y - 18, x + 14, y - 7, x - 14, y - 7]).fill(COLORS.paper);
  }
  return g;
}
