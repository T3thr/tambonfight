import { Assets, Texture } from "pixi.js";
import { STICKER_STATES, type Picture, type Pictures, type StickerState } from "./sticker-pose";

interface StickerTexture {
  art: Texture;
  /** The sticker's outline filled in white and grown a little: a team-colored edge behind it, a white flash over it. */
  rim: Texture;
}
export type StickerSet = Record<StickerState, StickerTexture>;

const RIM_SIZE = 256;
/** In pixels of the 512 canvas. It has to fit into the transparent margin. */
const RIM_WIDTH = 15;

const ready = new Map<string, Promise<StickerTexture>>();

/** Load one sticker. It stays in memory for the next match. */
function loadSticker(fighterId: string, state: StickerState): Promise<StickerTexture> {
  const src = `/sprites/fighters/${fighterId}/${state}.png`;
  let sticker = ready.get(src);
  if (!sticker) {
    // Shown at about a third of its size. Without mipmaps the ink lines would crawl.
    sticker = Assets.load<Texture>({ src, data: { autoGenerateMipmaps: true } }).then((art) => ({ art, rim: bakeRim(art) }));
    ready.set(src, sticker);
    sticker.catch(() => ready.delete(src));
  }
  return sticker;
}

/** A fighter's six stickers, for the arena. */
export async function loadStickers(fighterId: string): Promise<StickerSet> {
  const entries = await Promise.all(STICKER_STATES.map(async (state) => [state, await loadSticker(fighterId, state)] as const));
  return Object.fromEntries(entries) as StickerSet;
}

/** The same stickers for the Canvas 2D painters: only the ones asked for. */
export async function loadPictures(wanted: readonly (readonly [fighterId: string, state: StickerState])[]): Promise<Pictures> {
  const pictures = new Map<string, Picture>();
  await Promise.all(
    wanted.map(async ([fighterId, state]) => {
      const { art, rim } = await loadSticker(fighterId, state);
      pictures.set(`${fighterId}/${state}`, { art: imageOf(art), rim: imageOf(rim) });
    }),
  );
  return (fighterId, state) => {
    const picture = pictures.get(`${fighterId}/${state}`);
    if (!picture) throw new Error(`The sticker ${fighterId}/${state} was not loaded`);
    return picture;
  };
}

const imageOf = (texture: Texture) => texture.source.resource as CanvasImageSource;

/** Built from the image's own alpha, so the art pack needs no extra files. */
function bakeRim(art: Texture): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = RIM_SIZE;
  canvas.height = RIM_SIZE;
  const context = canvas.getContext("2d")!;
  const image = imageOf(art);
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
