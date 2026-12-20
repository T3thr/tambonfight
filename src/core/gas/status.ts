import type { StatusDef } from "../schema/gas";
import type { RulesetConfig } from "../schema/ruleset";
import { MIN_CC_TICKS, TAUNT_COOLDOWN_TICKS, TAUNT_MAX_TICKS } from "./constants";
import { share } from "./stats";
import { hasAllTags, hasTag, liveTags } from "./tags";
import type { ActiveStatus, ControlLimits, Unit } from "./types";

type StatusRules = Pick<RulesetConfig, "hardCc" | "stackGainMultiplier">;

const isHardCc = (def: StatusDef) => hasTag(def.tags, "status.cc.hard");
const isUnderHardCc = (unit: Unit) => unit.statuses.some((status) => isHardCc(status.def));

export const freshControl = (): ControlLimits => ({ hardCount: 0, hardWindowTicks: 0, immuneTicks: 0, tauntCooldown: 0 });

/* ─── Applying ─────────────────────────────────────────────── */

export interface Application {
  def: StatusDef;
  stacks: number;
  sourceId: number;
}

export interface Outcome {
  /** False when immunity or a cooldown kept it off. */
  applied: boolean;
  /** Set when the stacks filled up and were spent: cast this. */
  overflow: NonNullable<StatusDef["onOverflow"]> | null;
}

/** Put a status on a unit, following its stacking policy and the limits on control. */
export function applyStatus(unit: Unit, { def, stacks, sourceId }: Application, rules: StatusRules): Outcome {
  const ticksLeft = def.durationTicks === null ? null : allowedTicks(unit, def, def.durationTicks, rules);
  if (ticksLeft === 0) return { applied: false, overflow: null };

  const fresh: ActiveStatus = { def, stacks: Math.min(stacks, def.maxStacks), ticksLeft, sourceId };
  const current = unit.statuses.find((status) => status.def.id === def.id);

  switch (def.stackingPolicy) {
    case "IndependentInstances":
      for (let i = 0; i < stacks; i++) addInstance(unit, { ...fresh, stacks: 1 });
      break;
    case "Override":
      unit.statuses = unit.statuses.filter((status) => status !== current);
      unit.statuses.push(fresh);
      break;
    case "RefreshDuration":
      if (!current) unit.statuses.push(fresh);
      else {
        current.stacks = Math.max(current.stacks, fresh.stacks);
        refresh(current, fresh);
      }
      break;
    case "AdditiveIntensity":
      return intensify(unit, fresh, current, stacks, rules);
  }
  return { applied: true, overflow: null };
}

/** AdditiveIntensity: stacks pile up, and filling them spends some and casts the overflow ability. */
function intensify(
  unit: Unit,
  fresh: ActiveStatus,
  current: ActiveStatus | undefined,
  stacks: number,
  rules: StatusRules,
): Outcome {
  const { def } = fresh;
  const gain = def.onOverflow ? stacks * rules.stackGainMultiplier : stacks;
  const target = current ?? { ...fresh, stacks: 0 };
  if (!current) unit.statuses.push(target);
  target.stacks = Math.min(def.maxStacks, target.stacks + gain);
  refresh(target, fresh);
  if (!def.onOverflow || target.stacks < def.maxStacks) return { applied: true, overflow: null };
  target.stacks -= def.onOverflow.consumeStacks;
  if (target.stacks <= 0) unit.statuses = unit.statuses.filter((status) => status !== target);
  return { applied: true, overflow: def.onOverflow };
}

/** A later application never cuts short what is already running. Diminishing returns would otherwise do that. */
function refresh(current: ActiveStatus, fresh: ActiveStatus): void {
  if (current.ticksLeft !== null && fresh.ticksLeft !== null) current.ticksLeft = Math.max(current.ticksLeft, fresh.ticksLeft);
  current.sourceId = fresh.sourceId;
}

/** At the limit the instance closest to its end makes room. */
function addInstance(unit: Unit, fresh: ActiveStatus): void {
  const same = unit.statuses.filter((status) => status.def.id === fresh.def.id);
  if (same.length >= fresh.def.maxStacks) {
    const left = (status: ActiveStatus) => status.ticksLeft ?? Infinity;
    const ending = same.reduce((first, status) => (left(status) < left(first) ? status : first), same[0]!);
    unit.statuses = unit.statuses.filter((status) => status !== ending);
  }
  unit.statuses.push(fresh);
}

