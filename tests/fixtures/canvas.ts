/**
 * A Canvas 2D context that draws nothing and remembers where everything would have landed: points along the
 * edge of every shape, glyph run and image, in stage pixels after every transform, and only where the clip lets
 * them through. Text is measured roughly as Kanit sets it, with room for Thai vowels and tone marks above and below.
 */
interface Point {
  x: number;
  y: number;
}

export interface Mark {
  kind: "fill" | "stroke" | "rect" | "text" | "image";
  text?: string;
  /** Points along the outline. */
  points: Point[];
  /** How far ink reaches past each point: half a stroke, or nothing. */
  grow: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type Matrix = [number, number, number, number, number, number];
type Polygon = Point[];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const multiply = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [
  a * g + c * h,
  b * g + d * h,
  a * i + c * j,
  b * i + d * j,
  a * k + c * l + e,
  b * k + d * l + f,
];
const apply = ([a, b, c, d, e, f]: Matrix, x: number, y: number): Point => ({ x: a * x + c * y + e, y: b * x + d * y + f });

/** One point every 20 pixels along each edge, and the corners. */
function along(polygon: Polygon): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const [a, b] = [polygon[i]!, polygon[(i + 1) % polygon.length]!];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 20));
    for (let s = 0; s < steps; s++) points.push({ x: a.x + ((b.x - a.x) * s) / steps, y: a.y + ((b.y - a.y) * s) / steps });
  }
  return points;
}

/** For a convex clip, either way round. */
function inside(polygon: Polygon, { x, y }: Point, slack = 1): boolean {
  let sign = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [a, b] = [polygon[i]!, polygon[(i + 1) % polygon.length]!];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) continue;
    const side = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / length;
    if (Math.abs(side) <= slack) continue;
    if (sign === 0) sign = Math.sign(side);
    else if (Math.sign(side) !== sign) return false;
  }
  return true;
}

/** Combining Thai vowels and tone marks take no width of their own. */
const COMBINING = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/u;
/** The sticker's visible art inside its 512 canvas: the margin less the 15 the rim takes, and the ground line plus 30. */
const STICKER_INSET = { side: 17 / 512, top: 17 / 512, bottom: 27 / 512 };

interface Saved {
  matrix: Matrix;
  clips: Polygon[];
  alpha: number;
  lineWidth: number;
  font: string;
}

export class RecordingContext {
  readonly marks: Mark[] = [];
  readonly canvas = { width: 1080, height: 1920 };
  font = "10px sans-serif";
  fillStyle = "#000";
  strokeStyle = "#000";
  lineWidth = 1;
  lineJoin = "miter";
  globalAlpha = 1;
  textAlign: CanvasTextAlign = "start";
  textBaseline: CanvasTextBaseline = "alphabetic";
  imageSmoothingQuality = "low";

  private matrix: Matrix = IDENTITY;
  private clips: Polygon[] = [];
  private readonly stack: Saved[] = [];
  private path: Polygon[] = [];

