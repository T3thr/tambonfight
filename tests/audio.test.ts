import { describe, expect, it } from "vitest";
import { SOUNDS, type SoundName } from "../src/audio/cues";
import { SfxPlayer } from "../src/audio/player";
import { cuesOf, introCues, playCue } from "../src/audio/score";
import { createMix } from "../src/audio/synth";
import { buildMatch, changeSetup, DEFAULT_SETUP, game } from "../src/components/arena/match-setup";
import type { AbilityDef } from "../src/core/schema/gas";
import { createMatch, stepMatch } from "../src/core/sim/match";
import type { SimulationEvent } from "../src/core/sim/types";
import { introTimeline } from "../src/studio/intro";

/* ─── A strict stand-in for BaseAudioContext ───────────────── */

/** Throws where Web Audio throws, so a call that would fail in a browser fails here too. */
class Param {
  value = 0;
  readonly ramps: { value: number; at: number }[] = [];
  private check(value: number, at: number) {
    if (!Number.isFinite(value) || !Number.isFinite(at) || at < 0) throw new RangeError(`bad automation ${value} at ${at}`);
  }
  setValueAtTime(value: number, at: number) {
    this.check(value, at);
    this.ramps.push({ value, at });
    return this;
  }
  exponentialRampToValueAtTime(value: number, at: number) {
    this.check(value, at);
    if (value <= 0) throw new RangeError("an exponential ramp cannot reach 0");
    this.ramps.push({ value, at });
    return this;
  }
  setTargetAtTime(value: number, at: number) {
    this.check(value, at);
    this.value = value;
    return this;
  }
}

class Node {
  readonly outputs: Node[] = [];
  constructor(readonly ctx: StubContext) {}
  connect<T extends Node>(node: T): T {
    if (node.ctx !== this.ctx) throw new Error("nodes of two contexts");
    this.outputs.push(node);
    return node;
  }
  disconnect() {}
}

class Source extends Node {
  started: number | null = null;
  stopped: number | null = null;
  start(at = 0) {
    if (this.started !== null) throw new Error("started twice");
    if (!(at >= 0)) throw new RangeError("start before 0");
    this.started = at;
  }
  stop(at = 0) {
    if (this.started === null) throw new Error("stopped before it started");
    if (!(at >= this.started)) throw new RangeError("stops before it starts");
    this.stopped = at;
  }
}

class StubContext {
  currentTime = 0;
  readonly sampleRate = 48000;
  state: AudioContextState = "running";
  readonly destination = new Node(this);
  readonly gains: Param[] = [];
  readonly sources: Source[] = [];

