import { BlobSource, BufferTarget, EncodedPacket, EncodedVideoPacketSource, Input, Output, WEBM, WebMOutputFormat } from "mediabunny";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clipTimeline, FPS, renderSoundtrack, SAMPLE_RATE } from "../src/audio/offline";
import { cuesOf, introCues } from "../src/audio/score";
import { hudSnapshot, type HudState } from "../src/components/arena/hud-snapshot";
import { buildMatch, changeSetup, DEFAULT_SETUP, game, MODES, type ArenaMatch, type MatchSetup } from "../src/components/arena/match-setup";
import { createMatch, runMatch, stepMatch } from "../src/core/sim/match";
import { SAFE } from "../src/render/layout";
import { hitstop } from "../src/render/playback";
import type { Pictures } from "../src/render/sticker-pose";
import { DEFAULT_DIRECTOR } from "../src/studio/director";
import { exportClip, probeExportSupport } from "../src/studio/exporter";
import { exportFileName } from "../src/studio/filename";
import { HpTrail, hudPictures, paintCaptions, paintHud, type HudOptions } from "../src/studio/hud-painter";
import { introTimeline } from "../src/studio/intro";
import { withDuration } from "../src/studio/webm";
import { StubContext } from "./fixtures/audio";
import { inSafeArea, RecordingContext, type Mark } from "./fixtures/canvas";

const matchOf = (change: Partial<MatchSetup> = {}) => buildMatch(changeSetup(DEFAULT_SETUP, change));
const introOf = ({ config, lineup }: ArenaMatch) => introTimeline({ seed: config.seed, lineup, roster: game.roster, registry: game }, false);

/* ─── The painted HUD ──────────────────────────────────────── */

