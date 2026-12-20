import { affectsTarget, isReaction } from "../gas/abilities";
import { hitTags, resolveDamage } from "../gas/damage";
import { byId } from "../gas/registry";
import { factor, share } from "../gas/stats";
import { applyStatus, consumeOnHit, heldTicks, purge } from "../gas/status";
import { hasAllTags, liveTags } from "../gas/tags";
import type { Vec2 } from "../math/vec2";
import type { EffectDef } from "../schema/gas";
import { applyKnockback, bodyById, queueDamage, raise } from "./impact";
import type { Body, Cast, MatchState, Projectile } from "./types";

interface Attack {
  attackerId: number;
  /** Fighter to credit. */
  ownerId: number;
  /** Rolled damage, before any bonus. */
  base: number;
  cause: "contact" | "projectile" | "ability";
  cast: Cast | null;
}

/** One hostile hit: the only thing a guard negates. Returns whether it landed. */
export function attack(state: MatchState, target: Body, { attackerId, ownerId, base, cause, cast }: Attack): boolean {
  if (target.guard) {
    if (--target.guard.charges <= 0) target.guard = null;
    state.events.push({ type: "DODGE", tick: state.tick, entityId: target.entityId, attackerId });
    raise(state, target.entityId, "on_dodge", attackerId);
    return false;
  }
  const attacker = bodyById(state, attackerId);
  const ability = cast?.ability ?? null;
  const amount = resolveDamage(base, attacker, target, ability);
  if (amount === 0) return true;

  queueDamage(state, target, amount, cause, ownerId, ability?.id);
  const answered = !ability || !isReaction(ability);
  if (answered) raise(state, target.entityId, "on_damaged", attackerId);
  if (attacker) {
    const stolen = Math.floor(amount * share(attacker, "lifesteal", hitTags(attacker, target, ability), ability?.modifiers));
    if (stolen > 0) state.pendingHeals.push({ entityId: attackerId, amount: stolen });
    reportExpired(state, attacker, consumeOnHit(attacker));
    if (answered) raise(state, attackerId, "on_hit", target.entityId);
  }
  return true;
}

/* ─── Landing an ability ───────────────────────────────────── */

interface Landing {
  base: number;
  /** Unit direction a knockback sends the target in. */
  push: Vec2;
  cause: "projectile" | "ability";
  /** False when this cast's statuses have already been applied to the target. */
  withStatuses?: boolean;
}

/** Put every hostile effect of a cast on one enemy. Returns whether it landed. */
export function landCast(state: MatchState, cast: Cast, target: Body, landing: Landing): boolean {
  const { ability, casterId, ownerId } = cast;
  const { base, push, cause, withStatuses = true } = landing;
  if (!affectsTarget(ability, liveTags(target), withStatuses)) return false;
  if (!attack(state, target, { attackerId: casterId, ownerId, base, cause, cast })) return false;

  for (const effect of ability.effects) {
    if (effect.kind === "knockback") {
      const caster = bodyById(state, casterId);
      const slam = caster ? factor(caster, "wall_slam", hitTags(caster, target, ability), ability.modifiers) : 1;
      applyKnockback(target, { x: push.x * effect.impulse, y: push.y * effect.impulse }, ownerId, slam);
    } else if (effect.kind === "apply_status" && effect.to === "target" && withStatuses) {
      giveStatus(state, cast, target, effect);
    } else if (effect.kind === "purge") {
      strip(state, cast, target, effect);
    }
  }
  return true;
}

/** A pellet meets its target. However many of one cast do, its statuses land once and one dodge avoids them all. */
export function landShot(state: MatchState, shot: Projectile, target: Body, push: Vec2): void {
  const { cast, damage: base, ownerId } = shot;
  if (!cast) {
    if (!attack(state, target, { attackerId: ownerId, ownerId, base, cause: "projectile", cast })) return;
    if (shot.impulse > 0) applyKnockback(target, { x: push.x * shot.impulse, y: push.y * shot.impulse }, ownerId);
    return;
  }
  const hits = state.castHits.filter((hit) => hit.castId === cast.castId);
  const before = hits.find((hit) => hit.entityId === target.entityId);
  if (before?.dodged) return;
  const landed = landCast(state, cast, target, { base, push, cause: "projectile", withStatuses: !before });
  if (before) before.dodged = !landed;
  else state.castHits.push({ castId: cast.castId, entityId: target.entityId, landed, dodged: !landed });
  if (landed && !hits.some((hit) => hit.landed)) rewardCaster(state, cast);
}

