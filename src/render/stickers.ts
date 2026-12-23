import { Assets, type Texture } from "pixi.js";
import { loadPuppet, type PuppetArt } from "./puppets";
import { imageOf, silhouette } from "./silhouette";
import { STICKER_STATES, type Picture, type Pictures, type StickerState } from "./sticker-pose";

interface StickerTexture {
  art: Texture;
  /** The sticker's outline filled in white and grown a little: a team-colored edge behind it, a white flash over it. */
  rim: Texture;
}
/** What the arena draws a fighter with. One that has a puppet is drawn as that, and as stickers everywhere else. */
export type StickerSet = Record<StickerState, StickerTexture> & { puppet?: PuppetArt | null };

const RIM_SIZE = 256;
/** In pixels of the 512 canvas. It has to fit into the transparent margin. */
const RIM_WIDTH = 15;
const RIM = { width: RIM_SIZE, height: RIM_SIZE, pad: 0, reaches: [(RIM_WIDTH * RIM_SIZE) / 512] };

const ready = new Map<string, Promise<StickerTexture>>();

/** Load one sticker. It stays in memory for the next match. */
function loadSticker(fighterId: string, state: StickerState): Promise<StickerTexture> {
  const src = `/sprites/fighters/${fighterId}/${state}.png`;
  let sticker = ready.get(src);
  if (!sticker) {
    // Shown at about a third of its size. Without mipmaps the ink lines would crawl.
    sticker = Assets.load<Texture>({ src, data: { autoGenerateMipmaps: true } }).then((art) => ({ art, rim: silhouette(imageOf(art), RIM) }));
    ready.set(src, sticker);
    sticker.catch(() => ready.delete(src));
  }
  return sticker;
}

/** A fighter's six stickers and its puppet, for the arena. */
export async function loadStickers(fighterId: string): Promise<StickerSet> {
  const [puppet, ...entries] = await Promise.all([
    loadPuppet(fighterId),
    ...STICKER_STATES.map(async (state) => [state, await loadSticker(fighterId, state)] as const),
  ]);
  return { ...(Object.fromEntries(entries) as Record<StickerState, StickerTexture>), puppet };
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
