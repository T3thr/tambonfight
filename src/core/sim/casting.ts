import { canMiss, rollAbility } from "../gas/abilities";
import { chargeRate, factor, regenPerSecond } from "../gas/stats";
import { canCast } from "../gas/status";
import { cosStep, sinStep } from "../math/trig";
import { length, normalize, rotate, type Vec2 } from "../math/vec2";
import type { AbilityDef } from "../schema/gas";
import { beginCast, giveFriendly, landCast, rewardCaster } from "./combat";
import { ALLY_RANGE, TICK_SECONDS } from "./constants";
import { deployField } from "./fields";
import { bodyById, queueDamage } from "./impact";
import { startDash } from "./movement";
import { launchProjectile } from "./projectiles";
import { hasLineOfSight } from "./solids";
import { blink, summonUnits } from "./spawn";
import { goAstray, pickEnemy, toSteps } from "./targeting";
import type { AbilitySlot, Body, Cast, MatchState, Reaction } from "./types";

/* ─── Step 3: effective stats and charge ───────────────────── */

export function refreshStats(state: MatchState): void {
  const { bodies } = state;
  for (const body of bodies) {
    const nearby = bodies.filter(
      ({ entityId, position, teamId }) =>
        entityId !== body.entityId &&
        teamId === body.teamId &&
        length(position.x - body.position.x, position.y - body.position.y) <= ALLY_RANGE,
    );
    body.allyHpShare = Math.min(1, ...nearby.map((ally) => ally.hp / ally.stats.maxHp));
  }
  for (const body of bodies) {
    body.speedFactor = factor(body, "speed");
    regenerate(state, body);
    const rate = chargeRate(body);
    for (const slot of body.abilities) {
      const { trigger } = slot.ability;
      if (trigger.kind === "charged") slot.charge = Math.min(trigger.chargeTicks, slot.charge + rate);
    }
  }
}

/** Hit points stay whole on screen, so fractions are carried until they add up to one. */
function regenerate(state: MatchState, body: Body): void {
  const total = body.regenCarry + regenPerSecond(body) * TICK_SECONDS;
  const whole = Math.sign(total) * Math.floor(Math.abs(total));
  body.regenCarry = total - whole;
  if (whole > 0) state.pendingHeals.push({ entityId: body.entityId, amount: whole });
  else queueDamage(state, body, -whole, "status", null);
}

/* ─── Step 4: casting ──────────────────────────────────────── */

interface Release {
  body: Body;
  cast: Cast;
  aim: Vec2;
  other: Body | null;
}

/**
 * Cast whatever is due. Everyone decides and aims before anyone acts, and every attack goes out before any
 * caster helps itself, so that being drafted first is no advantage.
 */
export function castAbilities(state: MatchState): void {
  const reactions = state.reactions;
  state.reactions = [];
  const releases: Release[] = [];
  for (const body of state.bodies) {
    // A stunned body holds its telegraphs, keeps its charge and misses its cue to react.
    if (!canCast(body)) continue;
    for (const windup of body.windups) windup.ticksLeft -= 1;
    for (const slot of body.abilities) consider(state, body, slot, reactions);
    for (const { cast, otherId, ticksLeft } of body.windups) {
      if (ticksLeft > 0) continue;
      const other = bodyById(state, otherId);
      releases.push({ body, cast, other, aim: takeAim(state, body, cast.ability, other) });
    }
    body.windups = body.windups.filter((windup) => windup.ticksLeft > 0);
  }
  for (const release of releases) deliver(state, release);
  for (const release of releases) helpCaster(state, release);
}

/** Begin an ability if its trigger calls for it. */
function consider(state: MatchState, body: Body, slot: AbilitySlot, reactions: Reaction[]): void {
  const { ability } = slot;
  const { telegraphTicks, trigger } = ability;
  switch (trigger.kind) {
    case "charged":
      if (slot.charge < trigger.chargeTicks || !isReady(state, body, ability)) return;
      slot.charge = 0;
      return beginCast(state, body, ability, telegraphTicks, null);
    case "hp_threshold":
      if (slot.uses >= trigger.maxUsesPerMatch || body.hp > trigger.hpRatio * body.stats.maxHp) return;
      slot.uses += 1;
      return beginCast(state, body, ability, telegraphTicks, null);
    case "event":
      for (const { entityId, on, otherId } of reactions) {
        if (entityId === body.entityId && on === trigger.on) beginCast(state, body, ability, telegraphTicks, otherId);
      }
  }
}

/** Whether a full charge is worth spending now. Otherwise it is kept. */
function isReady(state: MatchState, body: Body, ability: AbilityDef): boolean {
  const { delivery } = ability;
  if (delivery.kind === "trail") return body.dash !== null;
  if (delivery.kind === "dash") return canDash(body) && pickEnemy(state, body) !== null;
  return !canMiss(ability) || pickEnemy(state, body, reachOf(ability)) !== null;
}

