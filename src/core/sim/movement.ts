import { cosStep, sinStep, TURN_STEPS } from "../math/trig";
import { length, normalize, rotate, type Vec2 } from "../math/vec2";
import {
  DASH_SPEED_RELAX,
  HUNT_DELAY_TICKS,
  HUNT_MAX_BLEND,
  HUNT_MIN_OUTWARD,
  HUNT_RAMP_TICKS,
  KNOCKBACK_END_SPEED_FACTOR,
  KNOCKBACK_SPEED_RELAX,
  LANE_EXIT_MAX,
  LANE_EXIT_MIN,
  LANE_EXIT_STEP,
  LANE_PARALLEL_DOT,
  LANE_TRIGGER,
  MAX_BOUNCES,
  PROP_DAMAGE_PER_MOMENTUM,
  RING_INWARD_BLEND,
  SPEED_RELAX,
  STUCK_DIAMETER_SHARE,
  STUCK_LOOKAHEAD_DIAMETERS,
  STUCK_TICKS,
} from "./constants";
import { cruiseSpeed, raise, setVelocity, targetSpeed, wallSlam } from "./impact";
import { firstHit, type SolidHit } from "./solids";
import { goAstray, pickEnemy } from "./targeting";
import type { Body, Cast, MatchState } from "./types";

/** Start a dash. It ricochets off solids and ends on the first enemy it touches, which is where `cast` lands. */
export function startDash(body: Body, direction: Vec2, speed: number, ticks: number, cast: Cast | null = null): void {
  const heading = normalize(direction.x, direction.y, body.heading);
  const current = length(body.velocity.x, body.velocity.y);
  body.dash = { speed, ticksLeft: ticks, cast };
  body.knockback = null;
  setVelocity(body, heading.x * current, heading.y * current);
  body.heading = heading;
}

function relaxRate(body: Body): number {
  if (body.dash) return DASH_SPEED_RELAX;
  return body.knockback ? KNOCKBACK_SPEED_RELAX : SPEED_RELAX;
}

/** Pull each body's speed toward what it wants. Direction changes only at contacts, which keeps paths readable. */
export function relaxSpeeds(state: MatchState): void {
  for (const body of state.bodies) {
    const { heading, knockback } = body;
    const rate = relaxRate(body);
    const current = length(body.velocity.x, body.velocity.y);
    const speed = current + (targetSpeed(body) - current) * rate;
    if (knockback && speed <= cruiseSpeed(body) * KNOCKBACK_END_SPEED_FACTOR) body.knockback = null;
    setVelocity(body, heading.x * speed, heading.y * speed);
  }
}

/** The only way a position changes, so `path` always has the whole route. */
export function advance(body: Body, dx: number, dy: number): void {
  body.position = { x: body.position.x + dx, y: body.position.y + dy };
  body.path.push(body.position);
}

/** Move every body, stopping at each solid on the way to bounce. */
export function moveBodies(state: MatchState, seconds: number): void {
  for (const body of state.bodies) {
    let left = seconds;
    for (let bounces = 0; bounces < MAX_BOUNCES; bounces++) {
      const dx = body.velocity.x * left;
      const dy = body.velocity.y * left;
      const hit = firstHit(state.solids, body.position, dx, dy, body.stats.radius);
      if (!hit) {
        advance(body, dx, dy);
        break;
      }
      advance(body, dx * hit.t, dy * hit.t);
      left *= 1 - hit.t;
      bounce(state, body, hit);
    }
  }
}

function bounce(state: MatchState, body: Body, hit: SolidHit): void {
  const { nx, ny, solids } = hit;
  const { position, stats, velocity } = body;
  const inbound = -(velocity.x * nx + velocity.y * ny);
  for (const solid of solids) {
    if (solid.kind === "prop") solid.pendingDamage += Math.floor(PROP_DAMAGE_PER_MOMENTUM * inbound * stats.mass);
  }
  if (solids.some((solid) => solid.kind !== "prop")) wallSlam(state, body, hit, inbound);

  const restitution = Math.min(...solids.map((solid) => solid.restitution));
  const x = velocity.x + (1 + restitution) * inbound * nx;
  const y = velocity.y + (1 + restitution) * inbound * ny;
  const speed = length(x, y);
  let exit = normalize(x, y, { x: nx, y: ny });
  if (!body.knockback && body.immobileTicks === 0) {
    if (!body.dash) {
      const prey = pickEnemy(state, body)?.at ?? null;
      exit = hunt(state, body, leaveLane(body, exit, nx, ny, prey), nx, ny, prey);
      exit = returnToRing(state, body, exit, nx, ny);
    }
    const astray = goAstray(body, exit);
    if (astray !== exit) exit = keepOutward(astray.x, astray.y, nx, ny);
  }
  setVelocity(body, exit.x * speed, exit.y * speed);
  raise(state, body.entityId, "on_wall_bounce", null);

  state.events.push({
    type: "WALL_BOUNCE",
    tick: state.tick,
    entityId: body.entityId,
    at: { x: position.x - nx * stats.radius, y: position.y - ny * stats.radius },
    normal: { x: nx, y: ny },
    speed: inbound,
  });
}

