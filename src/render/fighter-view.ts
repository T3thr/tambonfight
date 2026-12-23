import { Container, Sprite } from "pixi.js";
import type { RigBehavior } from "../data/puppets/index";
import { PIVOT, type StickerState } from "./sticker-pose";
import type { StickerSet } from "./stickers";
import { COLORS } from "./theme";

/** What a fighter is seen doing in one frame. */
export interface Pose {
  state: StickerState;
  behavior: RigBehavior;
  /** Hops so far. */
  stride: number;
  time: number;
  seconds: number;
  /** The viewer asked for less motion. */
  calm: boolean;
}

/** Color and strength of a fighter's picture, which stay the same for the whole match. */
export interface Paint {
  /** The team's. */
  edge: string;
  tint: string;
  opacity: number;
  edgeOpacity: number;
}

/** The picture of one fighter. Its feet stand on the origin of `view`, and it looks right. */
export interface FighterView {
  readonly view: Container;
  pose(pose: Pose): void;
  /** From 1 at the moment of a hit down to 0. */
  flash(lit: number): void;
  fade(opacity: number): void;
}

export const FLASH_OPACITY = 0.9;
/** How much a hit makes the edge pop. */
export const FLASH_GROWTH = 0.09;

/** A still picture for each state. */
export class StickerView implements FighterView {
  readonly view = new Container();
  private readonly rim = new Sprite();
  private readonly art = new Sprite();
  private readonly white = new Sprite();
  private shown: StickerState | null = null;

  constructor(
    private readonly stickers: StickerSet,
    /** Of the whole canvas, on the stage. */
    private readonly pixels: number,
    private readonly paint: Paint,
  ) {
    for (const part of [this.rim, this.art, this.white]) part.anchor.set(PIVOT.x, PIVOT.y);
    this.art.tint = paint.tint;
    this.art.alpha = paint.opacity;
    this.rim.alpha = paint.edgeOpacity;
    this.white.alpha = 0;
    this.view.addChild(this.rim, this.art, this.white);
    this.show("idle");
  }

  private show(state: StickerState): void {
    if (state === this.shown) return;
    this.shown = state;
    const { art, rim } = this.stickers[state];
    this.art.texture = art;
    this.rim.texture = rim;
    this.white.texture = rim;
    for (const part of [this.rim, this.art, this.white]) part.setSize(this.pixels);
  }

  pose({ state }: Pose): void {
    this.show(state);
  }

  flash(lit: number): void {
    this.white.alpha = lit * FLASH_OPACITY;
    this.rim.tint = lit > 0 ? COLORS.white : this.paint.edge;
    this.rim.setSize(this.pixels * (1 + lit * FLASH_GROWTH));
  }

  fade(opacity: number): void {
    this.view.alpha = opacity;
  }
}