describe("the painted HUD", () => {
  const blank: Pictures = () => ({ art: {} as CanvasImageSource, rim: {} as CanvasImageSource });
  const CAPTIONS = { mapName: "ลานวัดงานประจำปี (ยกแก๊ง)", seed: "ซีดยาวมาก".repeat(7), hookHeadline: "ใครจะรอดจากปากซอย? ดูให้จบแล้วจะรู้ว่าใครตัวจริง", watermark: "@tambonfight_official_channel" };
  const paint = (hud: HudState, options: Partial<HudOptions> = {}, pictures = blank) => {
    const context = new RecordingContext();
    paintHud(context.asContext, hud, pictures, { ...CAPTIONS, ...options });
    expect(context.depth, "save and restore pair up").toBe(0);
    return context.marks;
  };
  const texts = (marks: Mark[]) => marks.flatMap(({ text }) => (text ? [text] : []));
  const expectSafe = (marks: Mark[], label: string) => {
    for (const mark of marks) expect(inSafeArea(mark, SAFE), `${label}: ${mark.kind} ${mark.text ?? ""} ${mark.left},${mark.top} to ${mark.right},${mark.bottom}`).toBe(true);
  };

  it.each(MODES.map(({ id }) => id))("stays inside the safe area through a whole %s match, banner, headline and watermark included", (mode) => {
    const match = matchOf({ mode, seed: "paint" });
    const state = createMatch(match.config, match.content);
    const trail = new HpTrail();
    for (;;) {
      const hud = hudSnapshot(state, match.lineup);
      trail.advance(hud, 1 / FPS);
      if (state.tick % 20 === 0 || state.result) expectSafe(paint(hud, { trail: trail.shares }), `${mode} tick ${state.tick}`);
      if (state.result) break;
      stepMatch(state);
    }
    const hud = hudSnapshot(state, match.lineup);
    for (let frame = 0; frame <= 2.5 * FPS; frame++) expectSafe(paint(hud, { sinceEnd: frame / FPS }), `${mode} ${frame} frames after the end`);
  });

  it("stays inside the safe area with every status at once, for a time-out and for a draw", () => {
    const chips = game.statuses.filter(({ maxStacks }) => maxStacks === 1).map(({ id, nameTh }, i) => ({ id, name: nameTh, good: i % 2 === 0 }));
    const stacks = game.statuses.filter(({ maxStacks }) => maxStacks > 1).map(({ id, maxStacks, nameTh }) => ({ id, name: nameTh, count: 1, max: maxStacks }));
    for (const { id: mode } of MODES) {
      const match = matchOf({ mode });
      const start = hudSnapshot(createMatch(match.config, match.content), match.lineup);
      for (const winnerTeamId of [0, 1, null]) {
        const result = { winnerTeamId, reason: "time_limit" as const, endTick: 3600 };
        const marks = paint({ ...start, fighters: start.fighters.map((fighter) => ({ ...fighter, chips, stacks, charge: 1 })), ringIn: 0, result });
        expectSafe(marks, `${mode} won by ${winnerTeamId}`);
        expect(texts(marks)).toContain("หมดเวลา");
        expect(texts(marks)).toContain("วงบีบแล้ว");
        if (winnerTeamId === null) expect(texts(marks)).toContain("เสมอ");
      }
    }
  });

  it("says what the DOM HUD says", () => {
    const match = matchOf({ mode: "2v2", seed: "words" });
    const state = createMatch(match.config, match.content);
    const start = hudSnapshot(state, match.lineup);
    const opening = texts(paint(start, { hookHeadline: "ใครรอด?", watermark: "@me", mapName: "ปากซอย", seed: "s1" }));
    for (const { hp, name } of start.fighters) expect(opening).toEqual(expect.arrayContaining([name, `${hp}`]));
    expect(opening).toEqual(expect.arrayContaining([`${start.secondsLeft}`, `วงบีบใน ${start.ringIn}`, "ใครรอด?", "@me", "ปากซอย", "ซีด s1"]));
    expect(opening.some((text) => text.includes("ชนะ"))).toBe(false);
    while (!state.result) stepMatch(state);
    const end = hudSnapshot(state, match.lineup);
    expect(texts(paint(end, { sinceEnd: 2 })).join()).toMatch(/น็อก!.*(ทีมแดงชนะ|ทีมน้ำเงินชนะ)/);
    expect(texts(paint(end, { sinceEnd: 0.5 })).join(), "the banner waits for the last hit to land").not.toContain("ชนะ");
  });

  it("never paints the safe-zone guide, whatever the preview shows", () => {
    const { fighters, ...rest } = hudSnapshot(createMatch(matchOf().config, matchOf().content), matchOf().lineup);
    const painted = texts(paint({ fighters, ...rest }));
    const labels = ["แท็บและช่องค้นหา", "แคปชันและเพลง", "ปุ่มไลก์"];
    const guide = readFileSync("src/components/arena/SafeZoneGuide.tsx", "utf8");
    for (const label of labels) {
      expect(guide).toContain(label);
      expect(painted).not.toContain(label);
    }
    // The exporter's modules do not know the guide, or the switch for it.
    for (const file of ["hud-painter", "clip-renderer", "exporter"]) expect(readFileSync(`src/studio/${file}.ts`, "utf8")).not.toMatch(/SafeZoneGuide|showSafeZones/);
  });

  it("asks only for the pictures it names, so that an exporter can load them first", () => {
    const match = matchOf({ mode: "royale", seed: "pictures" });
    const wanted = new Set(hudPictures(match.lineup).map(([id, state]) => `${id}/${state}`));
    const state = createMatch(match.config, match.content);
    while (!state.result) {
      stepMatch(state);
      if (state.tick % 60 === 0 || state.result) {
        paint(hudSnapshot(state, match.lineup), {}, (id, pose) => {
          expect(wanted).toContain(`${id}/${pose}`);
          return blank(id, pose);
        });
      }
    }
  });

  it("keeps the headline, the watermark and the map line when the HUD is switched off", () => {
    const context = new RecordingContext();
    paintCaptions(context.asContext, { mapName: "ปากซอย", seed: "s1", hookHeadline: "ใครรอด?", watermark: "@me" });
    expect(texts(context.marks)).toEqual(["@me", "ปากซอย", "ซีด s1", "ใครรอด?"]);
    expectSafe(context.marks, "captions");
  });

  it("holds a lost share of the bar for a moment, then drains it", () => {
    const trail = new HpTrail();
    const hud = (hp: number) => ({ ...hudSnapshot(createMatch(matchOf().config, matchOf().content), matchOf().lineup), fighters: [{ entityId: 1, hp, maxHp: 100 }] }) as unknown as HudState;
    trail.advance(hud(100), 1 / FPS);
    for (let i = 0; i < 6; i++) trail.advance(hud(40), 1 / FPS);
    expect(trail.shares.get(1)).toBe(1);
    for (let i = 0; i < 60; i++) trail.advance(hud(40), 1 / FPS);
    expect(trail.shares.get(1)).toBeCloseTo(0.4, 1);
    trail.advance(hud(70), 1 / FPS);
    expect(trail.shares.get(1)).toBe(0.7);
  });
});

