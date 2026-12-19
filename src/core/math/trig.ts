/**
 * Sine table over integer steps of a turn.
 *
 * The table is summed from the Taylor series with + - * / only, which every engine rounds identically;
 * filling it from the native functions would bring their last-bit differences straight back in.
 * One quarter is stored and the rest is reflected, so sin(-a) = -sin(a) and cos(half turn - a) = -cos(a)
 * hold bit for bit. Mirrored matches depend on that.
 */
export const TURN_STEPS = 1024;

const QUARTER = TURN_STEPS / 4;
const QUARTER_SINE = new Float64Array(QUARTER + 1);

for (let i = 0; i <= QUARTER / 2; i++) {
  const angle = (i / QUARTER) * (Math.PI / 2);
  let sin = 0;
  let cos = 0;
  for (let n = 0, term = 1; n < 24; n++, term *= angle / n) {
    const signed = n & 2 ? -term : term;
    if (n & 1) sin += signed;
    else cos += signed;
  }
  QUARTER_SINE[i] = sin;
  QUARTER_SINE[QUARTER - i] = cos;
}

/** Sine of `step` / TURN_STEPS of a turn. `step` is any integer, negative included. */
export function sinStep(step: number): number {
  const i = step & (QUARTER - 1);
  const quadrant = (step >> 8) & 3;
  const value = QUARTER_SINE[quadrant & 1 ? QUARTER - i : i]!;
  return quadrant & 2 ? 0 - value : value;
}

export function cosStep(step: number): number {
  return sinStep(step + QUARTER);
}