  save(): void {
    this.stack.push({ matrix: this.matrix, clips: this.clips, alpha: this.globalAlpha, lineWidth: this.lineWidth, font: this.font });
  }
  restore(): void {
    const top = this.stack.pop();
    if (!top) throw new Error("restore() without save()");
    ({ matrix: this.matrix, clips: this.clips, alpha: this.globalAlpha, lineWidth: this.lineWidth, font: this.font } = top);
  }
  get depth(): number {
    return this.stack.length;
  }

  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.matrix = [a, b, c, d, e, f];
  }
  translate(x: number, y: number): void {
    this.matrix = multiply(this.matrix, [1, 0, 0, 1, x, y]);
  }
  scale(x: number, y: number): void {
    this.matrix = multiply(this.matrix, [x, 0, 0, y, 0, 0]);
  }
  rotate(angle: number): void {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    this.matrix = multiply(this.matrix, [cos, sin, -sin, cos, 0, 0]);
  }
  private get unit(): number {
    const [a, b] = this.matrix;
    return Math.hypot(a, b);
  }
  private quad(x: number, y: number, w: number, h: number): Polygon {
    return [apply(this.matrix, x, y), apply(this.matrix, x + w, y), apply(this.matrix, x + w, y + h), apply(this.matrix, x, y + h)];
  }

  beginPath(): void {
    this.path = [];
  }
  moveTo(x: number, y: number): void {
    this.path.push([apply(this.matrix, x, y)]);
  }
  lineTo(x: number, y: number): void {
    if (this.path.length === 0) this.path.push([]);
    this.path.at(-1)!.push(apply(this.matrix, x, y));
  }
  readonly closePath = (): void => {
    // Each traced polygon already counts as closed, so there is nothing to record.
  };
  rect(x: number, y: number, w: number, h: number): void {
    this.path.push(this.quad(x, y, w, h));
  }
  arc(x: number, y: number, r: number): void {
    this.ellipse(x, y, r, r);
  }
  ellipse(x: number, y: number, rx: number, ry: number): void {
    this.path.push(Array.from({ length: 8 }, (_, i) => apply(this.matrix, x + Math.cos((i * Math.PI) / 4) * rx, y + Math.sin((i * Math.PI) / 4) * ry)));
  }

  private mark(kind: Mark["kind"], polygons: Polygon[], grow: number, text?: string): void {
    if (this.globalAlpha <= 0) return;
    const points = polygons.flatMap(along).filter((point) => this.clips.every((clip) => inside(clip, point)));
    if (points.length === 0) return;
    const xs = points.map(({ x }) => x);
    const ys = points.map(({ y }) => y);
    this.marks.push({
      kind,
      points,
      grow,
      left: Math.min(...xs) - grow,
      right: Math.max(...xs) + grow,
      top: Math.min(...ys) - grow,
      bottom: Math.max(...ys) + grow,
      ...(text === undefined ? {} : { text }),
    });
  }

  fill(): void {
    this.mark("fill", this.path, 0);
  }
  /** A mitred corner of the panels here reaches at most 1.6 half widths out. */
  stroke(): void {
    this.mark("stroke", this.path, (this.lineWidth / 2) * 1.6 * this.unit);
  }
  clip(): void {
    this.clips = [...this.clips, this.path.flat()];
  }
  fillRect(x: number, y: number, w: number, h: number): void {
    this.mark("rect", [this.quad(x, y, w, h)], 0);
  }
  strokeRect(x: number, y: number, w: number, h: number): void {
    this.mark("stroke", [this.quad(x, y, w, h)], (this.lineWidth / 2) * this.unit);
  }
  readonly clearRect = (): void => {
    // Every mark is kept for the test to read, so clearing erases none of them.
  };

  private get size(): number {
    return Number.parseFloat(this.font.split(" ").find((part) => part.endsWith("px")) ?? "10");
  }
  measureText(text: string): { width: number } {
    return { width: [...text].filter((char) => !COMBINING.test(char)).length * this.size * 0.6 };
  }
  private alignedLeft(x: number, width: number): number {
    if (this.textAlign === "center") return x - width / 2;
    return this.textAlign === "right" || this.textAlign === "end" ? x - width : x;
  }
  private run(text: string, x: number, y: number): Polygon {
    const { width } = this.measureText(text);
    const left = this.alignedLeft(x, width);
    // Only Thai stacks marks above the letters. Digits and Latin end at 0.76 of the size.
    const above = this.size * (/^[\x20-\x7e]*$/.test(text) ? 0.8 : 1.15);
    return this.quad(left, y - above, width, above + this.size * 0.45);
  }
  fillText(text: string, x: number, y: number): void {
    this.mark("text", [this.run(text, x, y)], 0, text);
  }
  strokeText(text: string, x: number, y: number): void {
    this.mark("text", [this.run(text, x, y)], (this.lineWidth / 2) * this.unit, text);
  }

  drawImage(_image: unknown, x: number, y: number, w: number, h: number): void {
    const [left, top] = [x + w * STICKER_INSET.side, y + h * STICKER_INSET.top];
    this.mark("image", [this.quad(left, top, w * (1 - 2 * STICKER_INSET.side), h * (1 - STICKER_INSET.top - STICKER_INSET.bottom))], 0);
  }

  /** For the painters, which only ever see a CanvasRenderingContext2D. */
  get asContext(): CanvasRenderingContext2D {
    return this as unknown as CanvasRenderingContext2D;
  }
}

interface SafeArea {
  top: number;
  bottom: number;
  left: number;
  right: number;
  railX: number;
  railY: number;
}

/** Whether all of a mark lies where TikTok covers nothing (docs/05 §4). */
export function inSafeArea({ grow, points }: Mark, safe: SafeArea): boolean {
  const g = grow - 0.5;
  return points.every(
    ({ x, y }) => x - g >= safe.left && x + g <= safe.right && y - g >= safe.top && y + g <= safe.bottom && !(x + g > safe.railX && y + g > safe.railY),
  );
}
