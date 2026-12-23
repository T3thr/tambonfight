import { Assets, type Texture } from "pixi.js";
import { puppetOf, type PuppetPart, type PuppetRig } from "../data/puppets/index";
import { imageOf, paint, silhouette } from "./silhouette";
import { COLORS } from "./theme";

/** The art, and its own shape in white for the hit flash. */
interface Layer {
  art: Texture;
  fill: Texture;
}

export interface PartTextures extends Layer {
  /** The part grown by the ink contour, and by the contour and the team edge. Both are `OUTLINE_DETAIL` as fine as the art. */
  ink: Texture;
  rim: Texture;
  /** The room around the art in the two outlines, in pixels of the art. */
  pad: number;
  front: Layer | null;
}

export interface PuppetArt {
  rig: PuppetRig;
  parts: ReadonlyMap<string, PartTextures>;
}

export const OUTLINE_DETAIL = 0.5;
/** In pixels of the 512 canvas: the contour and the team edge of a sticker (docs/asset-pipeline.md §2). */
const INK_WIDTH = 8;
const EDGE_WIDTH = 15;
/** Where a front is cut off, in pixels of the 512 canvas. */
const CUT_WIDTH = 2;

const ready = new Map<string, Promise<PuppetArt>>();

/** Loads a fighter's puppet, or nothing at all for a fighter without one. It stays in memory for the next match. */
export async function loadPuppet(fighterId: string): Promise<PuppetArt | null> {
  const rig = puppetOf(fighterId);
  if (!rig) return null;
  let puppet = ready.get(fighterId);
  if (!puppet) {
    puppet = loadParts(rig);
    ready.set(fighterId, puppet);
    puppet.catch(() => ready.delete(fighterId));
  }
  return puppet;
}

async function loadParts(rig: PuppetRig): Promise<PuppetArt> {
  const parts = await Promise.all(
    Object.entries(rig.parts).map(async ([name, part]) => {
      const art = await Assets.load<Texture>({ src: `/sprites/puppets/${rig.id}/${name}.png`, data: { autoGenerateMipmaps: true } });
      return [name, bake(art, part)] as const;
    }),
  );
  return { rig, parts: new Map(parts) };
}

function bake(art: Texture, part: PuppetPart): PartTextures {
  const image = imageOf(art);
  const pad = Math.ceil((INK_WIDTH + EDGE_WIDTH) / part.scale) + 2;
  const outline = (reach: number) => {
    const grown = (reach / part.scale) * OUTLINE_DETAIL;
    return silhouette(image, {
      width: art.width * OUTLINE_DETAIL,
      height: art.height * OUTLINE_DETAIL,
      pad: pad * OUTLINE_DETAIL,
      reaches: [grown / 3, (grown * 2) / 3, grown],
    });
  };
  return { ...layer(art), ink: outline(INK_WIDTH), rim: outline(INK_WIDTH + EDGE_WIDTH), pad, front: part.front ? layer(cutFront(art, part.front, part.scale)) : null };
}

const layer = (art: Texture): Layer => ({ art, fill: silhouette(imageOf(art), { width: art.width, height: art.height, pad: 0, reaches: [0] }) });

/** What lies inside the outlines. */
function cutFront(art: Texture, { inked, outlines }: NonNullable<PuppetPart["front"]>, scale: number): Texture {
  return paint(art.width, art.height, (context) => {
    context.beginPath();
    for (const outline of outlines) {
      context.moveTo(...outline[0]!);
      for (const spot of outline) context.lineTo(...spot);
      context.closePath();
    }
    context.save();
    context.clip();
    context.drawImage(imageOf(art), 0, 0);
    context.restore();
    if (!inked) return;
    context.globalCompositeOperation = "source-atop";
    context.strokeStyle = COLORS.ink;
    // Half of the line falls outside the cut.
    context.lineWidth = (2 * CUT_WIDTH) / scale;
    context.lineJoin = "round";
    context.stroke();
  });
}
