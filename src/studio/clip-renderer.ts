import { Application } from "pixi.js";
import { FPS, type ClipTimeline } from "../audio/offline";
import { hudSnapshot } from "../components/arena/hud-snapshot";
import type { ArenaMatch } from "../components/arena/match-setup";
import { createMatch, stepMatch } from "../core/sim/match";
import { ArenaScene } from "../render/arena-scene";
import { paintCallouts } from "../render/callouts";
import { loadFonts } from "../render/fonts";
import { STAGE } from "../render/layout";
import type { Pictures } from "../render/sticker-pose";
import { loadPictures, loadStickers } from "../render/stickers";
import { COLORS } from "../render/theme";
import { CutIns, paintCutIn } from "./cut-ins";
import type { DirectorOptions } from "./director";
import { captionsOf, HpTrail, hudPictures, paintCaptions, paintHud } from "./hud-painter";
import { introPictures, type IntroTimeline } from "./intro";
import { paintIntro } from "./intro-painter";

/** What `open` loads and hands to the renderer. */
interface ClipParts {
  canvas: HTMLCanvasElement;
  app: Application;
  match: ArenaMatch;
  timeline: ClipTimeline;
  intro: IntroTimeline | null;
  director: DirectorOptions;
  stickers: ConstructorParameters<typeof ArenaScene>[2];
  pictures: Pictures;
}

/**
 * Draws a clip frame by frame on one 1080 × 1920 canvas: the PixiJS arena, then everything that is Canvas 2D. It
 * has no clock. Frame `i` always looks the same, whatever the machine and however long it takes.
 */
export class ClipRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly app: Application;
  private readonly match: ArenaMatch;
  private readonly timeline: ClipTimeline;
  private readonly intro: IntroTimeline | null;
  private readonly director: DirectorOptions;
  private readonly pictures: Pictures;
  private readonly state;
  private readonly scene: ArenaScene;
  private readonly cutIns = new CutIns();
  private readonly trail = new HpTrail();
  private readonly context: CanvasRenderingContext2D;
  /** The last frame that was played. */
  private frame = -1;

  private constructor({ app, canvas, director, intro, match, pictures, stickers, timeline }: ClipParts) {
    this.canvas = canvas;
    this.app = app;
    this.match = match;
    this.timeline = timeline;
    this.intro = intro;
    this.director = director;
    this.pictures = pictures;
    this.context = canvas.getContext("2d", { alpha: false })!;
    this.state = createMatch(match.config, match.content);
    this.scene = new ArenaScene(this.state, match.lineup, stickers);
    app.stage.addChild(this.scene.root);
  }

  /** Load the art and the fonts and open a PixiJS application of its own. Call `destroy` when done. */
  static async open(match: ArenaMatch, timeline: ClipTimeline, intro: IntroTimeline | null, director: DirectorOptions): Promise<ClipRenderer> {
    const ids = [...new Set(match.lineup.map(({ fighter }) => fighter.id))];
    const [stickers, pictures] = await Promise.all([
      Promise.all(ids.map(async (id) => [id, await loadStickers(id)] as const)),
      loadPictures([...(intro ? introPictures(intro) : []), ...hudPictures(match.lineup), ...ids.map((id) => [id, "skill"] as const)]),
      loadFonts(),
    ]);
    const canvas = document.createElement("canvas");
    canvas.width = STAGE.width;
    canvas.height = STAGE.height;
    const app = new Application();
    await app.init({ preference: "webgl", antialias: true, autoStart: false, background: COLORS.asphalt, width: STAGE.width, height: STAGE.height, resolution: 1 });
    try {
      return new ClipRenderer({ canvas, app, match, timeline, intro, director, stickers: new Map(stickers), pictures });
    } catch (error) {
      app.destroy({ removeView: true }, { children: true });
      throw error;
    }
  }

  /** Bring the canvas to `frame`. Frames only ever go forward, and the ones skipped are played but not painted. */
  show(frame: number): void {
    while (this.frame < frame) this.advance(++this.frame);
    const { context, intro } = this;
    if (intro && frame < this.timeline.matchFrame) paintIntro(context, intro, frame / FPS, this.pictures);
    else this.paintMatch(frame);
  }

  private advance(frame: number): void {
    const { cutIns, match, scene, state, timeline } = this;
    if (frame < timeline.matchFrame) return;
    if (timeline.tickFrames[state.tick] === frame) {
      stepMatch(state);
      scene.observe(state);
      cutIns.observe(state, match.lineup);
    }
    // A hitstop holds the ticks, not the sparks: everything else moves on with every frame.
    const seconds = frame === timeline.matchFrame ? 0 : 1 / FPS;
    cutIns.advance(seconds);
    this.trail.advance(hudSnapshot(state, match.lineup), seconds);
    scene.draw({ state, alpha: 1, seconds, calm: false });
  }

  private paintMatch(frame: number): void {
    const { app, context, cutIns, director, match, pictures, scene, state, timeline } = this;
    app.render();
    // In the same task as the render, while WebGL still has the picture.
    context.drawImage(app.canvas, 0, 0, STAGE.width, STAGE.height);

    const cutIn = director.showCutIns ? cutIns.live : null;
    if (director.showCallouts) paintCallouts(context, scene.callouts.live, scene.view, false, cutIn ? 1 - cutIns.focus : 1);
    if (cutIn) paintCutIn(context, cutIn, pictures, false);

    const captions = captionsOf(match, director, (frame - timeline.matchFrame) / FPS);
    if (director.showHud) paintHud(context, hudSnapshot(state, match.lineup), pictures, { ...captions, trail: this.trail.shares, sinceEnd: (frame - timeline.tickFrames.at(-1)!) / FPS });
    else paintCaptions(context, captions);
  }

  destroy(): void {
    this.scene.destroy();
    this.app.destroy({ removeView: true }, { children: true });
    // Gives the memory back at once instead of at the next garbage collection.
    this.canvas.width = 0;
    this.canvas.height = 0;
  }
}
