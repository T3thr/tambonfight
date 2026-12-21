"use client";

import { Application } from "pixi.js";
import { useEffect, useRef, useState } from "react";
import { SfxPlayer } from "../../audio/player";
import { cuesOf, introCues } from "../../audio/score";
import { TICK_SECONDS } from "../../core/sim/constants";
import { createMatch, stepMatch } from "../../core/sim/match";
import { ArenaScene } from "../../render/arena-scene";
import { paintCallouts } from "../../render/callouts";
import { loadFonts } from "../../render/fonts";
import { STAGE } from "../../render/layout";
import { mountPixi } from "../../render/pixi-app";
import { hitstop, Playback } from "../../render/playback";
import { loadPictures, loadStickers } from "../../render/stickers";
import { COLORS } from "../../render/theme";
import { CutIns, paintCutIn } from "../../studio/cut-ins";
import { DEFAULT_DIRECTOR, type DirectorOptions } from "../../studio/director";
import { captionsOf, paintCaptions } from "../../studio/hud-painter";
import { INTRO, introPictures, introTimeline } from "../../studio/intro";
import { paintIntro } from "../../studio/intro-painter";
import { Hud } from "./Hud";
import { hudSnapshot, type HudState } from "./hud-snapshot";
import type { ArenaMatch } from "./match-setup";
import { SafeZoneGuide } from "./SafeZoneGuide";

interface ArenaControls {
  playing: boolean;
  speed: number;
  /** Goes up by one for every single tick asked for while paused. */
  steps: number;
  /** Open the match with the arcade intro. Read when a match starts; switched off, it skips an intro that is showing. */
  intro: boolean;
  sound: boolean;
}

interface ArenaViewProps {
  /** A new object starts a new match, even with the same seed. */
  match: ArenaMatch;
  controls: ArenaControls;
  /** A guide over the preview. A clip never has it. */
  showSafeZones: boolean;
  /** What the studio switches on and off, to show the match as a clip would. Left out, everything is on. */
  director?: Partial<ArenaDirector>;
  /** Holds the match whatever the controls say, and stops drawing, so that an export has the machine to itself. */
  paused?: boolean;
}

type ArenaDirector = Pick<DirectorOptions, "showHud" | "showCallouts" | "showCutIns" | "hookHeadline" | "watermark">;

/** The HUD changes a dozen times a second. CSS fills the gaps, and React stays out of the frame loop. */
const HUD_INTERVAL_MS = 80;
/** As in Playback: a tab that was in the background must not jump ahead. */
const LONGEST_FRAME = 0.1;

const pixelRatio = () => Math.min(2, window.devicePixelRatio);

/** Wipes the text layer and sets it to the stage's own units. */
function clearStage(context: CanvasRenderingContext2D): void {
  const { height, width } = context.canvas;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, width, height);
  context.scale(width / STAGE.width, height / STAGE.height);
}

