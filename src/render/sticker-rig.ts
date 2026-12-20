import { Container, Graphics, Sprite } from "pixi.js";
import { hasTag } from "../core/gas/tags";
import type { Vec2 } from "../core/math/vec2";
import type { AbilityDef } from "../core/schema/gas";
import type { Body, MatchState, SimulationEvent } from "../core/sim/types";
import { dashes, ellipsePoints } from "./shapes";
import { nextMoment, PIVOT, stickerState, type Moment, type StickerState } from "./sticker-pose";
import type { StickerSet } from "./stickers";
import { COLORS } from "./theme";

/** Everything about the frame being drawn that is not in the match state. */
export interface Frame {
  state: MatchState;
  /** How far the picture is between the last two ticks. */
  alpha: number;
  seconds: number;
  time: number;
  /** The viewer asked for less motion. */
  calm: boolean;
}

/** The feet, as a share of the hitbox radius below its centre. */
const FEET = 0.72;
/** Seconds a knocked-out fighter stays on the ground while the match goes on. */
const LIE_SECONDS = 1.5;
const FADE_SECONDS = 0.4;
const FLASH_SECONDS = 0.13;

/** Stage pixels per world unit on a duel map. On a squad map everything is smaller, and stickers make up half of it. */
const DUEL_UNIT = 1000 / 12;

/** Canvas size in world units. Fighters grow a little less than their hitbox, or the cat would be lost beside the hippo. */
const canvasSize = (radius: number, unit: number, isSummon: boolean) =>
  (isSummon ? 4.6 * radius : 1.08 + 2.9 * radius) * Math.sqrt(DUEL_UNIT / unit);

type Kind = "fighter" | "pack" | "guard" | "decoy";

function kindOf({ summon, tags }: Body, ownerTags: readonly string[] | null): Kind {
  if (!summon) return "fighter";
  if (summon.decoy) return "decoy";
  // A bodyguard carries tags of its own. A pack shares its owner's, protector or not.
  return hasTag(tags, "trait.protector") && !(ownerTags && hasTag(ownerTags, "trait.protector")) ? "guard" : "pack";
}

/** A pack is dimmed and a decoy washed out, so that the fighter stands out. */
function artTint(kind: Kind): string {
  if (kind === "pack") return "#7B8196";
  if (kind === "decoy") return "#D5DCE6";
  return COLORS.white;
}

/**
 * One fighter or summon: a still picture that squashes, leans, hops and flips. It reads its body after every
 * tick and never writes to it.
 */
export class StickerRig {
  readonly view = new Container();
  readonly entityId: number;
  readonly teamId: number;
  readonly isFighter: boolean;
  /** Where the hitbox centre is drawn, in world units. */
  readonly at: Vec2;
  /** The top of the sticker above that point, in world units. */
  readonly height: number;

  private readonly under = new Graphics();
  private readonly over = new Graphics();
  private readonly sticker = new Container();
  private readonly rim = new Sprite();
  private readonly art = new Sprite();
  private readonly flash = new Sprite();
  private readonly kind: Kind;
  private readonly radius: number;
  private readonly size: number;

  private from: Vec2;
  private to: Vec2;
  private heading: Vec2;
  private speed = 0;
  private shown: StickerState | null = null;
  private moment: Moment | null = null;
  private facing: number;
  private facingTo: 1 | -1;
  private lean = 0;
  private stride = 0;
  private squash = 0;
  private squashSpeed = 0;
  private flashLeft = 0;
  private telegraph: { castId: number; ticks: number } | null = null;
  private fallenFor: number | null = null;
  private won = false;
  private stays = false;
  private arrival = 0;

