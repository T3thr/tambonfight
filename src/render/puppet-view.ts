import { Color, Container, Sprite, type Texture } from "pixi.js";
import type { PuppetRig, RigBehavior } from "../data/puppets/index";
import { FLASH_GROWTH, FLASH_OPACITY, type FighterView, type Paint, type Pose } from "./fighter-view";
import { placeJoints, puppetPose, type JointPose } from "./puppet-pose";
import { OUTLINE_DETAIL, type PuppetArt } from "./puppets";
import { PIVOT } from "./sticker-pose";
import { COLORS } from "./theme";

/** Side of the canvas a rig is laid out on. */
const CANVAS = 512;
/** How fast a joint gets from the last behavior into the next one, per second. */
const SETTLE = 16;

interface Piece {
  readonly joint: string;
  /** Left out for the piece that shows the face. */
  readonly part: string | undefined;
  readonly front: boolean;
  readonly art: Sprite;
  readonly white: Sprite;
  readonly ink: Sprite;
  readonly rim: Sprite;
  tilt: number;
}

/**
 * A paper puppet: loose parts that turn about their joints. All the edges lie under all the contours, and those under
 * all the art, so the parts share one outline with no seam where they overlap. Each part is followed by its own white
 * shape for the hit flash, which leaves no seam either, because the part on top hides whatever lies below it.
 */
export class PuppetView implements FighterView {
  readonly view = new Container();
  private readonly edges = new Container();
  private readonly contours = new Container();
  private readonly pieces: Piece[];
  private readonly rig: PuppetRig;
  private behavior: RigBehavior = "idle";
  private face: string | null = null;
  /** What is left of the way from the last behavior to this one. */
  private rest: JointPose[];
  /** Where the joints are now. */
  private joints: JointPose[];

  constructor(
    private readonly puppet: PuppetArt,
    pixels: number,
    private readonly paint: Paint,
  ) {
    this.rig = puppet.rig;
    const parts = new Container();
    this.pieces = this.rig.pieces.map(({ front, joint, part }) => ({ joint, part, front, art: new Sprite(), white: new Sprite(), ink: new Sprite(), rim: new Sprite(), tilt: 0 }));
    for (const { art, front, ink, rim, white } of this.pieces) {
      art.tint = paint.tint;
      parts.addChild(art, white);
      // A front is drawn over its own part, whose outline is there already.
      if (front) continue;
      this.edges.addChild(rim);
      this.contours.addChild(ink);
    }
    const body = new Container();
    body.addChild(this.edges, this.contours, parts);
    body.scale.set(pixels / CANVAS);
    this.view.addChild(body);
    for (const piece of this.pieces) if (piece.part !== undefined) this.dress(piece, piece.part);
    this.joints = puppetPose(this.rig, "idle", { stride: 0, time: 0 }, false);
    this.rest = this.joints.map(() => ({ turn: 0, x: 0, y: 0 }));
    this.showFace("idle");
    this.place();
    this.flash(0);
    this.fade(1);
  }

  private dress(piece: Piece, name: string): void {
    const { front, ink, pad, rim, ...whole } = this.puppet.parts.get(name)!;
    const { pivot, scale, tilt } = this.rig.parts[name]!;
    const { art, fill } = piece.front ? front! : whole;
    const wear = (sprite: Sprite, texture: Texture, detail: number, margin: number) => {
      sprite.texture = texture;
      sprite.pivot.set((pivot[0] + margin) * detail, (pivot[1] + margin) * detail);
      sprite.scale.set(scale / detail);
    };
    wear(piece.art, art, 1, 0);
    wear(piece.white, fill, 1, 0);
    wear(piece.ink, ink, OUTLINE_DETAIL, pad);
    wear(piece.rim, rim, OUTLINE_DETAIL, pad);
    piece.tilt = (tilt * Math.PI) / 180;
  }

  private showFace(behavior: RigBehavior): void {
    const { face } = this.rig.behaviors[behavior];
    if (face === this.face) return;
    this.face = face;
    for (const piece of this.pieces) if (piece.part === undefined) this.dress(piece, face);
  }

  pose({ behavior, calm, seconds, stride, time }: Pose): void {
    const target = puppetPose(this.rig, behavior, { stride, time }, calm);
    if (behavior !== this.behavior) {
      // Starts the new movement from where the joints are now, and lets that lead die away.
      this.behavior = behavior;
      this.rest = target.map(({ turn, x, y }, i) => {
        const now = this.joints[i]!;
        return { turn: now.turn - turn, x: now.x - x, y: now.y - y };
      });
      this.showFace(behavior);
    }
    const left = Math.exp(-seconds * SETTLE);
    this.rest = this.rest.map(({ turn, x, y }) => ({ turn: turn * left, x: x * left, y: y * left }));
    this.joints = target.map(({ turn, x, y }, i) => {
      const lead = this.rest[i]!;
      return { turn: turn + lead.turn, x: x + lead.x, y: y + lead.y };
    });
    this.place();
  }

  private place(): void {
    const placed = placeJoints(this.rig, this.joints);
    for (const { art, ink, joint, rim, tilt, white } of this.pieces) {
      const { rotation, x, y } = placed.get(joint)!;
      for (const sprite of [art, white, ink, rim]) {
        sprite.position.set(x - PIVOT.x * CANVAS, y - PIVOT.y * CANVAS);
        sprite.rotation = rotation + tilt;
      }
    }
  }

  flash(lit: number): void {
    const strength = lit * FLASH_OPACITY;
    for (const { white } of this.pieces) white.alpha = strength;
    const [r, g, b] = new Color(COLORS.ink).toRgbArray().map((value) => value + (1 - value) * strength);
    this.contours.tint = new Color([r!, g!, b!]);
    this.edges.tint = lit > 0 ? COLORS.white : this.paint.edge;
    this.edges.scale.set(1 + lit * FLASH_GROWTH);
  }

  /** See-through parts would show each other, so the puppet is flattened into one picture first. */
  fade(opacity: number): void {
    const shown = opacity * this.paint.opacity;
    this.view.alpha = shown;
    if (shown === 1) return;
    if (this.view.isCachedAsTexture) this.view.updateCacheTexture();
    else this.view.cacheAsTexture({ antialias: true });
  }
}
