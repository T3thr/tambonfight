import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output } from "mediabunny";
import { clipTimeline, FPS, renderSoundtrack, SAMPLE_RATE, type ClipTimeline } from "../audio/offline";
import type { ArenaMatch } from "../components/arena/match-setup";
import { STAGE } from "../render/layout";
import { breathe, SLICE_MS } from "./breathe";
import { ClipRenderer } from "./clip-renderer";
import type { DirectorOptions } from "./director";
import { introTimeline } from "./intro";
import { withDuration } from "./webm";

const VIDEO_BITRATE = 12_000_000;
const AUDIO_BITRATE = 192_000;

/* ─── What this browser can do ─────────────────────────────── */

export type ExportSupport =
  /** Frame by frame, as fast as the machine allows. `audioCodec` is null for a clip without sound. */
  | { mode: "webcodecs"; mimeType: "video/mp4"; videoCodec: string; audioCodec: "aac" | "opus" | null }
  /** Recorded live, so it takes as long as the clip, with the tab in front. */
  | { mode: "mediarecorder"; mimeType: string }
  | { mode: "unsupported"; mimeType?: undefined };

/** High, Main and Baseline profile at level 4.2, the lowest that covers 1080 × 1920 at 60 frames a second. */
const AVC_CODECS = ["avc1.64002a", "avc1.4d002a", "avc1.42002a"];
/** Safari says yes to the others and then stalls, so Mediabunny gives it Constrained Baseline as well. */
const AVC_CODECS_WEBKIT = ["avc1.42402a"];
const isWebKit = () => typeof navigator !== "undefined" && /apple/i.test(navigator.vendor ?? "");

/** MP4 first: every app takes it. */
const RECORDINGS = [
  { container: "video/mp4", video: "avc1.64002a", audio: "mp4a.40.2" },
  { container: "video/webm", video: "vp9", audio: "opus" },
  { container: "video/webm", video: "vp8", audio: "opus" },
];

/** An encoder that cannot even answer is as good as none. */
async function firstSupported<T>(candidates: readonly T[], ask: (candidate: T) => Promise<{ supported?: boolean }>): Promise<T | null> {
  for (const candidate of candidates) {
    const answer = await ask(candidate).catch(() => null);
    if (answer?.supported) return candidate;
  }
  return null;
}

/** Choose how to export. A clip with sound needs an audio encoder as well, which some browsers with WebCodecs lack. */
export async function probeExportSupport(sound = true): Promise<ExportSupport> {
  if (typeof VideoEncoder !== "undefined") {
    const videoCodec = await firstSupported(isWebKit() ? AVC_CODECS_WEBKIT : AVC_CODECS, async (codec) =>
      VideoEncoder.isConfigSupported({ codec, width: STAGE.width, height: STAGE.height, bitrate: VIDEO_BITRATE, framerate: FPS }),
    );
    const audio =
      sound && typeof AudioEncoder !== "undefined"
        ? await firstSupported([{ name: "aac", codec: "mp4a.40.2" }, { name: "opus", codec: "opus" }] as const, async ({ codec }) =>
            AudioEncoder.isConfigSupported({ codec, numberOfChannels: 2, sampleRate: SAMPLE_RATE, bitrate: AUDIO_BITRATE }),
          )
        : null;
    if (videoCodec && (audio || !sound)) return { mode: "webcodecs", mimeType: "video/mp4", videoCodec, audioCodec: audio?.name ?? null };
  }
  if (typeof MediaRecorder !== "undefined") {
    const types = RECORDINGS.map(({ audio, container, video }) => {
      const codecs = sound ? `${video},${audio}` : video;
      return `${container};codecs=${codecs}`;
    });
    const mimeType = types.find((type) => MediaRecorder.isTypeSupported(type));
    if (mimeType) return { mode: "mediarecorder", mimeType };
  }
  return { mode: "unsupported" };
}

/* ─── Export ───────────────────────────────────────────────── */

export interface ExportProgress {
  phase: "audio" | "video" | "finalize";
  /** From 0 to 1 within the phase. */
  progress: number;
}