  constructor(
    body: Body,
    private readonly stickers: StickerSet,
    private readonly color: string,
    private readonly unit: number,
    ownerTags: readonly string[] | null,
  ) {
    this.entityId = body.entityId;
    this.teamId = body.teamId;
    this.isFighter = body.summon === null;
    this.kind = kindOf(body, ownerTags);
    this.radius = body.stats.radius;
    this.size = canvasSize(this.radius, unit, this.kind === "pack" || this.kind === "guard");
    this.height = this.size * 0.72 - this.radius * FEET;
    this.at = { ...body.position };
    this.from = body.position;
    this.to = body.position;
    this.heading = body.heading;
    this.facingTo = body.heading.x < 0 ? -1 : 1;
    this.facing = this.facingTo;

    for (const part of [this.rim, this.art, this.flash]) part.anchor.set(PIVOT.x, PIVOT.y);
    this.art.tint = artTint(this.kind);
    this.art.alpha = this.kind === "decoy" ? 0.6 : 1;
    this.rim.alpha = this.kind === "decoy" ? 0.45 : 1;
    this.flash.alpha = 0;
    this.sticker.addChild(this.rim, this.art, this.flash);
    this.view.addChild(this.under, this.sticker, this.over);
    this.show("idle");
  }

  private show(state: StickerState): void {
    if (state === this.shown) return;
    this.shown = state;
    const { art, rim } = this.stickers[state];
    this.art.texture = art;
    this.rim.texture = rim;
    this.flash.texture = rim;
    const pixels = this.size * this.unit;
    for (const part of [this.rim, this.art, this.flash]) part.setSize(pixels);
  }

  /* ─── After a tick ───────────────────────────────────────── */

  observe(body: Body): void {
    this.from = this.to;
    this.to = body.position;
    this.heading = body.heading;
    this.speed = Math.hypot(body.velocity.x, body.velocity.y);
  }

  /** An event in which this one has the leading part. */
  react(event: SimulationEvent, abilities: readonly AbilityDef[]): void {
    this.moment = nextMoment(this.moment, event, abilities);
    switch (event.type) {
      case "WALL_BOUNCE":
        this.kick(Math.min(3.2, event.speed * 0.5));
        break;
      case "WALL_SLAM":
        this.kick(6);
        this.flashLeft = FLASH_SECONDS;
        break;
      case "DAMAGE":
        if (event.cause === "status") break;
        this.flashLeft = FLASH_SECONDS;
        this.kick(Math.min(4.5, 1.5 + event.amount * 0.15));
        break;
      case "ABILITY_TELEGRAPH":
        this.telegraph = { castId: event.castId, ticks: event.ticks };
        break;
      case "ABILITY_CAST":
        this.kick(-3);
        break;
      case "PROMOTE":
        this.kick(-4);
        break;
      case "BLINK":
        // A jump, not a move: nothing may be drawn on the way.
        this.from = event.to;
        this.to = event.to;
        this.arrival = 0;
        break;
    }
  }

  fall(): void {
    this.fallenFor = 0;
    this.kick(5);
    this.flashLeft = FLASH_SECONDS;
  }

  /** The match is over: whoever is still in the picture stays in it for the banner. */
  finish(won: boolean): void {
    this.won = won;
    this.stays = this.fallenFor === null || this.fallenFor < LIE_SECONDS;
  }

  /** Positive flattens, negative stretches. The spring does the rest. */
  kick(force: number): void {
    this.squashSpeed += force;
  }

  /* ─── Every frame ────────────────────────────────────────── */

  /** Returns false once there is nothing left to draw. */
  draw({ alpha, calm, seconds, state, time }: Frame, body: Body | null): boolean {
    const { radius, unit } = this;
    const still = calm ? 0.35 : 1;
    if (this.fallenFor !== null) {
      this.fallenFor += seconds;
      if (!this.stays && this.fallenFor > LIE_SECONDS + FADE_SECONDS) return false;
    }

    this.at.x = this.from.x + (this.to.x - this.from.x) * alpha;
    this.at.y = this.from.y + (this.to.y - this.from.y) * alpha;
    this.view.position.set(this.at.x * unit, (this.at.y + radius * FEET) * unit);
    this.view.zIndex = this.view.y;

    const stunned = body?.statuses.some(({ def }) => def.blocksCasting) ?? false;
    const windup = body?.windups.find(({ cast }) => cast.castId === this.telegraph?.castId) ?? null;
    const pose = stickerState({
      moment: this.moment,
      tick: state.tick,
      stunned,
      charging: windup !== null,
      won: this.won,
      fallen: this.fallenFor !== null,
    });
    this.show(pose);

    this.animate(seconds, time, still, pose, body);
    this.drawUnder(windup ? 1 - windup.ticksLeft / Math.max(1, this.telegraph!.ticks) : null, time, calm);
    this.drawOver(body, stunned, time, calm);
    return true;
  }

