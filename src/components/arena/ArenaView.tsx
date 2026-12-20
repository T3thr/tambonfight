"use client";

import { Application } from "pixi.js";
import { useEffect, useRef, useState } from "react";
import { SfxPlayer } from "../../audio/player";
import { cuesOf, introCues } from "../../audio/score";
import { TICK_SECONDS } from "../../core/sim/constants";
import { createMatch, stepMatch } from "../../core/sim/match";
import { ArenaScene } from "../../render/arena-scene";
import { paintCallouts } from "../../render/callouts";
import { STAGE } from "../../render/layout";
import { mountPixi } from "../../render/pixi-app";
import { hitstop, Playback } from "../../render/playback";
import { loadPictures, loadStickers } from "../../render/stickers";
import { COLORS } from "../../render/theme";
import { CutIns, paintCutIn } from "../../studio/cut-ins";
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
  showSafeZones: boolean;
}

/** The HUD changes a dozen times a second. CSS fills the gaps, and React stays out of the frame loop. */
const HUD_INTERVAL_MS = 80;
/** As in Playback: a tab that was in the background must not jump ahead. */
const LONGEST_FRAME = 0.1;

const pixelRatio = () => Math.min(2, window.devicePixelRatio);

/** Canvas text falls back to a system font without a word if Kanit is not there yet. */
const loadFonts = () => Promise.all([700, 900].map((weight) => document.fonts.load(`${weight} 40px Kanit`, "โป้ง! x2 0")));

/** One match: the intro, then the PixiJS arena with the Canvas 2D text over it and the HUD over both. */
export function ArenaView({ controls, match, showSafeZones }: ArenaViewProps) {
  const frame = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLCanvasElement>(null);
  const latest = useRef(controls);
  const [app, setApp] = useState<Application | null>(null);
  const [scale, setScale] = useState(0);
  const [hud, setHud] = useState<HudState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inIntro, setInIntro] = useState(false);
  // Opens no AudioContext until the first click or key press.
  const [player] = useState(() => new SfxPlayer());

  useEffect(() => {
    latest.current = controls;
    player.setMuted(!controls.sound);
  }, [controls, player]);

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
      const timeline = latest.current.intro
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
      let handled = latest.current.steps;
      let wasPlaying = latest.current.playing;
      let alpha = 1;

      const draw = (now: number) => {
        request = requestAnimationFrame(draw);
        const seconds = Math.max(0, now - last) / 1000;
        last = now;
        const { intro, playing, speed, steps } = latest.current;
        const stepped = steps - handled;
        handled = steps;
        if (wasPlaying && !playing) player.hush();
        wasPlaying = playing;
        const calm = calmQuery.matches;
        const { height, width } = context.canvas;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, width, height);
        context.scale(width / STAGE.width, height / STAGE.height);

        let elapsed = 0;
        if (introAt < INTRO.end) {
          introAt = !intro ? INTRO.end : introAt + (playing ? Math.min(LONGEST_FRAME, seconds) * speed : stepped * TICK_SECONDS);
          // An intro switched off is skipped in silence, not with every tick it had left at once.
          if (intro) player.play(introSounds.filter(({ at }) => at > heard && at <= introAt));
          heard = introAt;
          // A sum of sixtieths can fall a hair short of the end.
          if (introAt < INTRO.end - 1e-9) {
            paintIntro(context, timeline!, introAt, pictures);
            return;
          }
          introAt = INTRO.end;
          setInIntro(false);
        } else if (playing) {
          playback.speed = speed;
          alpha = playback.advance(seconds, tick);
          elapsed = Math.min(LONGEST_FRAME, seconds) * speed;
        } else if (stepped > 0) {
          for (let i = 0; i < stepped; i++) tick();
          alpha = 1;
          elapsed = TICK_SECONDS;
        }

        cutIns.advance(elapsed);
        current.draw({ state, alpha, seconds: elapsed, calm });
        paintCallouts(context, current.callouts.live, current.view, calm, 1 - cutIns.focus);
        if (cutIns.live) paintCutIn(context, cutIns.live, pictures, calm);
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
      setScale(width / STAGE.width);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [app]);

  return (
    <div ref={frame} className="relative aspect-9/16 w-full overflow-hidden bg-asphalt outline-1 outline-paper/20" data-testid="arena">
      <div ref={host} className="absolute inset-0" />
      <canvas ref={text} className="absolute inset-0 size-full" aria-hidden />
      <div className="absolute top-0 left-0 origin-top-left" style={{ width: STAGE.width, height: STAGE.height, transform: `scale(${scale})` }}>
        {hud && scale > 0 && (
          // Laid out under the intro, so that its portraits are ready the moment the fight starts.
          <div className={inIntro ? "invisible" : undefined}>
            <Hud hud={hud} />
            <p className="absolute top-[1462px] left-[40px] w-[860px] truncate text-[30px] leading-[46px] text-paper/80">
              {match.content.map.nameTh}
              <span className="ml-[20px] tabular-nums text-paper/55">ซีด {match.config.seed}</span>
            </p>
          </div>
        )}
        {showSafeZones && <SafeZoneGuide />}
      </div>
      {error && (
        <p role="alert" className="absolute inset-x-4 top-1/2 border-3 border-ink bg-paper p-4 text-ink">
          เปิดสนามไม่ได้ ลองอัปเดตเบราว์เซอร์หรือเปิดใช้ WebGL แล้วโหลดหน้านี้ใหม่
          <span className="mt-2 block text-sm break-all text-pencil">{error}</span>
        </p>
      )}
    </div>
  );
}
