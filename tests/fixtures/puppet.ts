import { Texture } from "pixi.js";
import { puppetOf } from "../../src/data/puppets/index";
import type { PartTextures, PuppetArt } from "../../src/render/puppets";

/** A fighter's puppet with blank parts, for scenes without a browser. Null for a fighter that has none. */
export function blankPuppet(fighterId: string): PuppetArt | null {
  const rig = puppetOf(fighterId);
  if (!rig) return null;
  const white: Texture = Texture.WHITE;
  const layer = { art: white, fill: white };
  const parts = Object.entries(rig.parts).map(([name, part]): [string, PartTextures] => [name, { ...layer, ink: white, rim: white, pad: 0, front: part.front ? layer : null }]);
  return { rig, parts: new Map(parts) };
}
