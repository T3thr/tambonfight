import { deflectDegrees, tauntedBy } from "../gas/status";
import { chooseTarget, type Candidate } from "../gas/targeting";
import { nextSigned } from "../math/random";
import { cosStep, sinStep, TURN_STEPS } from "../math/trig";
import { length, rotate, type Vec2 } from "../math/vec2";
import { hasLineOfSight } from "./solids";
import type { Body, MatchState } from "./types";

export const toSteps = (degrees: number) => Math.round((degrees / 360) * TURN_STEPS);

interface Enemy extends Candidate {
  at: Vec2;
  radius: number;
}

/**
 * The enemy a body goes for, judged from where everyone stood as the tick began so update order cannot
 * matter. `reach` is measured to the enemy's edge.
 */
export function pickEnemy(state: MatchState, body: Body, reach = Infinity): Enemy | null {
  const enemies = state.bodies
    .filter((other) => other.teamId !== body.teamId)
    .map(({ entityId, hp, ownerId, path, stats, summon, tags }): Enemy => {
      const at = path[0]!;
      const distance = length(at.x - body.position.x, at.y - body.position.y);
      // A decoy passes for the fighter that left it, or it would fool nobody.
      const isSummon = ownerId !== entityId && !summon?.decoy;
      return { entityId, tags, distance, hpShare: hp / stats.maxHp, isSummon, at, radius: stats.radius };
    });
  return chooseTarget(
    enemies,
    tauntedBy(body),
    // A line as wide as the slimmer of the two fits at both ends, so only what stands between them blocks it.
    ({ at, radius }) => hasLineOfSight(state.solids, body.position, at, 0.9 * Math.min(body.stats.radius, radius)),
    ({ distance, radius }) => distance - radius <= reach,
  );
}

/** Turn a direction by a seeded angle while a status spoils the body's aim. Returns `direction` itself otherwise. */
export function goAstray(body: Body, direction: Vec2): Vec2 {
  const degrees = deflectDegrees(body);
  if (degrees === 0) return direction;
  const steps = toSteps(nextSigned(body.rng) * degrees) * body.chirality;
  return rotate(direction, cosStep(steps), sinStep(steps));
}