  private animate(seconds: number, time: number, still: number, pose: StickerState, body: Body | null): void {
    const { sticker, unit } = this;
    const moving = body?.immobileTicks === 0 ? Math.min(1.6, this.speed / Math.max(0.1, body.stats.cruiseSpeed)) : 0;

    // A dead zone, or a fighter going straight up would flicker from side to side.
    if (Math.abs(this.heading.x) > 0.22) this.facingTo = this.heading.x < 0 ? -1 : 1;
    this.facing += (this.facingTo - this.facing) * Math.min(1, seconds * 22);

    this.springSquash(seconds);
    const squash = Math.max(-0.24, Math.min(0.36, this.squash * 1.5)) * still;

    this.stride += seconds * (pose === "win" ? 1.5 : 2.1) * (pose === "win" ? 1 : moving);
    const beat = Math.abs(Math.sin(this.stride * Math.PI));
    const hop = beat * (pose === "win" ? 0.42 : 0.15) * still * (pose === "ko" ? 0 : 1);
    const cheer = pose === "win" ? 1 : 0;
    const landing = pose === "ko" || pose === "charge" ? 0 : (1 - beat) ** 4 * 0.09 * Math.min(1, moving + cheer) * still;

    const leanTo = pose === "idle" || pose === "skill" ? this.heading.x * Math.min(0.2, 0.1 * moving) * still : 0;
    this.lean += (leanTo - this.lean) * Math.min(1, seconds * 12);
    const tremble = pose === "charge" ? Math.sin(time * 70) * 0.02 * still : 0;

    // A knockout throws it up once, and it settles where it fell.
    const toss = this.fallenFor === null ? 0 : Math.max(0, Math.sin(Math.min(1, this.fallenFor / 0.42) * Math.PI)) * 0.8 * still;
    this.arrival = Math.min(1, this.arrival + seconds * 7);
    const grown = 0.5 + 0.5 * this.arrival;

    sticker.y = -(hop + toss) * unit;
    sticker.rotation = this.lean + tremble;
    sticker.scale.set(this.facing * grown * (1 + (squash + landing) * 0.8), grown * (1 - squash - landing));
    this.fadeFlash(seconds);
  }

  /** Stiff and a little underdamped, stepped finely so that a slow frame cannot blow it up. */
  private springSquash(seconds: number): void {
    for (let left = seconds; left > 1e-9; left -= 1 / 120) {
      const step = Math.min(left, 1 / 120);
      this.squashSpeed += (-620 * this.squash - 22 * this.squashSpeed) * step;
      this.squash += this.squashSpeed * step;
    }
  }

  /** The hit flash dies down, and a knocked-out sticker fades once it has lain long enough. */
  private fadeFlash(seconds: number): void {
    this.flashLeft = Math.max(0, this.flashLeft - seconds);
    const lit = this.flashLeft / FLASH_SECONDS;
    this.flash.alpha = lit * 0.9;
    this.rim.tint = lit > 0 ? COLORS.white : this.color;
    this.rim.setSize(this.size * this.unit * (1 + lit * 0.09));
    const fading = this.fallenFor === null || this.stays ? 0 : (this.fallenFor - LIE_SECONDS) / FADE_SECONDS;
    this.view.alpha = 1 - Math.min(1, Math.max(0, fading));
  }

