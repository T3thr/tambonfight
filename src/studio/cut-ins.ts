import type { MatchState, SimulationEvent } from "../core/sim/types";
import { SAFE } from "../render/layout";
import { shortName, type LineupEntry } from "../render/lineup";
import type { Pictures } from "../render/sticker-pose";
import { COLORS, teamColor } from "../render/theme";
import { box, easeOut, halftone, letter, panel, STICKER_REACH, sticker, trace } from "./comic";

/**
 * Meme cut-ins: a comic strip across the arena for the beats worth stopping for. It reads only events and data:
 * a telegraph the data marks as cinematic, such as an overflow ultimate, and a purge that stripped anything.
 */
export interface CutIn {
  kind: "move" | "purge";
  fighterId: string;
  teamId: number;
  name: string;
  /** The move's name, or what a purge shouts. */
  title: string;
  count: number;
  /** Over the upper half of the arena, because the action is in the lower one. */
  upper: boolean;
  /** The portrait stands on the left, the side of the first team in the HUD. */
  left: boolean;
  age: number;
  life: number;
}

const PURGE_SECONDS = 0.75;
/** Long enough to read, short enough to be gone when the move lands. */
const MOVE_SECONDS = { min: 0.75, max: 1.2 };
const WIPE = 0.1;
const FADE = 0.15;

export class CutIns {
  live: CutIn | null = null;

  /** Take in a tick that has just been played. */
  observe(state: MatchState, lineup: readonly LineupEntry[]): void {
    for (const event of state.events) this.react(event, state, lineup);
  }

  private react(event: SimulationEvent, { bodies, registry }: MatchState, lineup: readonly LineupEntry[]): void {
    const fighter = (entityId: number) => {
      const ownerId = bodies.find((body) => body.entityId === entityId)?.ownerId ?? entityId;
      const index = lineup.findIndex((entry) => entry.entityId === ownerId);
      return index < 0 ? null : { entry: lineup[index]!, left: index % 2 === 0 };
    };
    const upperFor = (entityId: number) => (bodies.find((body) => body.entityId === entityId)?.position.y ?? 0) > 0;

    if (event.type === "ABILITY_TELEGRAPH" && event.cinematic) {
      const ability = registry.abilities.find(({ id }) => id === event.abilityId);
      const who = fighter(event.entityId);
      if (!ability || !who) return;
      const life = Math.min(MOVE_SECONDS.max, Math.max(MOVE_SECONDS.min, event.ticks / 60));
      this.live = this.start("move", who.entry, who.left, ability.nameTh, 0, upperFor(event.entityId), life);
      return;
    }
    if (event.type === "PURGE" && event.count >= 1) {
      // A purge never cuts into a big move, and the targets of one sweep add up into one strip.
      if (this.live?.kind === "move") return;
      if (this.live?.kind === "purge" && this.live.age < WIPE * 2) {
        this.live.count += event.count;
        return;
      }
      const who = fighter(event.sourceId);
      if (who) this.live = this.start("purge", who.entry, who.left, "ล้างบัฟ!", event.count, upperFor(event.entityId), PURGE_SECONDS);
    }
  }

  private start(kind: CutIn["kind"], { fighter, teamId }: LineupEntry, left: boolean, title: string, count: number, upper: boolean, life: number): CutIn {
    return { kind, fighterId: fighter.id, teamId, name: shortName(fighter.nameTh), title, count, upper, left, age: 0, life };
  }

  advance(seconds: number): void {
    if (!this.live) return;
    this.live.age += seconds;
    if (this.live.age >= this.live.life) this.live = null;
  }

  /** How much the strip has the screen, from 0 to 1: other text in the arena makes way for it. */
  get focus(): number {
    if (!this.live) return 0;
    const { age, life } = this.live;
    return Math.min(1, age / WIPE, (life - age) / FADE);
  }
}

/* ─── Canvas 2D ────────────────────────────────────────────── */

/** Both slots sit over the arena and under the fighter cards. The lower one stops short of the like button. */
const SLOTS = {
  upper: { x: SAFE.left + 8, right: SAFE.right - 8, bottom: 780 },
  lower: { x: SAFE.left + 8, right: SAFE.railX - 8, bottom: 1400 },
};
const STRIP = { move: 216, purge: 160 };
const LEAN = 36;

