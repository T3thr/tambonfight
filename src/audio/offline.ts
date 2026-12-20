import type { ArenaMatch } from "../components/arena/match-setup";
import { TICKS_PER_SECOND } from "../core/sim/constants";
import { createMatch, stepMatch } from "../core/sim/match";
import { hitstop } from "../render/playback";
import { INTRO, type IntroTimeline } from "../studio/intro";
import { cuesOf, introCues, playCue, type Cue } from "./score";
import { createMix } from "./synth";

/**
 * A clip runs at the simulation's own rate, so frame `i` is at exactly `i / 60` seconds and a tick takes one frame,
 * or a few more where a hitstop holds it. Picture and sound are both made from the timeline below, before either
 * is rendered, so they cannot drift apart.
 */
export const FPS = TICKS_PER_SECOND;

/** Enough for the banner to come in and be read, and for the last gong to ring out. */
const SETTLE_FRAMES = 2.5 * FPS;

export interface ClipTimeline {
  /** How many frames the clip has. Frame `i` is shown at `i / FPS` seconds. */
  frames: number;
  /** The first frame of the arena, which shows tick 0. 0 without an intro. */
  matchFrame: number;
  /** The frame that first shows each tick: tick `t` at index `t - 1`. The gaps are the hitstops. */
  tickFrames: number[];
  /** Every sound, at its moment in the clip. */
  cues: (Cue & { at: number })[];
}

/** Play the match once, without a picture, to find out when everything in the clip happens. */
export function clipTimeline({ config, content, lineup }: ArenaMatch, intro: IntroTimeline | null): ClipTimeline {
  const state = createMatch(config, content);
  const isFighter = (entityId: number) => lineup.some((entry) => entry.entityId === entityId);
  const matchFrame = intro ? Math.round(INTRO.end * FPS) : 0;
  const tickFrames: number[] = [];
  const cues: ClipTimeline["cues"] = intro ? introCues(intro) : [];

  let frame = matchFrame;
  while (!state.result) {
    frame += 1;
    stepMatch(state);
    tickFrames.push(frame);
    for (const cue of cuesOf(state.events, state.registry.abilities, isFighter)) cues.push({ ...cue, at: frame / FPS });
    // Whole frames only, so that every tick is shown exactly where it belongs: 40 to 70 ms come to 2 to 4 frames.
    frame += Math.round(hitstop(state.events) * FPS);
  }
  return { frames: tickFrames.at(-1)! + 1 + SETTLE_FRAMES, matchFrame, tickFrames, cues };
}

/* ─── Sound ────────────────────────────────────────────────── */

export const SAMPLE_RATE = 48_000;

type OpenContext = (channels: number, length: number, sampleRate: number) => OfflineAudioContext;
const openOffline: OpenContext = (channels, length, sampleRate) => new OfflineAudioContext(channels, length, sampleRate);

/**
 * How many samples late the mix comes out. The limiter looks ahead by delaying what it hears, and how far is up to
 * the browser, so this sends one quiet click through the real mix and looks where it lands.
 */
async function mixDelay(open: OpenContext): Promise<number> {
  const ctx = open(1, SAMPLE_RATE / 10, SAMPLE_RATE);
  const click = ctx.createBufferSource();
  click.buffer = ctx.createBuffer(1, 1, SAMPLE_RATE);
  click.buffer.getChannelData(0)[0] = 0.1;
  click.connect(createMix(ctx).input);
  click.start(0);
  const heard = (await ctx.startRendering()).getChannelData(0);
  return Math.max(0, heard.findIndex((sample) => Math.abs(sample) > 0.001));
}

/** The whole soundtrack in stereo, exactly as long as the clip, with every sound on its frame. */
export async function renderSoundtrack({ cues, frames }: Pick<ClipTimeline, "cues" | "frames">, open: OpenContext = openOffline): Promise<AudioBuffer> {
  const delay = await mixDelay(open);
  const length = Math.round((frames / FPS) * SAMPLE_RATE);
  const ctx = open(2, length + delay, SAMPLE_RATE);
  const { input } = createMix(ctx);
  for (const cue of cues) playCue(ctx, cue.at, input, cue);
  const late = await ctx.startRendering();

  const track = ctx.createBuffer(2, length, SAMPLE_RATE);
  for (const channel of [0, 1]) track.getChannelData(channel).set(late.getChannelData(channel).subarray(delay, delay + length));
  return track;
}
