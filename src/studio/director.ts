/** Everything tab 2 of the studio decides about a clip (docs/05 §4). Saved along with a replay. */
export interface DirectorOptions {
  /** Open with the 1.8 s arcade intro. */
  intro: boolean;
  sound: boolean;
  /** A guide over the preview. An export never looks at it. */
  showSafeZones: boolean;
  showHud: boolean;
  showCallouts: boolean;
  showCutIns: boolean;
  /** A line over the top of the arena for the first seconds of the fight. Empty for none. */
  hookHeadline: string;
  /** A small name beside the map line. Empty for none. */
  watermark: string;
}

export const DEFAULT_DIRECTOR: DirectorOptions = {
  intro: true,
  sound: true,
  showSafeZones: false,
  showHud: true,
  showCallouts: true,
  showCutIns: true,
  hookHeadline: "",
  watermark: "",
};