/** The strip and the room above it that the portrait pops into. Everything painted stays inside. */
export function cutInBounds({ kind, upper }: Pick<CutIn, "kind" | "upper">) {
  const slot = upper ? SLOTS.upper : SLOTS.lower;
  const height = STRIP[kind];
  const portrait = kind === "move" ? 340 : 240;
  const strip = { x: slot.x, y: slot.bottom - height, w: slot.right - slot.x, h: height };
  return { strip, portrait, top: slot.bottom - STICKER_REACH.up * portrait * 1.06 - 8 };
}

/** Wiped open from the portrait's side and wiped away the same way, always inside the strip's own room. */
function clipWipe(context: CanvasRenderingContext2D, { h, w, x, y }: { h: number; w: number; x: number; y: number }, left: boolean, reveal: number): void {
  const room = w + LEAN;
  const shown = room * reveal;
  const from = left ? x : x + w - shown;
  trace(context, [
    { x: from, y: y - 400 },
    { x: from + shown, y: y - 400 },
    { x: from + shown, y: y + h },
    { x: from, y: y + h },
  ]);
  context.clip();
}

/** The free stretch of the strip beside the portrait, from the portrait's side to the far one, and the strip's top and height. */
interface TextRoom {
  from: number;
  to: number;
  y: number;
  h: number;
}

function paintMoveText(context: CanvasRenderingContext2D, { left, name, title }: CutIn, { from: textLeft, h, to: textRight, y }: TextRoom): void {
  const textWidth = textRight - textLeft;
  context.font = "700 34px Kanit";
  const chipW = context.measureText(name).width + 28;
  panel(context, box(left ? textLeft : textRight - chipW, y + 22, chipW, 50), COLORS.ink, 0);
  letter(context, name, left ? textLeft + 14 : textRight - 14, y + 58, { size: 34, weight: 700, color: COLORS.paper, align: left ? "left" : "right" });
  letter(context, title, left ? textLeft : textRight, y + h - 40, { size: 76, color: COLORS.ink, align: left ? "left" : "right", maxWidth: textWidth });
}

function paintPurgeText(context: CanvasRenderingContext2D, { count, left, title }: CutIn, { from: textLeft, h, to: textRight, y }: TextRoom): void {
  const textWidth = textRight - textLeft;
  const shout = letter(context, title, left ? textLeft : textRight, y + h - 48, { size: 84, color: COLORS.ink, align: left ? "left" : "right", maxWidth: textWidth - 130 });
  if (count <= 1) return;
  context.font = `900 ${shout}px Kanit`;
  const shoutW = context.measureText(title).width;
  const badgeX = left ? textLeft + shoutW + 20 : textRight - shoutW - 20 - 104;
  panel(context, box(badgeX, y + 28, 104, 88), COLORS.ink, 0);
  letter(context, `×${count}`, badgeX + 52, y + 96, { size: 60, color: COLORS.marigold, align: "center" });
}

/** Paint in logical stage pixels: scale the context beforehand. */
export function paintCutIn(context: CanvasRenderingContext2D, cutIn: CutIn, pictures: Pictures, calm: boolean): void {
  const { age, fighterId, kind, left, life, teamId } = cutIn;
  const { portrait, strip } = cutInBounds(cutIn);
  const { h, w, x, y } = strip;
  const opening = easeOut(age / WIPE);
  const closing = Math.min(1, (life - age) / FADE);

  context.save();
  if (calm) context.globalAlpha = Math.min(1, age / FADE, closing);
  else clipWipe(context, strip, left, Math.min(opening, closing));

  const band = box(x, y, w - 10, h - 10, LEAN);
  panel(context, band, kind === "move" ? COLORS.marigold : COLORS.splash, 6, 10);
  halftone(context, band, { x: left ? -1 : 1, y: 0 }, left ? -(x + w) : x, left ? -(x + 180) : x + w - 180);

  // The team's block behind the portrait.
  const block = 300;
  const blockX = left ? x : x + w - 10 - block - LEAN;
  panel(context, box(blockX, y, block + LEAN, h - 10, LEAN), teamColor(teamId), 6);
  const pop = calm ? 1 : 1 + 0.06 * (1 - easeOut((age - 0.04) / 0.12));
  sticker(context, pictures(fighterId, "skill"), { x: blockX + (block + LEAN) / 2, y: y + h - 10, size: portrait, flipped: !left, scale: pop });

  const room: TextRoom = { from: left ? blockX + block + LEAN + 28 : x + LEAN + 28, to: left ? x + w - 10 - LEAN - 28 : blockX - 28, y, h };
  if (kind === "move") paintMoveText(context, cutIn, room);
  else paintPurgeText(context, cutIn, room);
  context.restore();
}
