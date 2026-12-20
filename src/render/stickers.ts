import { Assets, Texture } from "pixi.js";
import { STICKER_STATES, type StickerState } from "./sticker-pose";

interface StickerTexture {
  art: Texture;
  /** The sticker's outline filled in white and grown a little: a team-colored edge behind it, a white flash over it. */
  rim: Texture;
}
export type StickerSet = Record<StickerState, StickerTexture>;

/** The character's contact point on its canvas (docs/asset-pipeline.md §2). */
export const PIVOT = { x: 0.5, y: 440 / 512 };

const RIM_SIZE = 256;
/** In pixels of the 512 canvas. It has to fit into the transparent margin. */
const RIM_WIDTH = 15;

const ready = new Map<string, Promise<StickerSet>>();

/** Load a fighter's six stickers. They stay in memory for the next match. */
export function loadStickers(fighterId: string): Promise<StickerSet> {
  let set = ready.get(fighterId);
  if (!set) {
    set = loadSet(fighterId);
    ready.set(fighterId, set);
    set.catch(() => ready.delete(fighterId));
  }
  return set;
}

async function loadSet(fighterId: string): Promise<StickerSet> {
  const entries = await Promise.all(
    STICKER_STATES.map(async (state) => {
      const src = `/sprites/fighters/${fighterId}/${state}.png`;
      // Shown at about a third of its size. Without mipmaps the ink lines would crawl.
      const art = await Assets.load<Texture>({ src, data: { autoGenerateMipmaps: true } });
      return [state, { art, rim: bakeRim(art) }] as const;
    }),
  );
  return Object.fromEntries(entries) as StickerSet;
}

/** Built from the image's own alpha, so the art pack needs no extra files. */
function bakeRim(art: Texture): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = RIM_SIZE;
  canvas.height = RIM_SIZE;
  const context = canvas.getContext("2d")!;
  const image = art.source.resource as CanvasImageSource;
  const reach = (RIM_WIDTH * RIM_SIZE) / 512;
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * 2 * Math.PI;
    context.drawImage(image, Math.cos(angle) * reach, Math.sin(angle) * reach, RIM_SIZE, RIM_SIZE);
  }
  context.globalCompositeOperation = "source-in";
  context.fillStyle = "#FFFFFF";
  context.fillRect(0, 0, RIM_SIZE, RIM_SIZE);
  const rim = Texture.from(canvas);
  rim.source.autoGenerateMipmaps = true;
  return rim;
}