/** One match: the intro, then the PixiJS arena with the Canvas 2D text over it and the HUD over both. */
export function ArenaView({ controls, director, match, paused = false, showSafeZones }: Readonly<ArenaViewProps>) {
  const frame = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLCanvasElement>(null);
  const shown = { ...DEFAULT_DIRECTOR, ...director };
  const latest = useRef({ controls, director: shown, paused });
  /** The canvases have lost their picture, so even a held match has to be drawn again. */
  const stale = useRef(true);
  const [app, setApp] = useState<Application | null>(null);
  const [scale, setScale] = useState(0);
  const [hud, setHud] = useState<HudState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inIntro, setInIntro] = useState(false);
  // Opens no AudioContext until the first click or key press.
  const [player] = useState(() => new SfxPlayer());

  useEffect(() => {
    latest.current = { controls, director: { ...DEFAULT_DIRECTOR, ...director }, paused };
  }, [controls, director, paused]);

  useEffect(() => {
    player.setMuted(!controls.sound);
  }, [controls.sound, player]);

  useEffect(() => {
    const unlock = () => player.unlock();
    const gestures = ["pointerdown", "pointerup", "keydown"] as const;
    for (const type of gestures) window.addEventListener(type, unlock);
    return () => {
      for (const type of gestures) window.removeEventListener(type, unlock);
      player.close();
    };
  }, [player]);

  // Declared before the effect that owns the application, so that on unmount the loop stops before it is destroyed.
  useEffect(() => {
    if (!app) return;
    const calmQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const context = text.current!.getContext("2d")!;
    let request = 0;
    let scene: ArenaScene | null = null;
    let cancelled = false;

    const start = async () => {
      setError(null);
      const calm = calmQuery.matches;
      const state = createMatch(match.config, match.content);
      const { lineup } = match;
      const timeline = latest.current.controls.intro
        ? introTimeline({ seed: match.config.seed, lineup, roster: match.content.roster, registry: state.registry }, calm)
        : null;
      const ids = [...new Set(lineup.map(({ fighter }) => fighter.id))];
      const [stickers, pictures] = await Promise.all([
        Promise.all(ids.map(async (id) => [id, await loadStickers(id)] as const)),
        loadPictures([...(timeline ? introPictures(timeline) : []), ...ids.map((id) => [id, "skill"] as const)]),
        loadFonts(),
      ]);
      if (cancelled) return;

      const current = new ArenaScene(state, lineup, new Map(stickers));
      const cutIns = new CutIns();
      const playback = new Playback();
      scene = current;
      app.stage.addChild(current.root);
      // Drawn once under the intro, so that the first frame of the fight is not the one that sets up the GPU.
      current.draw({ state, alpha: 1, seconds: 0, calm });
      app.render();
      setHud(hudSnapshot(state, lineup));
      setInIntro(timeline !== null);
      player.hush();
      stale.current = true;

      const isFighter = (entityId: number) => lineup.some((entry) => entry.entityId === entityId);
      const tick = () => {
        stepMatch(state);
        current.observe(state);
        cutIns.observe(state, lineup);
        // Heard when the tick is shown: after a hitstop, not at tick / 60.
        player.play(cuesOf(state.events, state.registry.abilities, isFighter));
        return hitstop(state.events);
      };
      const introSounds = timeline ? introCues(timeline) : [];
      let introAt = timeline ? 0 : INTRO.end;
      let heard = -Infinity;
      let last = performance.now();
      let hudDue = 0;
      let handled = latest.current.controls.steps;
      let wasPlaying = false;
      let alpha = 1;
      // Seconds of fight shown so far, hitstops included: the clock a clip runs on.
      let fought = 0;

      /** Moves the intro on by `moved` seconds and paints it. False once it is over. */
      const showIntro = (moved: number, wanted: boolean): boolean => {
        introAt = wanted ? introAt + moved : INTRO.end;
        // An intro switched off is skipped in silence, not with every tick it had left at once.
        if (wanted) player.play(introSounds.filter(({ at }) => at > heard && at <= introAt));
        heard = introAt;
        // A sum of sixtieths can fall a hair short of the end.
        if (introAt < INTRO.end - 1e-9) {
          paintIntro(context, timeline!, introAt, pictures);
          return true;
        }
        introAt = INTRO.end;
        setInIntro(false);
        return false;
      };

      /** Plays the fight on, or takes the single ticks asked for. Returns the seconds of it that went by. */
      const fight = (playing: boolean, seconds: number, speed: number, stepped: number): number => {
        if (playing) {
          playback.speed = speed;
          alpha = playback.advance(seconds, tick);
          return Math.min(LONGEST_FRAME, seconds) * speed;
        }
        if (stepped <= 0) return 0;
        for (let i = 0; i < stepped; i++) tick();
        alpha = 1;
        return TICK_SECONDS;
      };

      const paintText = (director: DirectorOptions, calm: boolean) => {
        const cutIn = director.showCutIns ? cutIns.live : null;
        if (director.showCallouts) paintCallouts(context, current.callouts.live, current.view, calm, cutIn ? 1 - cutIns.focus : 1);
        if (cutIn) paintCutIn(context, cutIn, pictures, calm);
        paintCaptions(context, captionsOf(match, director, fought));
      };

      const draw = (now: number) => {
        request = requestAnimationFrame(draw);
        const seconds = Math.max(0, now - last) / 1000;
        last = now;
        const { controls, director, paused } = latest.current;
        const { intro, speed, steps } = controls;
        const playing = controls.playing && !paused;
        const stepped = paused ? 0 : steps - handled;
        handled = steps;
        if (wasPlaying && !playing) player.hush();
        wasPlaying = playing;
        if (paused && !stale.current) return;
        stale.current = false;
        const calm = calmQuery.matches;
        clearStage(context);

        let elapsed = 0;
        if (introAt < INTRO.end) {
          const moved = playing ? Math.min(LONGEST_FRAME, seconds) * speed : stepped * TICK_SECONDS;
          if (showIntro(moved, intro)) return;
        } else {
          elapsed = fight(playing, seconds, speed, stepped);
        }

        // The same layers in the same order as ClipRenderer, with the HUD in the DOM on top.
        fought += elapsed;
        cutIns.advance(elapsed);
        current.draw({ state, alpha, seconds: elapsed, calm });
        paintText(director, calm);
        app.render();

        if (elapsed > 0 && now >= hudDue) {
          hudDue = now + HUD_INTERVAL_MS;
          setHud(hudSnapshot(state, lineup));
        }
      };
      request = requestAnimationFrame(draw);
    };

    start().catch((reason: unknown) => {
      if (!cancelled) setError(String(reason));
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(request);
      scene?.destroy();
      player.hush();
    };
  }, [app, match, player]);

  useEffect(() => {
    const unmount = mountPixi(
      new Application(),
      {
        preference: "webgl",
        antialias: true,
        autoDensity: true,
        autoStart: false,
        background: COLORS.asphalt,
        resolution: pixelRatio(),
      },
      (ready) => {
        host.current?.appendChild(ready.canvas);
        setApp(ready);
      },
      (reason) => setError(String(reason)),
    );
    return () => {
      setApp(null);
      unmount();
    };
  }, []);

  // One size for all three layers.
  useEffect(() => {
    if (!app) return;
    const element = frame.current!;
    const fit = () => {
      const { clientHeight: height, clientWidth: width } = element;
      if (width === 0) return;
      app.renderer.resize(width, height);
      app.stage.scale.set(width / STAGE.width);
      text.current!.width = Math.round(width * pixelRatio());
      text.current!.height = Math.round(height * pixelRatio());
      stale.current = true;
      setScale(width / STAGE.width);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [app]);

  return (
    <div ref={frame} className="relative aspect-9/16 w-full overflow-hidden bg-asphalt outline-1 outline-paper/20" data-testid="arena">
      <div ref={host} className="absolute inset-0" />
      <div className="absolute inset-0" aria-hidden>
        <canvas ref={text} className="size-full" />
      </div>
      <div className="absolute top-0 left-0 origin-top-left" style={{ width: STAGE.width, height: STAGE.height, transform: `scale(${scale})` }}>
        {hud && scale > 0 && shown.showHud && (
          // Laid out under the intro, so that its portraits are ready the moment the fight starts.
          <div className={inIntro ? "invisible" : undefined}>
            <Hud hud={hud} />
          </div>
        )}
        {showSafeZones && <SafeZoneGuide />}
      </div>
      {error && (
        <p role="alert" className="absolute inset-x-4 top-1/2 border-3 border-ink bg-paper p-4 text-ink">
          เปิดสนามไม่ได้ ลองอัปเดตเบราว์เซอร์หรือเปิดใช้ WebGL แล้วโหลดหน้านี้ใหม่{" "}
          <span className="mt-2 block text-sm break-all text-pencil">{error}</span>
        </p>
      )}
    </div>
  );
}
