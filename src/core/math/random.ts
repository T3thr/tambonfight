/**
 * Seeded streams: xmur3 hashes the seed, mulberry32 generates.
 *
 * A stream is its 32-bit state and not a closure, so it is covered by the desync checksum and survives
 * structuredClone into a Web Worker.
 */
export interface Rng {
  state: number;
}

export function createRng(seed: string): Rng {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); // NOSONAR S7758: xmur3 is defined over UTF-16 units
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return { state: (h ^ (h >>> 16)) >>> 0 };
}

/** Uniform in [0, 1). */
export function nextFloat(rng: Rng): number {
  rng.state = (rng.state + 0x6d2b79f5) >>> 0;
  let t = rng.state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Uniform integer in [min, max], both ends included. */
export function nextInt(rng: Rng, min: number, max: number): number {
  return min + Math.floor(nextFloat(rng) * (max - min + 1));
}

/** Uniform in [-1, 1). */
export function nextSigned(rng: Rng): number {
  return nextFloat(rng) * 2 - 1;
}
