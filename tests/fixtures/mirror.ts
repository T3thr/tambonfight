import { expect } from "vitest";
import type { MatchConfig } from "../../src/core/schema/match";
import type { MatchContent } from "../../src/core/sim/match";
import type { MatchState } from "../../src/core/sim/types";
import { checkMirrored, type Seen, type Signs } from "./mirror-core";

export { fairMap, flip, SIGNS, type Seen, type Signs } from "./mirror-core";

/** Play a match and its mirror image side by side, comparing every tick and the winner. */
export function expectMirrored(
  match: { config: MatchConfig; content: MatchContent },
  seen: Seen,
  intervene?: (state: MatchState, signs: Signs) => void,
): void {
  const { mismatch, original, swapped } = checkMirrored(match, seen, intervene);
  expect(mismatch).toBeNull();
  const winner = original!.winnerTeamId;
  expect(swapped).toEqual({ ...original, winnerTeamId: winner === null ? null : winner ^ 1 });
}