export interface ExportRequest {
  match: ArenaMatch;
  director: DirectorOptions;
  signal?: AbortSignal;
  onProgress?: (progress: ExportProgress) => void;
  /** From probeExportSupport, if it has been asked already. */
  support?: ExportSupport;
}

export interface ExportResult {
  blob: Blob;
  mimeType: string;
  ext: "mp4" | "webm";
  mode: "webcodecs" | "mediarecorder";
  frames: number;
  durationSeconds: number;
  bytes: number;
}

/** Why an export cannot go on, for the UI to put into words. */
export class ExportError extends Error {
  constructor(readonly reason: "unsupported" | "hidden" | "audio_blocked") {
    super(`Export failed: ${reason}`);
    this.name = "ExportError";
  }
}

interface Job {
  renderer: ClipRenderer;
  timeline: ClipTimeline;
  sound: AudioBuffer | null;
  signal: AbortSignal | undefined;
  report: (phase: ExportProgress["phase"], progress: number) => void;
}

/** Turn a match into a clip. Rejects with the signal's reason when aborted, and lets go of everything either way. */
export async function exportClip({ director, match, onProgress, signal, support }: ExportRequest): Promise<ExportResult> {
  signal?.throwIfAborted();
  const how = support ?? (await probeExportSupport(director.sound));
  if (how.mode === "unsupported") throw new ExportError("unsupported");
  const { config, content, lineup } = match;
  const report: Job["report"] = (phase, progress) => onProgress?.({ phase, progress });

  report("audio", 0);
  // A clip is made for others to watch, so the maker's own reduced-motion setting does not apply to it.
  const intro = director.intro ? introTimeline({ seed: config.seed, lineup, roster: content.roster, registry: registryOf(match) }, false) : null;
  const timeline = clipTimeline(match, intro);
  const sound = director.sound ? await renderSoundtrack(timeline) : null;
  signal?.throwIfAborted();
  report("audio", 1);

  const renderer = await ClipRenderer.open(match, timeline, intro, director);
  try {
    signal?.throwIfAborted();
    const job: Job = { renderer, timeline, sound, signal, report };
    const { blob, mimeType } = how.mode === "webcodecs" ? await encode(job, how) : await record(job, how.mimeType);
    report("finalize", 1);
    return {
      blob,
      mimeType,
      ext: mimeType.startsWith("video/mp4") ? "mp4" : "webm",
      mode: how.mode,
      frames: timeline.frames,
      durationSeconds: timeline.frames / FPS,
      bytes: blob.size,
    };
  } finally {
    renderer.destroy();
  }
}

const registryOf = ({ content: { abilities = [], statuses = [], synergies = [], zoneEffects = [] } }: ArenaMatch) => ({ abilities, statuses, synergies, zoneEffects });

/** WebCodecs: every frame is drawn, stamped with its own time and encoded. None can be dropped. */
async function encode({ renderer, report, signal, sound, timeline }: Job, { audioCodec, mimeType, videoCodec }: Extract<ExportSupport, { mode: "webcodecs" }>) {
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const video = new CanvasSource(renderer.canvas, { codec: "avc", fullCodecString: videoCodec, bitrate: VIDEO_BITRATE, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: FPS });
  const audio = sound && audioCodec ? new AudioBufferSource({ codec: audioCodec, bitrate: AUDIO_BITRATE }) : null;
  if (audio) output.addAudioTrack(audio);

  try {
    await output.start();
    if (audio) {
      await audio.add(sound!);
      audio.close();
    }
    let rested = performance.now();
    for (let frame = 0; frame < timeline.frames; frame++) {
      signal?.throwIfAborted();
      renderer.show(frame);
      // Resolves once the encoder has room for the next one.
      await video.add(frame / FPS, 1 / FPS);
      if (performance.now() - rested < SLICE_MS) continue;
      report("video", (frame + 1) / timeline.frames);
      await breathe();
      rested = performance.now();
    }
    report("video", 1);
    signal?.throwIfAborted();
    report("finalize", 0);
    await output.finalize();
    signal?.throwIfAborted();
    return { blob: new Blob([target.buffer!], { type: mimeType }), mimeType };
  } catch (error) {
    // Closes the encoders. What went wrong first is what gets reported.
    if (output.state !== "finalized") await output.cancel().catch(() => {});
    throw error;
  }
}