/* ─── Steering ─────────────────────────────────────────────── */

/** Ping-ponging between parallel surfaces would go on forever, so each repeat leans the exit further sideways. */
function leaveLane(body: Body, exit: Vec2, nx: number, ny: number, prey: Vec2 | null): Vec2 {
  const { lane, position } = body;
  lane.count = Math.abs(nx * lane.nx + ny * lane.ny) > LANE_PARALLEL_DOT ? lane.count + 1 : 1;
  lane.nx = nx;
  lane.ny = ny;
  if (lane.count < LANE_TRIGGER) return exit;

  const share = Math.min(LANE_EXIT_MAX, LANE_EXIT_MIN + (lane.count - LANE_TRIGGER) * LANE_EXIT_STEP);
  const tx = -ny;
  const ty = nx;
  const along = exit.x * tx + exit.y * ty;
  if (Math.abs(along) >= share) return exit;
  const towardPrey = prey ? (prey.x - position.x) * tx + (prey.y - position.y) * ty : 0;
  const sideways = (Math.sign(towardPrey) || Math.sign(along) || body.chirality) * share;
  const outward = Math.sqrt(1 - share * share);
  return { x: nx * outward + tx * sideways, y: ny * outward + ty * sideways };
}

/** Turn an exit that points too far back into the surface just clear of it. */
function keepOutward(x: number, y: number, nx: number, ny: number): Vec2 {
  const lift = Math.max(0, HUNT_MIN_OUTWARD - (x * nx + y * ny));
  return normalize(x + lift * nx, y + lift * ny, { x: nx, y: ny });
}

function lean(exit: Vec2, toward: Vec2, blend: number, nx: number, ny: number): Vec2 {
  return keepOutward(exit.x * (1 - blend) + toward.x * blend, exit.y * (1 - blend) + toward.y * blend, nx, ny);
}

/** Outside the ring every bounce bends toward the arena centre. */
function returnToRing(state: MatchState, { position }: Body, exit: Vec2, nx: number, ny: number): Vec2 {
  if (length(position.x, position.y) <= state.ringRadius) return exit;
  return lean(exit, normalize(-position.x, -position.y, exit), RING_INWARD_BLEND, nx, ny);
}

/** The longer a body goes without touching an enemy, the more its bounces bend toward the one it is after. */
function hunt(state: MatchState, body: Body, exit: Vec2, nx: number, ny: number, prey: Vec2 | null): Vec2 {
  const idle = state.tick - body.idleSince - HUNT_DELAY_TICKS;
  if (!prey || idle <= 0) return exit;
  const blend = Math.min(1, idle / HUNT_RAMP_TICKS) * HUNT_MAX_BLEND;
  return lean(exit, normalize(prey.x - body.position.x, prey.y - body.position.y, exit), blend, nx, ny);
}

/* ─── Stuck escape ─────────────────────────────────────────── */

/**
 * Free bodies that rattle in place. The test is whether a body ever left a small circle in the last 45
 * ticks. Comparing only the two ends of that window would also flag a healthy bounce between alley walls
 * whose round trip happens to take 45 ticks.
 */
export function freeStuckBodies(state: MatchState): void {
  for (const body of state.bodies) {
    const { anchor, position, stats } = body;
    const strayed = length(position.x - anchor.at.x, position.y - anchor.at.y);
    if (strayed >= STUCK_DIAMETER_SHARE * 2 * stats.radius || body.immobileTicks > 0) {
      body.anchor = { at: position, tick: state.tick };
      continue;
    }
    if (state.tick - anchor.tick < STUCK_TICKS) continue;

    const heading = widestWayOut(state, body);
    const speed = Math.max(cruiseSpeed(body), length(body.velocity.x, body.velocity.y));
    setVelocity(body, heading.x * speed, heading.y * speed);
    body.anchor = { at: position, tick: state.tick };
    body.lane.count = 0;
    // Stop hunting for as long as it took to get stuck, or it is steered back in before it reaches the way out.
    body.idleSince = state.tick + STUCK_TICKS;
    state.events.push({ type: "STUCK_ESCAPE", tick: state.tick, entityId: body.entityId, at: position, heading });
  }
}

/** Direction with the most free travel. Among equally open ones, the closest to the arena centre. */
function widestWayOut(state: MatchState, body: Body): Vec2 {
  const { position, stats } = body;
  const range = STUCK_LOOKAHEAD_DIAMETERS * 2 * stats.radius;
  const inward = normalize(-position.x, -position.y, body.heading);
  let best = inward;
  let furthest = -1;
  for (let step = 0; step <= TURN_STEPS / 2; step += TURN_STEPS / 64) {
    for (const side of [body.chirality, -body.chirality]) {
      const direction = rotate(inward, cosStep(step), sinStep(step * side));
      const reach = firstHit(state.solids, position, direction.x * range, direction.y * range, stats.radius)?.t ?? 1;
      if (reach > furthest) {
        best = direction;
        furthest = reach;
      }
    }
  }
  return best;
}
