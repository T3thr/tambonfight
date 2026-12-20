import type { Vec2 } from "../core/math/vec2";
import type { DamageCause, MatchState, SimulationEvent } from "../core/sim/types";
import { keepSafe, toStage, type WorldView } from "./layout";
import { isShowpiece } from "./sticker-pose";
import { COLORS } from "./theme";

/**
 * Text that pops up in the arena: numbers, combos and the names of moves. PixiJS draws no text at all, because
 * its bitmap fonts break Thai vowels and tone marks. This is painted on a Canvas 2D layer over the stage.
 */
interface Callout {
  kind: "number" | "shout" | "move";
  text: string;
  /** World position. */
  at: Vec2;
  color: string;
  size: number;
  age: number;
  life: number;
  /** Numbers of one burst add up while the first is still fresh. */
  entityId: number;
  amount: number;
}

const MERGE_SECONDS = 0.14;
const MAX_CALLOUTS = 24;
const CAUSE_COLORS: Partial<Record<DamageCause, string>> = {
  ability: COLORS.marigold,
  projectile: COLORS.marigold,
  wall_slam: COLORS.vermilion,
  pinball: COLORS.warning,
};

interface Anchor {
  at: Vec2;
  height: number;
  isFighter: boolean;
}

export class Callouts {
  readonly live: Callout[] = [];

  react(event: SimulationEvent, { registry }: MatchState, anchorOf: (entityId: number) => Anchor | null): void {
    switch (event.type) {
      case "DAMAGE":
        return this.onDamage(event, anchorOf);
      case "WALL_SLAM":
        return this.shout("โป้ง!", event.at, COLORS.marigold, 92, event.entityId);
      case "PINBALL_BOUNCE":
        if (event.chain >= 2) this.shout(`x${event.chain}`, event.at, COLORS.warning, 64 + event.chain * 10, event.entityId);
        return;
      case "DODGE":
        return this.shoutOver(event.entityId, anchorOf, "หลบ!", COLORS.paper, 52);
      case "PURGE":
        return this.shoutOver(event.entityId, anchorOf, "ล้างบัฟ!", COLORS.splash, 56);
      case "KO":
        if (anchorOf(event.entityId)?.isFighter) this.shoutOver(event.entityId, anchorOf, "น็อก!", COLORS.vermilion, 96);
        return;
      case "ABILITY_TELEGRAPH":
      case "ABILITY_CAST":
        return this.onAbility(event, registry, anchorOf);
    }
  }

  private onDamage(event: Extract<SimulationEvent, { type: "DAMAGE" }>, anchorOf: (entityId: number) => Anchor | null): void {
    const anchor = anchorOf(event.entityId);
    // One point of poison a second is for the bar, not for the arena.
    if (!anchor || event.cause === "status") return;
    const fresh = this.live.find(({ age, entityId, kind }) => kind === "number" && entityId === event.entityId && age < MERGE_SECONDS);
    if (fresh) {
      fresh.amount += event.amount;
      fresh.text = `${fresh.amount}`;
      fresh.size = numberSize(fresh.amount, anchor.isFighter);
      if (CAUSE_COLORS[event.cause]) fresh.color = CAUSE_COLORS[event.cause]!;
      return;
    }
    const side = event.tick % 2 === 0 ? 0.35 : -0.35;
    this.add({
      kind: "number",
      text: `${event.amount}`,
      at: { x: anchor.at.x + side, y: anchor.at.y - anchor.height * 0.55 },
      color: CAUSE_COLORS[event.cause] ?? COLORS.white,
      size: numberSize(event.amount, anchor.isFighter),
      life: 0.75,
      entityId: event.entityId,
      amount: event.amount,
    });
  }

  private onAbility(
    event: Extract<SimulationEvent, { type: "ABILITY_TELEGRAPH" | "ABILITY_CAST" }>,
    registry: MatchState["registry"],
    anchorOf: (entityId: number) => Anchor | null,
  ): void {
    // A big move is announced while it winds up, any other when it goes off.
    if (event.type === "ABILITY_TELEGRAPH" && !event.cinematic) return;
    const ability = registry.abilities.find(({ id }) => id === event.abilityId);
    const anchor = anchorOf(event.entityId);
    if (!ability || !anchor || !isShowpiece(ability)) return;
    // A trail only follows the dash, which has been announced already. An overflow was while it wound up.
    if (event.type === "ABILITY_CAST" && (ability.delivery.kind === "trail" || ability.trigger.kind === "overflow")) return;
    const big = event.type === "ABILITY_TELEGRAPH";
    this.add({
      kind: "move",
      text: ability.nameTh,
      at: { x: anchor.at.x, y: anchor.at.y - anchor.height - 0.35 },
      color: big ? COLORS.marigold : COLORS.paper,
      size: big ? 50 : 34,
      life: big ? 1.5 : 1,
      entityId: event.entityId,
      amount: 0,
    });
  }

