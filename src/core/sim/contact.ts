import { SKIN } from "../math/geometry";
import { nextInt, nextSigned } from "../math/random";
import { length, normalize, rotateByTan, type Vec2 } from "../math/vec2";
import {
  BODY_RESTITUTION_BASE,
  BODY_RESTITUTION_GAIN,
  EXIT_DEFLECTION_TAN,
  MIN_SEPARATION_SPEED_SHARE,
  SHOVE_SPEED_FACTOR,
} from "./constants";
import { newKnockback, pinball, queueDamage, setVelocity } from "./impact";
import { advance } from "./movement";
import { firstHit } from "./solids";
import type { Body, MatchState } from "./types";

/** Resolve every overlapping pair in ascending entityId order. N stays near 50, so no grid is needed. */
export function collideBodies(state: MatchState): void {
  const { bodies } = state;
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) collide(state, bodies[i]!, bodies[j]!);
  }
}

function collide(state: MatchState, a: Body, b: Body): void {
  const dx = b.position.x - a.position.x;
  const dy = b.position.y - a.position.y;
  const reach = a.stats.radius + b.stats.radius;
  const distance = length(dx, dy);
  if (distance >= reach) return;

  const normal = normalize(dx, dy, a.heading);
  separate(state, a, b, normal, reach - distance);

  const speedA = length(a.velocity.x, a.velocity.y);
  const speedB = length(b.velocity.x, b.velocity.y);
  const closing = (a.velocity.x - b.velocity.x) * normal.x + (a.velocity.y - b.velocity.y) * normal.y;
  if (closing > 0) {
    const restitution = BODY_RESTITUTION_BASE + (BODY_RESTITUTION_GAIN * (a.stats.restitution + b.stats.restitution)) / 2;
    const impulse = ((1 + restitution) * closing) / (1 / a.stats.mass + 1 / b.stats.mass);
    a.velocity.x -= (impulse / a.stats.mass) * normal.x;
    a.velocity.y -= (impulse / a.stats.mass) * normal.y;
    b.velocity.x += (impulse / b.stats.mass) * normal.x;
    b.velocity.y += (impulse / b.stats.mass) * normal.y;
  }
  depart(a, { x: -normal.x, y: -normal.y });
  depart(b, normal);

  const recent = state.contacts.find((contact) => contact.a === a.entityId && contact.b === b.entityId);
  if (recent) recent.tick = state.tick;
  else state.contacts.push({ a: a.entityId, b: b.entityId, tick: state.tick });

  const enemies = a.teamId !== b.teamId;
  if (enemies) {
    a.idleSince = state.tick;
    b.idleSince = state.tick;
    a.dash = null;
    b.dash = null;
  }

  const at = { x: a.position.x + normal.x * a.stats.radius, y: a.position.y + normal.y * a.stats.radius };
  if (!recent) {
    state.events.push({
      type: "BODY_COLLISION",
      tick: state.tick,
      entityIds: [a.entityId, b.entityId],
      at,
      normal,
      speed: Math.max(0, closing),
    });
  }
  if (!enemies) {
    // Exempt from the re-arm: in an alley a chain rattles back within a few ticks, and its own cap bounds it.
    if (closing > 0) pinball(state, a, b, at);
    return;
  }
  // Not exempt: an enemy pinned against a wall is one long touch, not a slam every few ticks.
  if (recent) return;
  strike(state, a, b);
  strike(state, b, a);
  shoveIfThrown(a, speedA, b);
  shoveIfThrown(b, speedB, a);
}

/** Push an overlapping pair apart, the lighter one further. A body backed against a solid passes its share on. */
function separate(state: MatchState, a: Body, b: Body, normal: Vec2, overlap: number): void {
  const shareA = b.stats.mass / (a.stats.mass + b.stats.mass);
  const movedA = slide(state, a, -normal.x, -normal.y, overlap * shareA);
  const movedB = slide(state, b, normal.x, normal.y, overlap - movedA);
  slide(state, a, -normal.x, -normal.y, overlap - movedA - movedB);
}

/** Move along a unit direction up to the first solid. Corrections are swept too, or they would push through walls. */
function slide(state: MatchState, body: Body, x: number, y: number, distance: number): number {
  if (distance <= SKIN) return 0;
  const hit = firstHit(state.solids, body.position, x * distance, y * distance, body.stats.radius);
  const moved = hit ? distance * hit.t : distance;
  advance(body, x * moved, y * moved);
  return moved;
}

/** Send a body off along `away`, turned by a few seeded degrees so that no rally repeats itself. */
function depart(body: Body, away: Vec2): void {
  leaveAtLeast(body, away);
  body.velocity = rotateByTan(body.velocity, nextSigned(body.rng) * EXIT_DEFLECTION_TAN * body.chirality);
  // The turn can cost up to half a percent of the separating speed, so the floor is applied again.
  leaveAtLeast(body, away);
  setVelocity(body, body.velocity.x, body.velocity.y);
  body.lane.count = 0;
}

function leaveAtLeast(body: Body, away: Vec2): void {
  const floor = body.immobileTicks > 0 ? 0 : MIN_SEPARATION_SPEED_SHARE * body.stats.cruiseSpeed;
  const missing = floor - (body.velocity.x * away.x + body.velocity.y * away.y);
  if (missing <= 0) return;
  body.velocity.x += missing * away.x;
  body.velocity.y += missing * away.y;
}

function strike(state: MatchState, attacker: Body, target: Body): void {
  if (attacker.contactCooldown > 0) return;
  const { contactCooldownTicks, contactDamage } = attacker.stats;
  attacker.contactCooldown = contactCooldownTicks;
  const amount = nextInt(attacker.rng, contactDamage.min, contactDamage.max);
  queueDamage(state, target, amount, "contact", attacker.ownerId);
}

/** An enemy hit that sends a body off well above its own pace is a shove, so slams do not need an ability. */
function shoveIfThrown(body: Body, speedBefore: number, by: Body): void {
  const speed = length(body.velocity.x, body.velocity.y);
  if (speed > speedBefore && speed >= SHOVE_SPEED_FACTOR * body.stats.cruiseSpeed) {
    body.knockback = newKnockback(by.ownerId);
  }
}
