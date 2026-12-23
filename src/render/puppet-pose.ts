import type { PuppetRig, RigBehavior, Wave } from "../data/puppets/index";

/** How much of a movement is left for a viewer who asked for less. */
export const CALM = 0.35;

/** Where a joint is, away from its resting place: degrees and canvas pixels. */
export interface JointPose {
  turn: number;
  x: number;
  y: number;
}

export interface Clocks {
  /** Hops so far. */
  stride: number;
  time: number;
}

function read(wave: Wave | undefined, clocks: Clocks, swing: number): number {
  if (!wave) return 0;
  return wave.base + swing * wave.swing * Math.sin(2 * Math.PI * (wave.rate * clocks[wave.clock] + wave.phase));
}

/** Every joint of the rig, in the order of the rig. The same arguments always give the same pose. */
export function puppetPose(rig: PuppetRig, behavior: RigBehavior, clocks: Clocks, calm: boolean): JointPose[] {
  const { joints } = rig.behaviors[behavior];
  const swing = calm ? CALM : 1;
  return rig.joints.map(({ id }) => {
    const motion = joints[id];
    return { turn: read(motion?.turn, clocks, swing), x: read(motion?.x, clocks, swing), y: read(motion?.y, clocks, swing) };
  });
}

/** A joint on the canvas, with every turn of its parents applied. `rotation` is in radians. */
export interface PlacedJoint {
  x: number;
  y: number;
  rotation: number;
}

export function placeJoints(rig: PuppetRig, pose: readonly JointPose[]): Map<string, PlacedJoint> {
  const placed = new Map<string, PlacedJoint>();
  const rest = new Map(rig.joints.map(({ at, id }) => [id, at]));
  for (const [i, { at, id, parent }] of rig.joints.entries()) {
    const { turn, x, y } = pose[i]!;
    const base = parent === undefined ? { x: 0, y: 0, rotation: 0 } : placed.get(parent)!;
    const [fromX, fromY] = parent === undefined ? [0, 0] : rest.get(parent)!;
    const [dx, dy] = [at[0] - fromX + x, at[1] - fromY + y];
    const [sin, cos] = [Math.sin(base.rotation), Math.cos(base.rotation)];
    placed.set(id, { x: base.x + dx * cos - dy * sin, y: base.y + dx * sin + dy * cos, rotation: base.rotation + (turn * Math.PI) / 180 });
  }
  return placed;
}
