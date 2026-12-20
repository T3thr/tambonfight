/**
 * Bump this when a change to the kernel makes an old seed play out differently; the golden test in
 * tests/determinism.test.ts fails until you do. It is part of the tick 0 checksum, so two builds that
 * disagree find out before the match starts.
 */
export const ENGINE_VERSION = "1.2.0";

export const TICKS_PER_SECOND = 60;
export const TICK_SECONDS = 1 / TICKS_PER_SECOND;
export const CHECKSUM_INTERVAL_TICKS = 60;

/* ─── Speed ────────────────────────────────────────────────── */

/** Share of the gap to the target speed closed every tick. */
export const SPEED_RELAX = 0.085;
export const DASH_SPEED_RELAX = 0.4;
/** Slower than ordinary recovery: at 0.085 a shove fades in 0.4 s and the 1.2 s pinball window never matters. */
export const KNOCKBACK_SPEED_RELAX = 0.03;
export const MAX_SPEED_ABSOLUTE = 10.5;
export const MAX_SPEED_FACTOR = 2.8;

/* ─── Integration ──────────────────────────────────────────── */

/** A tick is split once any body would travel further than this share of its own radius. */
export const SUBSTEP_RADIUS_SHARE = 0.5;
export const MAX_SUBSTEPS = 4;
/** Solid contacts resolved per body and sub-step. Past this it is rattling in a wedge and waits for the next one. */
export const MAX_BOUNCES = 4;

/* ─── Body collisions ──────────────────────────────────────── */

export const BODY_RESTITUTION_BASE = 0.6;
export const BODY_RESTITUTION_GAIN = 0.4;
/** Share of its cruise speed each body leaves a contact with, at least, along the separating normal. */
export const MIN_SEPARATION_SPEED_SHARE = 0.55;
/** tan 5°. */
export const EXIT_DEFLECTION_TAN = 0.0875;
/** Contacts between the same two bodies closer together than this are one touch. */
export const CONTACT_REARM_TICKS = 6;

/* ─── Steering, applied only when leaving a solid ──────────── */

/** Bounces in a row between parallel surfaces before the exit is forced sideways. */
export const LANE_TRIGGER = 2;
/** Normals closer than about 11° to parallel belong to the same lane. */
export const LANE_PARALLEL_DOT = 0.98;
/** Sideways share of the exit: sin 12° at first, then sin 16° and sin 20°. */
export const LANE_EXIT_MIN = 0.2079;
export const LANE_EXIT_STEP = 0.0672;
export const LANE_EXIT_MAX = 0.342;

export const HUNT_DELAY_TICKS = 20;
export const HUNT_RAMP_TICKS = 40;
export const HUNT_MAX_BLEND = 0.6;
/** Share of the steered exit that still points away from the surface, at least. */
export const HUNT_MIN_OUTWARD = 0.12;

/** Pull toward the arena centre when a body outside the ring bounces. */
export const RING_INWARD_BLEND = 0.45;

/** A body that stays within this share of its diameter for STUCK_TICKS is stuck. */
export const STUCK_DIAMETER_SHARE = 0.25;
export const STUCK_TICKS = 45;
/** Directions with this many diameters of free travel are equally open. */
export const STUCK_LOOKAHEAD_DIAMETERS = 4;

/** Half-width of the seeded opening aim, in sine-table steps: about 60° either side of the arena centre. */
export const LAUNCH_CONE_STEPS = 170;

/* ─── Abilities ────────────────────────────────────────────── */

/** How far away a teammate still counts as nearby. */
export const ALLY_RANGE = 5;
/** Directions tried around a caster when it needs a free spot. */
export const SPOT_DIRECTIONS = 16;
/** Shares of the full blink distance tried in turn until a spot is clear. */
export const BLINK_REACHES = [1, 0.75, 0.5, 0.25];

/* ─── Wall-slam and pinball ────────────────────────────────── */

/** A shove lasts this long at most, however many bodies it passes through. */
export const KNOCKBACK_TICKS = 72;
/** It ends early once the body has slowed to this multiple of its cruise speed. */
export const KNOCKBACK_END_SPEED_FACTOR = 1.25;
/** An enemy hit that throws a body faster than this multiple of its cruise speed is a shove by itself. */
export const SHOVE_SPEED_FACTOR = 1.5;

export const WALL_SLAM_BASE_DAMAGE = 10;
export const WALL_SLAM_MIN_SPEED = 5;
export const WALL_SLAM_REF_SPEED = 3;
export const WALL_SLAM_FORCE_MIN = 0.2;
export const WALL_SLAM_FORCE_MAX = 2;

export const PINBALL_BASE_DAMAGE = 4;
/** The chain ends here, which bounds what one shove can cost a team. */
export const PINBALL_MAX_CHAIN = 5;

/** Prop damage per unit of momentum driven into it. */
export const PROP_DAMAGE_PER_MOMENTUM = 2;
