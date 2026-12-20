/** A strict stand-in for BaseAudioContext. It throws where Web Audio throws, so a call that would fail in a browser fails here too. */
export class Param {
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
  disconnect() {
    this.outputs.length = 0;
  }
}

class Source extends Node {
  started: number | null = null;
  stopped: number | null = null;
  start(at = 0) {
    if (this.started !== null) throw new Error("started twice");
    if (!Number.isFinite(at) || at < 0) throw new RangeError("start before 0");
    this.started = at;
  }
  stop(at = 0) {
    if (this.started === null) throw new Error("stopped before it started");
    if (!Number.isFinite(at) || at < this.started) throw new RangeError("stops before it starts");
    this.stopped = at;
  }
}

export class StubContext {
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

  /** Renders silence with one click in it, as late as a limiter would make it. For OfflineAudioContext. */
  latency = 0;
  length = 0;
  startRendering() {
    const buffer = this.createBuffer(2, this.length);
    for (const channel of [0, 1]) buffer.getChannelData(channel)[this.latency] = 0.07;
    return Promise.resolve(buffer);
  }

  /** Every voice: from its first to its last automation, at its peak level. */
  voices() {
    return this.gains
      .filter(({ ramps }) => ramps.length > 0)
      .map(({ ramps }) => ({ start: ramps[0]!.at, end: ramps.at(-1)!.at, peak: Math.max(...ramps.map(({ value }) => value)) }));
  }
}