/* ─── The timeline and the soundtrack ──────────────────────── */

describe("the clip's timeline", () => {
  it("gives every tick a frame of its own, in order, and holds for exactly the hitstops", () => {
    for (const { id: mode } of MODES) {
      const match = matchOf({ mode, seed: "timeline" });
      const { frames, matchFrame, tickFrames } = clipTimeline(match, introOf(match));
      expect(matchFrame).toBe(108);
      expect(tickFrames[0]).toBe(109);
      const state = createMatch(match.config, match.content);
      let held = 0;
      for (const [i, frame] of tickFrames.entries()) {
        expect(frame).toBe(matchFrame + i + 1 + held);
        stepMatch(state);
        const hold = Math.round(hitstop(state.events) * FPS);
        if (hold > 0) expect(hold >= 2 && hold <= 4).toBe(true);
        if (!state.result) held += hold;
      }
      expect(state.result).not.toBeNull();
      expect(held, "a match without one hitstop proves nothing").toBeGreaterThan(0);
      expect(frames).toBe(matchFrame + 1 + state.tick + held + 2.5 * FPS);
      // Timestamps only ever grow, by one frame at a time.
      for (let i = 1; i < frames; i++) expect(i / FPS).toBeGreaterThan((i - 1) / FPS);
    }
  });

  it("starts with the fight when there is no intro", () => {
    const match = matchOf();
    const [plain, opened] = [clipTimeline(match, null), clipTimeline(match, introOf(match))];
    expect(plain).toMatchObject({ matchFrame: 0, frames: opened.frames - 108 });
    expect(plain.tickFrames).toEqual(opened.tickFrames.map((frame) => frame - 108));
  });

  it("puts every sound on the frame that shows it", () => {
    const match = matchOf({ seed: "sounds" });
    const intro = introOf(match);
    const { cues, frames, tickFrames } = clipTimeline(match, intro);
    const { events } = runMatch(match.config, match.content);
    const opening = introCues(intro);
    expect(cues.slice(0, opening.length)).toEqual(opening);
    const expected = tickFrames.flatMap((frame, i) => cuesOf(events.filter(({ tick }) => tick === i + 1), game.abilities, (entityId) => entityId <= 2).map((cue) => ({ ...cue, at: frame / FPS })));
    expect(cues.slice(opening.length)).toEqual(expected);
    for (const { at } of cues) expect(Math.abs(at * FPS - Math.round(at * FPS))).toBeLessThan(1e-9);
    expect(Math.max(...cues.map(({ at }) => at))).toBeLessThan(frames / FPS);
  });
});

describe("the soundtrack", () => {
  it("is stereo, as long as the clip, and takes out the delay of the limiter", async () => {
    const opened: { channels: number; length: number; ctx: StubContext }[] = [];
    const latency = 457;
    const track = await renderSoundtrack({ frames: 90, cues: [{ sound: "hop", amount: 0, at: 0 }, { sound: "ko", amount: 1, at: 0.5 }] }, (channels, length) => {
      const ctx = new StubContext();
      Object.assign(ctx, { latency, length });
      opened.push({ channels, length, ctx });
      return ctx.as as unknown as OfflineAudioContext;
    });
    const length = (90 / FPS) * SAMPLE_RATE;
    const main = opened.at(-1)!;
    // Rendered longer by the delay, so that moving it all forward cuts nothing off the end.
    expect([main.channels, main.length]).toEqual([2, length + latency]);
    for (const channel of [0, 1]) {
      const samples = track.getChannelData(channel);
      expect(samples).toHaveLength(length);
      // What went in at 0 and came out `latency` samples late is back at 0.
      expect(samples.findIndex((sample) => sample !== 0)).toBe(0);
    }
    expect(new Set(main.ctx.sources.map(({ started }) => started))).toEqual(new Set([0, 0.5]));
  });
});

