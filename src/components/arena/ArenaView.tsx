"use client";

import { Application } from "pixi.js";
import { useEffect, useRef, useState } from "react";
import { TICK_SECONDS } from "../../core/sim/constants";
import { createMatch, stepMatch } from "../../core/sim/match";
import { ArenaScene } from "../../render/arena-scene";
import { paintCallouts } from "../../render/callouts";
import { STAGE } from "../../render/layout";
import { mountPixi } from "../../render/pixi-app";
import { hitstop, Playback } from "../../render/playback";
import { loadStickers } from "../../render/stickers";
import { COLORS } from "../../render/theme";
import { Hud } from "./Hud";
import { hudSnapshot, type HudState } from "./hud-snapshot";
import type { ArenaMatch } from "./match-setup";
import { SafeZoneGuide } from "./SafeZoneGuide";

interface ArenaControls {
  playing: boolean;
  speed: number;
  /** Goes up by one for every single tick asked for while paused. */
  steps: number;
}

interface ArenaViewProps {
  /** A new object starts a new match, even with the same seed. */
  match: ArenaMatch;
  controls: ArenaControls;
  showSafeZones: boolean;
}

/** The HUD changes a dozen times a second. CSS fills the gaps, and React stays out of the frame loop. */
const HUD_INTERVAL_MS = 80;

const pixelRatio = () => Math.min(2, window.devicePixelRatio);

/** Canvas text falls back to a system font without a word if Kanit is not there yet. */
const loadFonts = () => Promise.all([700, 900].map((weight) => document.fonts.load(`${weight} 40px Kanit`, "โป้ง! x2 0")));

/** One match: the PixiJS arena, the Canvas 2D text over it and the HUD over both. */
export function ArenaView({ controls, match, showSafeZones }: ArenaViewProps) {
  const frame = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLCanvasElement>(null);
  const latest = useRef(controls);
  const [app, setApp] = useState<Application | null>(null);
  const [scale, setScale] = useState(0);
  const [hud, setHud] = useState<HudState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    latest.current = controls;
  }, [controls]);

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
      const ids = [...new Set(match.lineup.map(({ fighter }) => fighter.id))];
      const [stickers] = await Promise.all([Promise.all(ids.map(async (id) => [id, await loadStickers(id)] as const)), loadFonts()]);
      if (cancelled) return;

      const state = createMatch(match.config, match.content);
      const current = new ArenaScene(state, match.lineup, new Map(stickers));
      const playback = new Playback();
      scene = current;
      app.stage.addChild(current.root);
      setHud(hudSnapshot(state, match.lineup));

      const tick = () => {
        stepMatch(state);
        current.observe(state);
        return hitstop(state.events);
      };
      let last = performance.now();
      let hudDue = 0;
      let handled = latest.current.steps;
      let alpha = 1;

      const draw = (now: number) => {
        request = requestAnimationFrame(draw);
        const seconds = Math.max(0, now - last) / 1000;
        last = now;
        const { playing, speed, steps } = latest.current;
        let elapsed = 0;
        if (playing) {
          playback.speed = speed;
          alpha = playback.advance(seconds, tick);
          elapsed = Math.min(0.1, seconds) * speed;
        } else if (handled < steps) {
          for (; handled < steps; handled++) tick();
          alpha = 1;
          elapsed = TICK_SECONDS;
        }
        handled = steps;

        const calm = calmQuery.matches;
        current.draw({ state, alpha, seconds: elapsed, calm });
        const { height, width } = context.canvas;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, width, height);
        context.scale(width / STAGE.width, height / STAGE.height);
        paintCallouts(context, current.callouts.live, current.view, calm);
        app.render();

        if (elapsed > 0 && now >= hudDue) {
          hudDue = now + HUD_INTERVAL_MS;
          setHud(hudSnapshot(state, match.lineup));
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
    };
  }, [app, match]);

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
        {hud && scale > 0 && <Hud hud={hud} />}
        {hud && scale > 0 && (
          <p className="absolute top-[1462px] left-[40px] w-[860px] truncate text-[30px] leading-[46px] text-paper/80">
            {match.content.map.nameTh}
            <span className="ml-[20px] tabular-nums text-paper/55">ซีด {match.config.seed}</span>
          </p>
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
