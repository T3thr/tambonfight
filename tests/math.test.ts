import { describe, expect, it } from "vitest";
import { checksum, FNV_OFFSET, hashByte } from "../src/core/math/checksum";
import { createRng, nextFloat, nextInt } from "../src/core/math/random";
import { cosStep, sinStep, TURN_STEPS } from "../src/core/math/trig";
import { length, rotateByTan } from "../src/core/math/vec2";

describe("seeded random", () => {
  // Computed with the published xmur3 + mulberry32 reference code.
  it.each([
    ["", 167010153, [4190637403, 2672292534, 2825484934]],
    ["tambon", 2053091250, [1771970581, 2124836010, 3349689917]],
    ["ตำบลไฟต์", 4132568211, [2823811621, 1914379075, 852284593]],
  ])("matches the reference stream for %j", (seed, state, draws) => {
    const rng = createRng(seed);
    expect(rng.state).toBe(state);
    expect(draws.map(() => nextFloat(rng) * 2 ** 32)).toEqual(draws);
  });

  it("reaches both ends of an integer range and nothing outside it", () => {
    const rng = createRng("range");
    const seen = new Set(Array.from({ length: 500 }, () => nextInt(rng, -2, 2)));
    expect([...seen].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
  });
});

describe("sine table", () => {
  const steps = Array.from({ length: TURN_STEPS * 3 }, (_, i) => i - TURN_STEPS);

  it("is accurate to the last couple of bits", () => {
    for (const k of steps) {
      const angle = (k / TURN_STEPS) * 2 * Math.PI;
      expect(Math.abs(sinStep(k) - Math.sin(angle))).toBeLessThan(2e-15);
      expect(Math.abs(cosStep(k) - Math.cos(angle))).toBeLessThan(2e-15);
    }
  });

  it("reflects exactly, so mirrored headings stay mirrored bit for bit", () => {
    for (const k of steps) {
      expect(sinStep(-k) + sinStep(k)).toBe(0);
      expect(cosStep(-k)).toBe(cosStep(k));
      expect(cosStep(TURN_STEPS / 2 - k) + cosStep(k)).toBe(0);
    }
    expect([sinStep(0), sinStep(256), sinStep(512), cosStep(256)]).toEqual([0, 1, 0, 0]);
  });
});

describe("rotateByTan", () => {
  it("preserves length and mirrors when the angle is negated", () => {
    const v = { x: 3.1, y: -1.7 };
    const turned = rotateByTan(v, 0.0875);
    const mirrored = rotateByTan({ x: -v.x, y: v.y }, -0.0875);
    expect(length(turned.x, turned.y)).toBeCloseTo(length(v.x, v.y), 14);
    expect(mirrored).toEqual({ x: -turned.x, y: turned.y });
  });
});

describe("text outside the 16-bit range", () => {
  it("counts as its two UTF-16 units, in a seed and in a checksum", () => {
    // Recorded with charCodeAt. codePointAt would replay old emoji seeds differently.
    expect(createRng("🐕🔥").state).toBe(356308500);
    expect(checksum("🐕🔥")).toBe(0x04d234a2);
  });
});

describe("checksum", () => {
  // Published FNV-1a 32-bit test vectors.
  it.each([
    ["", 0x811c9dc5],
    ["a", 0xe40c292c],
    ["foobar", 0xbf9cf968],
  ])("folds bytes like the reference for %j", (text, expected) => {
    expect([...text].reduce((hash, char) => hashByte(hash, char.charCodeAt(0)), FNV_OFFSET)).toBe(expected);
  });

  it("sees a one-bit change anywhere in the tree but not the sign of zero", () => {
    const state = { bodies: [{ x: 1.5, rng: { state: 7 }, zones: ["alley"] }], ring: null };
    const changed = structuredClone(state);
    changed.bodies[0]!.x += Number.EPSILON;
    expect(checksum(structuredClone(state))).toBe(checksum(state));
    expect(checksum(changed)).not.toBe(checksum(state));
    expect(checksum([-0])).toBe(checksum([0]));
  });

  it("refuses corrupt or uncloneable state instead of hashing it", () => {
    expect(() => checksum({ x: NaN })).toThrow(/corrupt/);
    expect(() => checksum({ x: Infinity })).toThrow(/corrupt/);
    expect(() => checksum({ next: () => 0 })).toThrow(/function/);
  });

  it("refuses objects whose contents it cannot see, at any depth", () => {
    class Fighter {
      hp = 100;
    }
    for (const opaque of [new Map(), new Set(), new Date(0), new Fighter()]) {
      expect(() => checksum(opaque)).toThrow(TypeError);
      expect(() => checksum({ bodies: [opaque] })).toThrow(TypeError);
    }
  });

  it("accepts plain objects with or without a prototype", () => {
    const bare = Object.assign(Object.create(null), { x: 1 });
    expect(checksum(bare)).toBe(checksum({ x: 1 }));
  });
});
