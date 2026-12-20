/** The drawing kit for placeholder stickers: plain SVG strings, every character facing right. */

export const STATES = ["idle", "charge", "hit", "skill", "win", "ko"] as const;
export type State = (typeof STATES)[number];
export type PerState<T> = Record<State, T>;

export const INK = "#141418";
export const GOLD = "#FFB020";
export const SIZE = 512;
/** Where the character touches the ground. Everything turns and squashes about this point. */
export const PIVOT = { x: 256, y: 440 };

/** Inner lines. */
const LINE = 8;
/** Added on both sides of every line for the silhouette. */
const CONTOUR = 18;

const join = `stroke-linejoin="round" stroke-linecap="round"`;

/** A filled shape with an ink line. */
export const shape = (d: string, fill: string, width = LINE) =>
  `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${width}" ${join}/>`;
/** A flat area of color inside a shape. */
export const patch = (d: string, fill: string) => `<path d="${d}" fill="${fill}"/>`;
export const line = (d: string, width = LINE, color = INK) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" ${join}/>`;
/** A thick rounded stroke with an ink edge: arms, legs, tails and handles. */
export const limb = (d: string, color: string, width: number) => line(d, width + 2 * LINE) + line(d, width, color);
export const oval = (x: number, y: number, rx: number, ry: number, fill: string, width = LINE) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${INK}" stroke-width="${width}"/>`;
export const dot = (x: number, y: number, r: number, fill: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
export const box = (x: number, y: number, w: number, h: number, r: number, fill: string, width = LINE) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${INK}" stroke-width="${width}" ${join}/>`;
export const at = (x: number, y: number, degrees: number, body: string, scale = 1) =>
  `<g transform="translate(${x} ${y}) rotate(${degrees}) scale(${scale})">${body}</g>`;

/** A woven check, like a pha khao ma. The clip keeps it inside `d`. */
export function checked(id: string, d: string, base: string, stripe: string, step = 20): string {
  const bars = Array.from({ length: Math.ceil(SIZE / step) }, (_, i) => i * step);
  const weave = bars.map(
    (p) =>
      `<rect x="${p}" y="0" width="${step / 2}" height="${SIZE}" fill="${stripe}" opacity="0.6"/>` +
      `<rect x="0" y="${p}" width="${SIZE}" height="${step / 2}" fill="${stripe}" opacity="0.6"/>`,
  );
  return (
    `<clipPath id="${id}"><path d="${d}"/></clipPath>` +
    patch(d, base) +
    `<g clip-path="url(#${id})">${weave.join("")}</g>` +
    `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${LINE}" ${join}/>`
  );
}

/* ─── Faces ────────────────────────────────────────────────── */

interface Eyes {
  left: [number, number];
  right: [number, number];
  r: number;
  iris?: string;
  /** Light lines for a face with dark fur or a mask around the eyes. */
  onDark?: boolean;
}

/** The same six looks for everyone, so a viewer learns to read them once. */
export function eyes(state: State, { left, right, r, iris = INK, onDark = false }: Eyes): string {
  const ink = onDark ? "#F6F1E6" : INK;
  const each = (draw: (x: number, y: number, side: 1 | -1) => string) => draw(...left, -1) + draw(...right, 1);
  const open = (pupil: number, dx: number) =>
    each(
      (x, y) =>
        oval(x, y, r * 0.86, r, "#FFFFFF", 7) +
        dot(x + dx, y, r * pupil, iris) +
        (iris === INK ? "" : dot(x + dx, y, r * pupil * 0.55, INK)) +
        dot(x + dx - r * 0.16, y - r * 0.28, r * 0.17, "#FFFFFF"),
    );
  const brows = (drop: number, lift: number) =>
    each((x, y, side) => line(`M${x - r} ${y - r * lift - side * drop} L${x + r} ${y - r * lift + side * drop}`, 11, ink));
  switch (state) {
    case "idle":
      return open(0.52, r * 0.24) + each((x, y) => line(`M${x - r} ${y - r * 0.62} Q${x} ${y - r * 1.12} ${x + r} ${y - r * 0.62}`, 9, ink));
    case "charge":
      return open(0.46, r * 0.3) + brows(-r * 0.4, 0.95);
    case "skill":
      return open(0.34, r * 0.28) + brows(-r * 0.62, 1.2);
    case "hit":
      return each((x, y, side) => line(`M${x + side * r * 0.8} ${y - r * 0.7} L${x - side * r * 0.7} ${y} L${x + side * r * 0.8} ${y + r * 0.7}`, 11, ink));
    case "win":
      return each((x, y) => line(`M${x - r * 0.9} ${y + r * 0.35} Q${x} ${y - r * 1.15} ${x + r * 0.9} ${y + r * 0.35}`, 11, ink));
    case "ko":
      return each((x, y) => line(`M${x - r * 0.7} ${y - r * 0.7} L${x + r * 0.7} ${y + r * 0.7} M${x + r * 0.7} ${y - r * 0.7} L${x - r * 0.7} ${y + r * 0.7}`, 11, ink));
  }
}

/** Centred on (x, y), `w` wide. */
export function mouth(state: State, x: number, y: number, w: number): string {
  const h = w / 2;
  const shout = (depth: number) =>
    shape(`M${x - h} ${y - 4} Q${x} ${y + 8} ${x + h} ${y - 6} Q${x + h * 0.8} ${y + depth} ${x} ${y + depth} Q${x - h * 0.8} ${y + depth} ${x - h} ${y - 4}Z`, "#8E1F2B", 7) +
    patch(`M${x - h * 0.5} ${y + depth - 9} Q${x} ${y + depth - 22} ${x + h * 0.5} ${y + depth - 9} Q${x} ${y + depth} ${x - h * 0.5} ${y + depth - 9}Z`, "#F0808A");
  switch (state) {
    case "idle":
      return line(`M${x - h * 0.7} ${y} Q${x} ${y + h * 0.5} ${x + h * 0.8} ${y - h * 0.25}`);
    case "charge":
      return (
        box(x - h * 0.8, y - 9, h * 1.6, 22, 8, "#FFFFFF", 7) +
        line(`M${x - h * 0.3} ${y - 7} V${y + 11} M${x + h * 0.3} ${y - 7} V${y + 11}`, 4)
      );
    case "hit":
      return shape(`M${x - h * 0.5} ${y + 10} Q${x - h * 0.4} ${y - 14} ${x} ${y - 10} Q${x + h * 0.5} ${y - 14} ${x + h * 0.5} ${y + 12} Q${x} ${y + 26} ${x - h * 0.5} ${y + 10}Z`, "#8E1F2B", 7);
    case "skill":
      return shout(w * 0.62);
    case "win":
      return shout(w * 0.46) + patch(`M${x - h * 0.72} ${y + 2} Q${x} ${y + 12} ${x + h * 0.72} ${y} L${x + h * 0.6} ${y + 9} Q${x} ${y + 19} ${x - h * 0.6} ${y + 11}Z`, "#FFFFFF");
    case "ko":
      return (
        line(`M${x - h * 0.8} ${y} q${h * 0.27} -12 ${h * 0.54} 0 t${h * 0.54} 0 t${h * 0.54} 0`) +
        shape(`M${x} ${y + 2} q-2 26 14 26 q16 0 12 -27Z`, "#F0808A", 6)
      );
  }
}

/* ─── Comic marks ──────────────────────────────────────────── */

export const star = (x: number, y: number, r: number, width = 6) => {
  const points = Array.from({ length: 10 }, (_, i) => {
    const reach = i % 2 === 0 ? r : r * 0.5;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    return `${(x + reach * Math.cos(angle)).toFixed(1)} ${(y + reach * Math.sin(angle)).toFixed(1)}`;
  });
  return shape(`M${points.join(" L")}Z`, GOLD, width);
};
const sweat = (x: number, y: number, degrees: number) =>
  at(x, y, degrees, shape("M0 -24 C13 -6 16 2 16 10 A16 16 0 0 1 -16 10 C-16 2 -13 -6 0 -24Z", "#BFE3F2", 9));
const vein = (x: number, y: number) =>
  [15, 7].map((width, i) => line(`M${x - 18} ${y - 5} q13 0 13 -15 M${x + 5} ${y - 20} q0 15 15 15 M${x + 20} ${y + 5} q-15 0 -15 15 M${x - 5} ${y + 20} q0 -15 -13 -15`, width, i === 0 ? INK : "#E03A32")).join("");

/** Where the head is, for the marks that go around it. */
export interface Head {
  x: number;
  y: number;
  reach: number;
}

/** Drawn outside the silhouette, so that they stay small signs and not part of the body. */
function marks(state: State, { x, y, reach }: Head): string {
  switch (state) {
    case "charge":
      return vein(x - reach * 0.82, y - reach * 0.55);
    case "hit":
      return sweat(x - reach - 14, y - reach * 0.2, -60) + sweat(x - reach * 0.86, y - reach * 0.9, -35);
    case "win":
      return star(x - reach - 14, y - reach * 0.45, 24, 9) + star(x + reach + 12, y - reach * 0.7, 19, 9);
    case "ko": {
      // The body has turned a quarter to the left, so up is now +x.
      const above = x + reach + 34;
      return star(above - 8, y - 56, 20, 9) + star(above + 10, y, 25, 9) + star(above - 8, y + 56, 20, 9);
    }
    default:
      return "";
  }
}

/* ─── Composition ──────────────────────────────────────────── */

/** Whole-body attitude. A knocked-out character lies on its back. */
const POSES: PerState<{ lean: number; sx: number; sy: number; lift: number }> = {
  idle: { lean: 0, sx: 1, sy: 1, lift: 0 },
  charge: { lean: -5, sx: 1.05, sy: 0.92, lift: 0 },
  hit: { lean: -13, sx: 0.96, sy: 0.97, lift: 0 },
  skill: { lean: 8, sx: 0.98, sy: 1.03, lift: 0 },
  win: { lean: 0, sx: 0.98, sy: 1, lift: 18 },
  ko: { lean: -84, sx: 0.94, sy: 0.94, lift: 0 },
};

export interface Sticker {
  art: string;
  head: Head;
}

/** Pose the art and put it on a solid ink silhouette, which is what makes the bold outer contour. */
export function compose(state: State, { art, head }: Sticker): string {
  const { lean, lift, sx, sy } = POSES[state];
  const pose = `translate(${PIVOT.x} ${PIVOT.y - lift}) rotate(${lean}) scale(${sx} ${sy}) translate(${-PIVOT.x} ${-PIVOT.y})`;
  const silhouette = art
    .replace(/id="[^"]*"/g, "")
    .replace(/ clip-path="[^"]*"/g, ' opacity="0"')
    .replace(/fill="(?!none)[^"]*"/g, `fill="${INK}"`)
    .replace(/stroke="(?!none)[^"]*"/g, `stroke="${INK}"`)
    .replace(/stroke-width="([\d.]+)"/g, (_, width: string) => `stroke-width="${Number(width) + CONTOUR}"`);
  return `<g transform="${pose}">${silhouette}${art}${marks(state, head)}</g>`;
}

export const svg = (body: string, [x, y, size]: [number, number, number] = [0, 0, SIZE]) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${x} ${y} ${size} ${size}">${body}</svg>`);