/* ─── File names ───────────────────────────────────────────── */

describe("the file name", () => {
  const name = (change: Partial<MatchSetup>, ext = "mp4") => exportFileName(matchOf(change).config, ext);

  it("is made of ids, teams together", () => {
    expect(name({ seed: "pak-soi-1" })).toBe("tambonfight-temple_dog-vs-ufo_master-soi_and_mainroad_duel-pak-soi-1.mp4");
    expect(name({ mode: "2v2", seed: "x" }, "webm")).toBe("tambonfight-temple_dog-alley_rider-vs-ufo_master-checkpoint_cop-soi_and_mainroad_duel-x.webm");
  });

  it("is ASCII, short enough and different for every seed, Thai ones too", () => {
    const seeds = ["ปากซอย", "ปากซอย 1", "ปากซอย 2", "🐶", "...", "a/b\\c:d*?", "A B", "x".repeat(64), `${"x".repeat(63)}y`];
    const names = seeds.map((seed) => name({ mode: "royale", seed }));
    for (const file of names) {
      expect(file).toMatch(/^tambonfight-[a-z0-9_-]+[a-z0-9]\.mp4$/);
      expect(file.length).toBeLessThanOrEqual(255);
      expect(file).not.toMatch(/--|match/);
    }
    expect(new Set(names).size).toBe(seeds.length);
  });
});

/* ─── The probe ────────────────────────────────────────────── */

describe("the export probe", () => {
  afterEach(() => vi.unstubAllGlobals());

  const encoder = (codecs: RegExp) => ({ isConfigSupported: vi.fn((config: { codec: string }) => Promise.resolve({ supported: codecs.test(config.codec) })) });
  const recorder = (types: RegExp) => ({ isTypeSupported: (type: string) => types.test(type) });

  it("takes WebCodecs when it encodes H.264 at 1080 × 1920 and 60 fps, and a sound codec", async () => {
    const video = encoder(/^avc1/);
    vi.stubGlobal("VideoEncoder", video);
    vi.stubGlobal("AudioEncoder", encoder(/^mp4a/));
    vi.stubGlobal("MediaRecorder", recorder(/./));
    expect(await probeExportSupport()).toEqual({ mode: "webcodecs", mimeType: "video/mp4", videoCodec: "avc1.64002a", audioCodec: "aac" });
    expect(video.isConfigSupported).toHaveBeenCalledWith(expect.objectContaining({ codec: expect.stringMatching(/^avc1\./), width: 1080, height: 1920, framerate: 60 }));
    vi.stubGlobal("AudioEncoder", encoder(/^opus/));
    expect(await probeExportSupport()).toMatchObject({ mode: "webcodecs", audioCodec: "opus" });
    vi.stubGlobal("VideoEncoder", encoder(/^avc1\.42/));
    expect(await probeExportSupport()).toMatchObject({ videoCodec: "avc1.42002a" });
  });

  it("gives Safari the one profile it does not stall on", async () => {
    vi.stubGlobal("navigator", { vendor: "Apple Computer, Inc." });
    vi.stubGlobal("VideoEncoder", encoder(/^avc1/));
    expect(await probeExportSupport(false)).toMatchObject({ mode: "webcodecs", videoCodec: "avc1.42402a" });
  });

  it("falls back to MediaRecorder without H.264, without a sound codec, or without WebCodecs at all", async () => {
    vi.stubGlobal("MediaRecorder", recorder(/webm/));
    const webm = { mode: "mediarecorder", mimeType: "video/webm;codecs=vp9,opus" };
    expect(await probeExportSupport()).toEqual(webm);
    vi.stubGlobal("VideoEncoder", encoder(/^vp09/));
    vi.stubGlobal("AudioEncoder", encoder(/./));
    expect(await probeExportSupport()).toEqual(webm);
    vi.stubGlobal("VideoEncoder", { isConfigSupported: () => Promise.reject(new TypeError("bad config")) });
    expect(await probeExportSupport()).toEqual(webm);
    // Video but no sound encoder, as in Safari 16 to 18: only a silent clip can go the fast way.
    vi.stubGlobal("VideoEncoder", encoder(/^avc1/));
    vi.stubGlobal("AudioEncoder", undefined);
    expect(await probeExportSupport()).toEqual(webm);
    expect(await probeExportSupport(false)).toMatchObject({ mode: "webcodecs", audioCodec: null });
    vi.stubGlobal("VideoEncoder", undefined);
    vi.stubGlobal("MediaRecorder", recorder(/mp4/));
    expect(await probeExportSupport()).toEqual({ mode: "mediarecorder", mimeType: "video/mp4;codecs=avc1.64002a,mp4a.40.2" });
  });

  it("says so when there is no way to export, and the export then fails with a reason", async () => {
    expect(await probeExportSupport()).toEqual({ mode: "unsupported" });
    vi.stubGlobal("MediaRecorder", recorder(/never/));
    expect(await probeExportSupport()).toEqual({ mode: "unsupported" });
    await expect(exportClip({ match: matchOf(), director: DEFAULT_DIRECTOR })).rejects.toMatchObject({ name: "ExportError", reason: "unsupported" });
  });

  it("does nothing for an export that was aborted before it began", async () => {
    const onProgress = vi.fn();
    await expect(exportClip({ match: matchOf(), director: DEFAULT_DIRECTOR, signal: AbortSignal.abort(), onProgress })).rejects.toMatchObject({ name: "AbortError" });
    expect(onProgress).not.toHaveBeenCalled();
  });
});

