/** Colors shared by the PixiJS stage, the Canvas 2D text and the HUD. The CSS tokens in globals.css repeat the first block. */
export const COLORS = {
  ink: "#141418",
  asphalt: "#2B2D35",
  paper: "#F6F1E6",
  vermilion: "#E03A32",
  cobalt: "#2563EB",
  marigold: "#FFB020",

  white: "#FFFFFF",
  warning: "#FFD23F",
  toxin: "#6F7F3F",
  toxinLight: "#8D9E52",
  splash: "#6FB6C4",
  wood: "#C98A4E",
  woodDark: "#8C5730",
  smoke: "#E8E5DC",
} as const;

/** By team id. Two teams fight in red and blue, and a royale needs all eight. */
const TEAM_COLORS = ["#E03A32", "#2563EB", "#FFB020", "#2E9A57", "#17A2A2", "#E8709C", "#8C5730", "#F6F1E6"];
export const teamColor = (teamId: number) => TEAM_COLORS[teamId % TEAM_COLORS.length]!;

interface GroundStyle {
  floor: string;
  solid: string;
  solidSide: string;
}

const CONCRETE: GroundStyle = { floor: "#DAD6CB", solid: "#B4B2AB", solidSide: "#7F7E7B" };
/** The ground of a map follows from the terrain on it, so a new map needs no entry here. */
const GROUNDS: Record<string, GroundStyle> = {
  "zone.road": CONCRETE,
  "zone.temple": { floor: "#E4D5B4", solid: "#C9764F", solidSide: "#8A4A32" },
  "zone.water": { floor: "#CBD9AE", solid: "#A7A99B", solidSide: "#72756A" },
};
export const groundOf = (zoneTags: readonly string[]): GroundStyle =>
  zoneTags.map((tag) => GROUNDS[tag]).find((style) => style !== undefined) ?? CONCRETE;

/** Flat and close to the floor, so that nothing on the ground competes with a sticker. */
export const ZONE_STYLES: Record<string, { fill: string; mark: string }> = {
  "zone.road": { fill: "#C2C0BA", mark: "#EFEDE6" },
  "zone.alley": { fill: "#CFC4AF", mark: "#B9AC93" },
  "zone.temple": { fill: "#DCC393", mark: "#C9A96E" },
  "zone.water": { fill: "#A5CDD0", mark: "#84B6BC" },
};
export const PLAIN_ZONE = { fill: "#CFCBC0", mark: "#B8B4A8" };