/** MediaRecorder: the clip plays once in real time, against the clock, and is recorded as it plays. */
async function record({ renderer, report, signal, sound, timeline }: Job, mimeType: string) {
  // Drawn ahead, so that the recording does not open with the wait for the GPU to take in the art.
  renderer.show(0);
  const stream = renderer.canvas.captureStream(FPS);
  const speaker = sound ? new AudioContext({ sampleRate: SAMPLE_RATE }) : null;
  try {
    let playSound = () => {};
    if (speaker) {
      // Without a click to thank for it, resume() may never settle.
      await Promise.race([speaker.resume(), new Promise((resolve) => setTimeout(resolve, 1000))]);
      if (speaker.state !== "running") throw new ExportError("audio_blocked");
      const source = speaker.createBufferSource();
      source.buffer = sound;
      const tape = speaker.createMediaStreamDestination();
      source.connect(tape);
      stream.addTrack(tape.stream.getAudioTracks()[0]!);
      playSound = () => source.start();
    }

    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: VIDEO_BITRATE, audioBitsPerSecond: AUDIO_BITRATE });
    const chunks: Blob[] = [];
    recorder.ondataavailable = ({ data }) => chunks.push(data);
    const finished = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = (event) => {
        const { error } = event as Event & { error?: unknown };
        reject(error instanceof Error ? error : new Error("The recording failed"));
      };
    });
    // It may fail while the loop below is still drawing. The await after the loop is what reports it.
    finished.catch(() => {});
    try {
      // No waiting for its start event: that only comes with the first frame, which is not drawn before this.
      recorder.start(1000);
      playSound();
      await playLive(renderer, timeline, recorder, signal, (progress) => report("video", progress));
    } finally {
      if (recorder.state !== "inactive") recorder.stop();
    }
    await finished;
    signal?.throwIfAborted();

    report("finalize", 0);
    const recording = new Blob(chunks, { type: mimeType });
    // A clip without a length in its header still plays, so it is better than none.
    return { blob: mimeType.startsWith("video/webm") ? await withDuration(recording).catch(() => recording) : recording, mimeType };
  } finally {
    for (const track of stream.getTracks()) track.stop();
    await speaker?.close().catch(() => {});
  }
}

/** Show each frame at its time on the monotonic clock. A slow machine skips pictures and never falls behind the sound. */
async function playLive(renderer: ClipRenderer, { frames }: ClipTimeline, recorder: MediaRecorder, signal: AbortSignal | undefined, report: (progress: number) => void): Promise<void> {
  const stop = new AbortController();
  // Browsers stop drawing a tab in the background, and the sound would go on over a still picture.
  const onHidden = () => document.hidden && stop.abort(new ExportError("hidden"));
  const onAbort = () => stop.abort(signal!.reason);
  document.addEventListener("visibilitychange", onHidden);
  signal?.addEventListener("abort", onAbort);
  onHidden();
  if (signal?.aborted) onAbort();
  try {
    const start = performance.now();
    let shown = -1;
    for (;;) {
      stop.signal.throwIfAborted();
      if (recorder.state === "inactive") throw new Error("The recording stopped early");
      const frame = Math.floor(((performance.now() - start) / 1000) * FPS);
      if (frame >= frames) return;
      // A 120 Hz screen asks twice for each.
      if (frame > shown) {
        renderer.show(frame);
        report((frame + 1) / frames);
        shown = frame;
      }
      await new Promise<void>((resolve) => {
        const next = requestAnimationFrame(() => resolve());
        // No more frames come once the tab is hidden, so an abort has to end the wait itself.
        stop.signal.addEventListener(
          "abort",
          () => {
            cancelAnimationFrame(next);
            resolve();
          },
          { once: true },
        );
      });
    }
  } finally {
    document.removeEventListener("visibilitychange", onHidden);
    signal?.removeEventListener("abort", onAbort);
  }
}