const canDash = (body: Body) => !body.dash && !body.knockback && body.immobileTicks === 0;

function reachOf({ delivery }: AbilityDef): number {
  if (delivery.kind === "burst") return delivery.radius;
  return delivery.kind === "projectiles" ? delivery.speed * delivery.lifetimeTicks * TICK_SECONDS : Infinity;
}

/** At whoever set it off, else at the enemy of choice, else straight ahead. */
function takeAim(state: MatchState, body: Body, ability: AbilityDef, other: Body | null): Vec2 {
  if (!["burst", "projectiles", "dash"].includes(ability.delivery.kind)) return body.heading;
  const { heading, position, teamId } = body;
  const choice = () => pickEnemy(state, body, reachOf(ability)) ?? pickEnemy(state, body);
  const enemy = other && other.teamId !== teamId ? other.position : choice()?.at;
  return goAstray(body, enemy ? normalize(enemy.x - position.x, enemy.y - position.y, heading) : heading);
}

function deliver(state: MatchState, { aim, body, cast, other }: Release): void {
  const { ability } = cast;
  const { delivery } = ability;
  const at = body.position;
  state.events.push({
    type: "ABILITY_CAST",
    tick: state.tick,
    entityId: body.entityId,
    abilityId: ability.id,
    castId: cast.castId,
    at,
    aim,
  });
  switch (delivery.kind) {
    case "self":
      // Reaches only whoever set it off, such as the attacker of a dodged hit.
      if (other && other.teamId !== body.teamId) {
        const push = normalize(other.position.x - at.x, other.position.y - at.y, aim);
        landCast(state, cast, other, { base: rollAbility(body, ability), push, cause: "ability" });
      }
      break;
    case "burst":
      burst(state, body, cast, aim, delivery.radius, delivery.arcDegrees);
      break;
    case "projectiles":
      volley(state, body, cast, aim, delivery);
      break;
    case "dash":
      if (canDash(body)) startDash(body, aim, delivery.speed, delivery.durationTicks, cast);
      break;
    case "zone":
      deployField(state, body, cast, delivery.radius, delivery.durationTicks);
      break;
    case "trail":
      body.trail = { cast, nextNodeIn: 0 };
  }
}

/** Hit everyone in a circle, or a slice of one, that the caster can see. */
function burst(state: MatchState, body: Body, cast: Cast, aim: Vec2, radius: number, arcDegrees: number): void {
  const { x, y } = body.position;
  const edge = cosStep(toSteps(arcDegrees / 2));
  let landed = false;
  for (const target of state.bodies) {
    if (target === body) continue;
    const { position, stats, teamId } = target;
    if (length(position.x - x, position.y - y) - stats.radius > radius) continue;
    const push = normalize(position.x - x, position.y - y, aim);
    const isOutsideArc = arcDegrees < 360 && push.x * aim.x + push.y * aim.y < edge;
    if (isOutsideArc || !hasLineOfSight(state.solids, body.position, position, 0)) continue;
    if (teamId === body.teamId) giveFriendly(state, cast, target, "allies");
    else if (landCast(state, cast, target, { base: rollAbility(body, cast.ability), push, cause: "ability" })) landed = true;
  }
  if (landed) rewardCaster(state, cast);
}

/** Fire a fan of shots centred on the aim. */
function volley(
  state: MatchState,
  body: Body,
  cast: Cast,
  aim: Vec2,
  { count, lifetimeTicks, radius, speed, spreadDegrees }: Extract<AbilityDef["delivery"], { kind: "projectiles" }>,
): void {
  // In a full circle the first and last would coincide.
  const gap = spreadDegrees / (spreadDegrees === 360 ? count : Math.max(1, count - 1));
  for (let i = 0; i < count; i++) {
    const step = toSteps((i - (count - 1) / 2) * gap) * body.chirality;
    const direction = rotate(aim, cosStep(step), sinStep(step));
    launchProjectile(state, {
      ownerId: cast.ownerId,
      teamId: cast.teamId,
      position: body.position,
      velocity: { x: direction.x * speed, y: direction.y * speed },
      radius,
      damage: rollAbility(body, cast.ability),
      impulse: 0,
      ticksLeft: lifetimeTicks,
      cast,
    });
  }
}

function helpCaster(state: MatchState, { body, cast }: Release): void {
  if (!canMiss(cast.ability)) rewardCaster(state, cast);
  for (const effect of cast.ability.effects) {
    if (effect.kind === "summon") summonUnits(state, body, cast, effect);
    else if (effect.kind === "grant_guard") body.guard = { charges: effect.charges, ticksLeft: effect.durationTicks };
    else if (effect.kind === "blink_decoy") blink(state, body, cast, effect);
  }
}