/** Duration after every limit on control. 0 means it does not take. Counts a hard CC against its window. */
function allowedTicks(unit: Unit, def: StatusDef, base: number, { hardCc }: StatusRules): number {
  if (!hasTag(def.tags, "status.cc")) return base;
  const { control } = unit;
  let ticks = base;
  if (def.isTaunt) {
    // Set from the start, so that it also covers the taunt itself and one purged on the spot.
    if (control.tauntCooldown > 0) return 0;
    control.tauntCooldown = TAUNT_COOLDOWN_TICKS;
    ticks = Math.min(ticks, TAUNT_MAX_TICKS);
  }
  if (isHardCc(def)) {
    const durationFactor = hardCc.durationFactors[control.hardCount];
    // Past the last tier it waits for the immunity that follows.
    if (control.immuneTicks > 0 || durationFactor === undefined) return 0;
    control.hardCount += 1;
    control.hardWindowTicks = hardCc.windowTicks;
    ticks *= durationFactor;
  }
  return Math.max(Math.min(base, MIN_CC_TICKS), Math.round(ticks * (1 - share(unit, "tenacity"))));
}

/* ─── Time ─────────────────────────────────────────────────── */

/** Advance every timer by a tick and drop what has run out. Returns the status id of each instance dropped. */
export function tickStatuses(unit: Unit, { hardCc }: StatusRules): string[] {
  const { control } = unit;
  const wasHeld = isUnderHardCc(unit);
  // Both limits run from the end of the control, so they stay full for as long as it is on.
  control.tauntCooldown = tauntedBy(unit) === null ? Math.max(0, control.tauntCooldown - 1) : TAUNT_COOLDOWN_TICKS;
  control.immuneTicks = Math.max(0, control.immuneTicks - 1);

  const expired = drop(unit, (status) => status.ticksLeft !== null && --status.ticksLeft <= 0);

  if (wasHeld) control.hardWindowTicks = hardCc.windowTicks;
  if (control.hardCount === 0 || isUnderHardCc(unit)) return expired;
  if (control.hardCount >= hardCc.durationFactors.length) {
    control.immuneTicks = hardCc.immuneTicks;
    control.hardCount = 0;
  } else if (!wasHeld && --control.hardWindowTicks <= 0) {
    control.hardCount = 0;
  }
  return expired;
}

/* ─── Removing ─────────────────────────────────────────────── */

/** Take off every instance `ends` picks. Asks once about each, and returns their status ids. */
function drop(unit: Unit, ends: (status: ActiveStatus) => boolean): string[] {
  const dropped: string[] = [];
  unit.statuses = unit.statuses.filter((status) => {
    if (!ends(status)) return true;
    dropped.push(status.def.id);
    return false;
  });
  return dropped;
}

/** Strip every status matching any of `matchTags`, if the unit carries all of `requireTags`. Returns how many. */
export function purge(unit: Unit, matchTags: readonly string[], requireTags: readonly string[]): number {
  if (!hasAllTags(liveTags(unit), requireTags)) return 0;
  return drop(unit, (status) => matchTags.some((rule) => hasTag(status.def.tags, rule))).length;
}

/** Use up what lasts until the next hit. Returns the status id of each instance spent. */
export function consumeOnHit(unit: Unit): string[] {
  return drop(unit, (status) => status.def.consumeOnHit === true);
}

/* ─── Reading ──────────────────────────────────────────────── */

export function tauntedBy(unit: Unit): number | null {
  return unit.statuses.find((status) => status.def.isTaunt)?.sourceId ?? null;
}

export function canCast(unit: Unit): boolean {
  return !unit.statuses.some((status) => status.def.blocksCasting);
}

/** Ticks until no status stops it from moving. */
export function heldTicks(unit: Unit): number {
  return Math.max(0, ...unit.statuses.map((status) => (status.def.blocksMovement ? (status.ticksLeft ?? 0) : 0)));
}

/** How far aims and bounces can go astray: the worst single status counts, they do not add up. */
export function deflectDegrees(unit: Unit): number {
  return Math.max(0, ...unit.statuses.map((status) => status.def.deflectDegrees ?? 0));
}