  private shoutOver(entityId: number, anchorOf: (entityId: number) => Anchor | null, text: string, color: string, size: number): void {
    const anchor = anchorOf(entityId);
    if (anchor) this.shout(text, { x: anchor.at.x, y: anchor.at.y - anchor.height * 0.8 }, color, size, entityId);
  }

  private shout(text: string, at: Vec2, color: string, size: number, entityId: number): void {
    this.add({ kind: "shout", text, at, color, size, life: 0.85, entityId, amount: 0 });
  }

  private add(callout: Omit<Callout, "age">): void {
    this.live.push({ ...callout, age: 0 });
    if (this.live.length > MAX_CALLOUTS) this.live.shift();
  }

  advance(seconds: number): void {
    for (const callout of this.live) callout.age += seconds;
    const alive = this.live.filter(({ age, life }) => age < life);
    this.live.splice(0, this.live.length, ...alive);
  }
}

const numberSize = (amount: number, isFighter: boolean) => (isFighter ? Math.min(76, 38 + amount * 1.3) : 30);

/* ─── Canvas 2D ────────────────────────────────────────────── */

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A callout swells past full size as it appears, then settles. */
function popOf(t: number, calm: boolean): number {
  if (calm) return 1;
  if (t < 0.12) return 0.6 + (t / 0.12) * 0.55;
  if (t < 0.22) return 1.15 - ((t - 0.12) / 0.1) * 0.15;
  return 1;
}

/** Numbers and shouts float up as they age; a move's name stays put. */
function riseOf(kind: Callout["kind"], t: number, calm: boolean): number {
  if (kind === "move") return 0;
  return (calm ? 20 : 64) * (1 - (1 - t) ** 2);
}

/** Words at the same spot stack up, or none could be read. Near the top there is only room below. */
function unstack(spot: Vec2, halfW: number, halfH: number, taken: Box[]): void {
  for (const other of taken) {
    if (Math.abs(spot.x - other.x) >= halfW + other.w || Math.abs(spot.y - other.y) >= halfH + other.h) continue;
    const above = other.y - other.h - halfH - 6;
    spot.y = keepSafe({ x: spot.x, y: above }, halfW, halfH).y === above ? above : other.y + other.h + halfH + 6;
  }
  taken.push({ x: spot.x, y: spot.y, w: halfW, h: halfH });
}

/** The plate under a move's name, or the outline around other text. Leaves the fill set for the text itself. */
function paintBacking(context: CanvasRenderingContext2D, kind: Callout["kind"], text: string, size: number, halfW: number, color: string): void {
  if (kind === "move") {
    const [w, h] = [halfW * 2, size * 1.5];
    context.fillStyle = COLORS.ink;
    context.fillRect(-halfW + 6, -h / 2 + 7, w, h);
    context.fillStyle = color;
    context.fillRect(-halfW, -h / 2, w, h);
    context.lineWidth = 4;
    context.strokeStyle = COLORS.ink;
    context.strokeRect(-halfW, -h / 2, w, h);
    context.fillStyle = COLORS.ink;
  } else {
    context.lineWidth = size * 0.26;
    context.strokeStyle = COLORS.ink;
    context.strokeText(text, 0, size * 0.34);
    context.fillStyle = color;
  }
}

/** Paint in logical stage pixels: scale the context beforehand. `presence` below 1 fades them out of the way of a cut-in. */
export function paintCallouts(context: CanvasRenderingContext2D, callouts: readonly Callout[], view: WorldView, calm: boolean, presence = 1): void {
  if (presence <= 0) return;
  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  context.lineJoin = "round";
  const taken: Box[] = [];

  for (const { age, at, color, kind, life, size, text } of callouts) {
    const t = age / life;
    const pop = popOf(t, calm);
    const rise = riseOf(kind, t, calm);
    context.font = `${kind === "move" ? 700 : 900} ${size}px Kanit`;
    const metrics = context.measureText(text);
    const pad = kind === "move" ? size * 0.5 : 10;
    const [halfW, halfH] = [metrics.width / 2 + pad, size * 0.78];
    const anchor = toStage(view, at);
    const spot = keepSafe({ x: anchor.x, y: anchor.y - rise }, halfW, halfH);
    if (kind !== "number") unstack(spot, halfW, halfH, taken);

    context.save();
    context.globalAlpha = presence * (t < 0.75 ? 1 : (1 - t) / 0.25);
    context.translate(spot.x, spot.y);
    if (kind === "shout" && !calm) context.rotate(-0.12);
    context.scale(pop, pop);
    paintBacking(context, kind, text, size, halfW, color);
    context.fillText(text, 0, size * 0.34);
    context.restore();
  }
}