/* ─── WebM ─────────────────────────────────────────────────── */

describe("the WebM header", () => {
  /** What MediaRecorder writes: a live stream, with neither a duration nor an index. */
  async function liveRecording(frames: number): Promise<Blob> {
    const target = new BufferTarget();
    const output = new Output({ format: new WebMOutputFormat({ appendOnly: true }), target });
    const source = new EncodedVideoPacketSource("vp8");
    output.addVideoTrack(source);
    await output.start();
    for (let i = 0; i < frames; i++) {
      const isKey = i % 30 === 0;
      // The start of a VP8 frame: frame tag, start code, then 1080 × 1920.
      const data = isKey ? new Uint8Array([0x10, 0, 0, 0x9d, 0x01, 0x2a, 0x38, 0x04, 0x80, 0x07]) : new Uint8Array([0x11, 0, 0, i]);
      await source.add(new EncodedPacket(data, isKey ? "key" : "delta", i / 60, 1 / 60), { decoderConfig: { codec: "vp8", codedWidth: 1080, codedHeight: 1920 } });
    }
    await output.finalize();
    return new Blob([target.buffer!], { type: "video/webm;codecs=vp8" });
  }
  const read = async (blob: Blob) => {
    const input = new Input({ source: new BlobSource(blob), formats: [WEBM] });
    const track = (await input.getPrimaryVideoTrack())!;
    const { packetCount } = await track.computePacketStats();
    return { header: await input.getDurationFromMetadata(), seconds: await input.computeDuration(), packetCount };
  };

  it("gets the duration a live recording lacks, with every packet kept", async () => {
    const live = await liveRecording(90);
    const before = await read(live);
    expect(before.header).toBeNull();
    const fixed = await withDuration(live);
    const after = await read(fixed);
    expect(after.header).toBeCloseTo(1.5, 1);
    expect(after).toMatchObject({ packetCount: 90 });
    expect(after.seconds).toBeCloseTo(before.seconds, 2);
    expect(fixed.type).toBe(live.type);
  });

  it("refuses what is not a recording, so that the exporter keeps the original", async () => {
    await expect(withDuration(new Blob(["not a video"]))).rejects.toThrow();
  });
});