function strip(state: MatchState, cast: Cast, target: Body, effect: Extract<EffectDef, { kind: "purge" }>): void {
  const count = purge(target, effect.matchTags, effect.requireTargetTags);
  if (count === 0) return;
  target.immobileTicks = heldTicks(target);
  state.events.push({ type: "PURGE", tick: state.tick, entityId: target.entityId, sourceId: cast.ownerId, count });
  queueDamage(state, target, count * effect.bonusDamagePerPurged, "ability", cast.ownerId, cast.ability.id);
  raise(state, cast.casterId, "on_dispel", target.entityId);
}

/* ─── Statuses ─────────────────────────────────────────────── */

type StatusEffect = Extract<EffectDef, { kind: "apply_status" }>;

function giveStatus(state: MatchState, cast: Cast, body: Body, effect: StatusEffect): void {
  if (!hasAllTags(liveTags(body), effect.requireTargetTags ?? [])) return;
  const def = byId(state.registry.statuses, effect.statusId);
  const { applied, overflow } = applyStatus(body, { def, stacks: effect.stacks, sourceId: cast.casterId }, state.ruleset);
  state.events.push({
    type: applied ? "STATUS_APPLIED" : "STATUS_RESISTED",
    tick: state.tick,
    entityId: body.entityId,
    sourceId: cast.casterId,
    statusId: def.id,
  });
  if (applied && def.blocksMovement) {
    body.immobileTicks = Math.max(body.immobileTicks, heldTicks(body));
    body.dash = null;
  }
  if (overflow) {
    const ability = byId(state.registry.abilities, overflow.abilityId);
    beginCast(state, body, ability, overflow.telegraphTicks, null, overflow.cinematicBeat);
  }
}

export function reportExpired(state: MatchState, { entityId }: Body, statusIds: string[]): void {
  for (const statusId of statusIds) state.events.push({ type: "STATUS_EXPIRED", tick: state.tick, entityId, statusId });
}

/** Apply a cast's statuses for one side to somebody on the caster's team. */
export function giveFriendly(state: MatchState, cast: Cast, body: Body, to: "self" | "allies"): void {
  for (const effect of cast.ability.effects) {
    if (effect.kind === "apply_status" && effect.to === to) giveStatus(state, cast, body, effect);
  }
}

/** What a cast does for its own side: at once, or with its first hit if it is one that can miss. */
export function rewardCaster(state: MatchState, cast: Cast): void {
  const caster = bodyById(state, cast.casterId);
  if (caster) giveFriendly(state, cast, caster, "self");
  if (["burst", "zone", "trail"].includes(cast.ability.delivery.kind)) return;
  for (const body of state.bodies) {
    if (body.teamId === cast.teamId && body !== caster) giveFriendly(state, cast, body, "allies");
  }
}

/** Start the telegraph of an ability. It goes off in step 4, `ticks` from now or on the next one at the earliest. */
export function beginCast(
  state: MatchState,
  { entityId: casterId, ownerId, teamId, windups }: Body,
  ability: Cast["ability"],
  ticks: number,
  otherId: number | null,
  cinematic = false,
): void {
  const castId = state.nextCastId++;
  windups.push({ cast: { castId, ability, casterId, ownerId, teamId }, ticksLeft: ticks, otherId });
  if (ticks === 0) return;
  state.events.push({
    type: "ABILITY_TELEGRAPH",
    tick: state.tick,
    entityId: casterId,
    abilityId: ability.id,
    castId,
    ticks,
    cinematic,
  });
}