  /** On the ground: the shadow, and how far a telegraph has got. */
  private drawUnder(windup: number | null, time: number, calm: boolean): void {
    const { radius, under, unit } = this;
    const r = radius * unit;
    const lift = Math.max(0, -this.sticker.y / unit);
    const spread = (this.fallenFor === null ? 1.12 : 1.5) * (1 - Math.min(0.35, lift * 0.5));
    under.clear().ellipse(0, 0, r * spread, r * spread * 0.4).fill({ color: COLORS.ink, alpha: this.kind === "decoy" ? 0.16 : 0.34 });
    if (this.kind === "decoy") {
      dashes(under, ellipsePoints(r * 1.35, r * 0.56, 32), 14, 12, calm ? 0 : time * 30).stroke({ width: 5, color: this.color });
    }
    if (this.kind === "guard") {
      const s = r * 0.55;
      under.poly([-s, -s * 0.5, 0, -s * 0.8, s, -s * 0.5, s * 0.7, s * 0.75, 0, s * 1.25, -s * 0.7, s * 0.75]);
      under.fill(COLORS.paper).stroke({ width: 5, color: COLORS.ink, join: "round" });
    }
    if (windup !== null) {
      const [rx, ry] = [r * 1.75, r * 0.78];
      const ring = ellipsePoints(rx, ry, 40);
      under.poly(ring).fill({ color: COLORS.marigold, alpha: 0.25 });
      const done = ring.slice(0, Math.max(2, Math.ceil(ring.length * windup)));
      for (const [width, color] of [[13, COLORS.ink], [7, COLORS.marigold]] as const) {
        under.moveTo(done[0]!.x, done[0]!.y);
        for (const point of done.slice(1)) under.lineTo(point.x, point.y);
        under.stroke({ width, color, cap: "round", join: "round" });
      }
    }
  }

  /** Around the body: an armed guard, stars for a stun and pips for a promoted summon. */
  private drawOver(body: Body | null, stunned: boolean, time: number, calm: boolean): void {
    const { over, radius, unit } = this;
    over.clear();
    if (!body || this.fallenFor !== null) return;
    const top = -this.size * 0.78 * unit;
    if (body.guard) this.drawGuard(body.guard.ticksLeft, top, time, calm);
    else over.alpha = 1;
    if (stunned) this.drawStun(top, time, calm);
    const rank = body.summon?.rank ?? 0;
    for (let i = 0; i < rank; i++) over.circle((i - (rank - 1) / 2) * 17, top - 6, 7);
    if (rank > 0) over.fill(COLORS.marigold).stroke({ width: 4, color: COLORS.ink });
  }

  private drawGuard(ticksLeft: number, top: number, time: number, calm: boolean): void {
    const { over, unit } = this;
    const r = this.size * 0.42 * unit;
    const middle = top * 0.46;
    // Blinks when it is about to run out.
    const fading = ticksLeft < 40 && !calm && Math.floor(ticksLeft / 5) % 2 === 0;
    const turn = calm ? 0 : time * 70;
    const ring = ellipsePoints(r, r, 40).map(({ x, y }) => ({ x, y: y + middle }));
    over.alpha = fading ? 0.35 : 1;
    over.circle(0, middle, r).fill({ color: COLORS.white, alpha: 0.14 });
    dashes(over, ring, 44, 20, turn).stroke({ width: 14, color: COLORS.ink, cap: "round" });
    dashes(over, ring, 44, 20, turn).stroke({ width: 7, color: COLORS.paper, cap: "round" });
  }

  private drawStun(top: number, time: number, calm: boolean): void {
    const { over, radius, unit } = this;
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * 2 * Math.PI + (calm ? 0 : time * 5);
      over.star(Math.cos(angle) * radius * unit * 0.9, top + Math.sin(angle) * radius * unit * 0.28, 5, 15, 7);
    }
    over.fill(COLORS.marigold).stroke({ width: 5, color: COLORS.ink, join: "round" });
  }
}