  createGain() {
    const node = Object.assign(new Node(this), { gain: new Param() });
    node.gain.value = 1;
    this.gains.push(node.gain);
    return node;
  }
  createOscillator() {
    const source = Object.assign(new Source(this), { type: "sine", frequency: new Param() });
    this.sources.push(source);
    return source;
  }
  createBufferSource() {
    const source = Object.assign(new Source(this), { buffer: null, loop: false });
    this.sources.push(source);
    return source;
  }
  createBiquadFilter() {
    return Object.assign(new Node(this), { type: "lowpass", frequency: new Param(), Q: new Param() });
  }
  createDynamicsCompressor() {
    return Object.assign(new Node(this), { threshold: new Param(), knee: new Param(), ratio: new Param(), attack: new Param(), release: new Param() });
  }
  createBuffer(channels: number, length: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { getChannelData: (channel: number) => data[channel]! };
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  close() {
    this.state = "closed";
    return Promise.resolve();
  }
  get as(): AudioContext {
    return this as unknown as AudioContext;
  }

  /** Every voice: from its first to its last automation, at its peak level. */
  voices() {
    return this.gains
      .filter(({ ramps }) => ramps.length > 0)
      .map(({ ramps }) => ({ start: ramps[0]!.at, end: ramps.at(-1)!.at, peak: Math.max(...ramps.map(({ value }) => value)) }));
  }
}

/* ─── Tests ────────────────────────────────────────────────── */

const abilities = game.abilities;
const fighters = (entityId: number) => entityId <= 8;
const at = { x: 0, y: 0 };
const ability = (find: (ability: AbilityDef) => boolean) => abilities.find(find)!;
const cast = (abilityId: string): SimulationEvent => ({ type: "ABILITY_CAST", tick: 1, entityId: 1, abilityId, castId: 1, at, aim: at });
const sounds = (...events: SimulationEvent[]) => cuesOf(events, abilities, fighters).map(({ sound }) => sound);

describe("the score", () => {
  it("has a sound for every key event", () => {
    const table: [SimulationEvent, SoundName][] = [
      [{ type: "WALL_BOUNCE", tick: 1, entityId: 1, at, normal: at, speed: 6 }, "knock"],
      [{ type: "BODY_COLLISION", tick: 1, entityIds: [1, 2], at, normal: at, speed: 6 }, "bonk"],
      [{ type: "WALL_SLAM", tick: 1, entityId: 1, sourceId: 2, at, normal: at, speed: 9, damage: 12 }, "slam"],
      [{ type: "PINBALL_BOUNCE", tick: 1, entityId: 1, carrierId: 2, sourceId: 2, at, chain: 2, damage: 4 }, "pinball"],
      [{ type: "ABILITY_TELEGRAPH", tick: 1, entityId: 1, abilityId: "any", castId: 1, ticks: 60, cinematic: true }, "charge"],
      [{ type: "DODGE", tick: 1, entityId: 1, attackerId: 2 }, "dodge"],
      [{ type: "PURGE", tick: 1, entityId: 1, sourceId: 2, count: 2 }, "purge"],
      [{ type: "BLINK", tick: 1, entityId: 1, from: at, to: at }, "blink"],
      [{ type: "PROP_SHATTER", tick: 1, propId: "crate", at }, "shatter"],
      [{ type: "HAZARD_STAGE", tick: 1, hazardId: "bus", stage: "warning" }, "alarm"],
      [{ type: "KO", tick: 1, entityId: 1, at }, "ko"],
      [{ type: "MATCH_END", tick: 1, winnerTeamId: 0, reason: "knockout" }, "finish"],
    ];
    for (const [event, sound] of table) expect(sounds(event), event.type).toEqual([sound]);
  });

  it("stays quiet where nothing deserves a sound", () => {
    expect(sounds({ type: "ABILITY_TELEGRAPH", tick: 1, entityId: 1, abilityId: "any", castId: 1, ticks: 30, cinematic: false })).toEqual([]);
    expect(sounds({ type: "PINBALL_BOUNCE", tick: 1, entityId: 1, carrierId: 2, sourceId: 2, at, chain: 1, damage: 4 })).toEqual([]);
    expect(sounds({ type: "PURGE", tick: 1, entityId: 1, sourceId: 2, count: 0 })).toEqual([]);
    expect(sounds({ type: "WALL_BOUNCE", tick: 1, entityId: 1, at, normal: at, speed: 0.5 })).toEqual([]);
    expect(sounds({ type: "HAZARD_STAGE", tick: 1, hazardId: "bus", stage: "recovery" })).toEqual([]);
    // A summon falling is not a fighter falling.
    expect(sounds({ type: "KO", tick: 1, entityId: 9, at })).toEqual([]);
  });

  it("chooses a cast's sound by how it is delivered and by its tags", () => {
    const of = (find: (ability: AbilityDef) => boolean) => sounds(cast(ability(find).id));
    const charged = ({ trigger }: AbilityDef) => trigger.kind === "charged";
    expect(of((a) => charged(a) && a.delivery.kind === "projectiles" && a.tags.some((tag) => tag.startsWith("trait.weapon")))).toEqual(["blast"]);
    expect(of((a) => a.trigger.kind === "overflow" && a.delivery.kind === "projectiles")).toEqual(["beam"]);
    expect(of((a) => charged(a) && a.delivery.kind === "dash")).toEqual(["dash"]);
    expect(of((a) => charged(a) && a.delivery.kind === "zone" && a.tags.includes("trait.toxin"))).toEqual(["splash"]);
    expect(of((a) => charged(a) && a.delivery.kind === "zone" && !a.tags.includes("trait.toxin"))).toEqual(["drop"]);
    expect(of((a) => charged(a) && a.delivery.kind === "burst")).toEqual(["swing"]);
    expect(of((a) => charged(a) && a.delivery.kind === "self" && a.effects.some(({ kind }) => kind === "summon"))).toEqual(["call"]);
    expect(of((a) => charged(a) && a.delivery.kind === "self" && !a.effects.some(({ kind }) => kind === "summon"))).toEqual(["boost"]);
    // A trail follows its dash, and a reaction goes off too often to hear every time.
    expect(of((a) => a.delivery.kind === "trail")).toEqual([]);
    expect(of((a) => a.trigger.kind === "event")).toEqual([]);
  });

  it("plays each sound once a tick, as strongly as its strongest event", () => {
    const bump = (speed: number): SimulationEvent => ({ type: "BODY_COLLISION", tick: 1, entityIds: [1, 2], at, normal: at, speed });
    const cues = cuesOf([bump(3), bump(9), bump(5), bump(7)], abilities, fighters);
    expect(cues).toHaveLength(1);
    expect(cues[0]!.amount).toBe(cuesOf([bump(9)], abilities, fighters)[0]!.amount);
    expect(cuesOf([bump(3)], abilities, fighters)[0]!.amount).toBeLessThan(cues[0]!.amount);
  });

  it("climbs a step with every link of a pinball chain", () => {
    const chain = (links: number): SimulationEvent => ({ type: "PINBALL_BOUNCE", tick: 1, entityId: 1, carrierId: 2, sourceId: 2, at, chain: links, damage: 4 });
    const pitch = (links: number) => {
      const ctx = new StubContext();
      playCue(ctx.as, 0, ctx.destination as unknown as AudioNode, cuesOf([chain(links)], abilities, fighters)[0]!);
      return (ctx.sources[0] as unknown as { frequency: Param }).frequency.ramps[0]!.value;
    };
    expect(pitch(3)).toBeGreaterThan(pitch(2));
    expect(pitch(5)).toBeGreaterThan(pitch(4));
  });
});

describe("the sounds", () => {
  it("schedule valid nodes at the time they are given, for any amount", () => {
    for (const [name, sound] of Object.entries(SOUNDS)) {
      for (const amount of [0, 0.5, 1, 2, 5]) {
        const ctx = new StubContext();
        sound(ctx.as, 3, ctx.destination as unknown as AudioNode, amount);
        expect(ctx.sources.length, name).toBeGreaterThan(0);
        for (const source of ctx.sources) {
          expect(source.started, name).toBeGreaterThanOrEqual(3);
          expect(source.stopped, name).toBeGreaterThan(source.started!);
        }
        expect(Math.max(...ctx.voices().map(({ peak }) => peak)), name).toBeLessThanOrEqual(1);
      }
    }
  });

  it("render the same twice, noise included, so a clip's soundtrack does not depend on the run", () => {
    const render = () => {
      const ctx = new StubContext();
      const mix = createMix(ctx.as);
      for (const sound of Object.keys(SOUNDS) as SoundName[]) playCue(ctx.as, 1, mix.input, { sound, amount: 0.7 });
      return ctx.voices();
    };
    expect(render()).toEqual(render());
  });

  it("keep an eight-fighter brawl within what the limiter handles", () => {
    let loudest = 0;
    for (const seed of ["brawl-1", "brawl-2", "brawl-3"]) {
      const match = buildMatch(changeSetup(DEFAULT_SETUP, { mode: "royale", seed }));
      const state = createMatch(match.config, match.content);
      const ctx = new StubContext();
      const { input } = createMix(ctx.as);
      const isFighter = (entityId: number) => match.lineup.some((entry) => entry.entityId === entityId);
      while (!state.result) {
        stepMatch(state);
        for (const cue of cuesOf(state.events, state.registry.abilities, isFighter)) playCue(ctx.as, state.tick / 60, input, cue);
      }
      const voices = ctx.voices();
      for (let t = 0; t < state.tick / 60; t += 1 / 120) {
        loudest = Math.max(loudest, voices.reduce((sum, { end, peak, start }) => (start <= t && t < end ? sum + peak : sum), 0));
      }
    }
    // Every voice at its peak at once, which never quite happens. At about 3.5 here, Chromium's OfflineAudioContext
    // renders these brawls through the mix with a highest sample of 0.77 and nothing clipped.
    expect(loudest).toBeLessThan(4);
  });
});

describe("the intro's sounds", () => {
  it("land on the frames of the light, on an offline context from any start", () => {
    const match = buildMatch(DEFAULT_SETUP);
    const timeline = introTimeline({ seed: match.config.seed, lineup: match.lineup, roster: game.roster, registry: game }, false);
    const ctx = new StubContext();
    const { input } = createMix(ctx.as);
    const start = 2;
    for (const cue of introCues(timeline)) playCue(ctx.as, start + cue.at, input, cue);
    const starts = new Set(ctx.sources.map(({ started }) => started));
    for (const { at } of timeline.hops) expect(starts.has(start + at)).toBe(true);
    expect(starts.has(start + 1.2)).toBe(true);
  });
});

describe("the live player", () => {
  it("does nothing and never throws without Web Audio, as on a server", () => {
    const player = new SfxPlayer();
    expect(() => {
      player.unlock();
      player.setMuted(true);
      player.setVolume(0.5);
      player.play([{ sound: "ko", amount: 1 }]);
      player.hush();
      player.close();
    }).not.toThrow();
  });

  it("does nothing and never throws when the browser refuses to open audio", () => {
    const player = new SfxPlayer(() => {
      throw new DOMException("not allowed", "NotAllowedError");
    });
    expect(() => {
      player.unlock();
      player.play([{ sound: "ko", amount: 1 }]);
    }).not.toThrow();
  });

  it("waits for a gesture, plays when it is running, and mutes and closes cleanly", () => {
    const contexts: StubContext[] = [];
    const player = new SfxPlayer(() => {
      const ctx = new StubContext();
      ctx.state = "suspended";
      contexts.push(ctx);
      return ctx.as;
    });
    player.play([{ sound: "ko", amount: 1 }]);
    expect(contexts).toEqual([]);

    player.unlock();
    expect(contexts).toHaveLength(1);
    const [ctx] = contexts as [StubContext];
    expect(ctx.state).toBe("running");
    player.play([{ sound: "ko", amount: 1 }]);
    expect(ctx.sources.length).toBeGreaterThan(0);

    player.setMuted(true);
    expect(ctx.gains.some(({ value }) => value === 0)).toBe(true);
    player.close();
    expect(ctx.state).toBe("closed");
    // StrictMode mounts twice: the next gesture opens a fresh context.
    player.unlock();
    expect(contexts).toHaveLength(2);
  });
});
