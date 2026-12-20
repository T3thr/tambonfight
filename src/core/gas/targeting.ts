import { hasTag } from "./tags";

export interface Candidate {
  entityId: number;
  tags: readonly string[];
  distance: number;
  /** Hit points left, as a share. */
  hpShare: number;
  /** A summon that is not posing as its owner. */
  isSummon: boolean;
}

const tier = ({ tags, isSummon }: Candidate) => {
  if (hasTag(tags, "trait.protector")) return 0;
  return isSummon ? 2 : 1;
};

/**
 * Whom to go for: protectors, then fighters, then summons. Within a tier the nearest in sight, and between
 * equally near ones the most hurt.
 *
 * A taunt overrides all of that while its source is in sight: if the taunter is out of reach the unit
 * holds its fire. `isVisible` is asked in order of preference, because a sight line costs the most.
 */
export function chooseTarget<T extends Candidate>(
  candidates: readonly T[],
  tauntedBy: number | null,
  isVisible: (candidate: T) => boolean,
  isInReach: (candidate: T) => boolean = () => true,
): T | null {
  const taunter = candidates.find((candidate) => candidate.entityId === tauntedBy);
  if (taunter && isVisible(taunter)) return isInReach(taunter) ? taunter : null;
  const ranked = candidates
    .filter(isInReach)
    .sort((a, b) => tier(a) - tier(b) || a.distance - b.distance || a.hpShare - b.hpShare || a.entityId - b.entityId);
  return ranked.find(isVisible) ?? null;
}
