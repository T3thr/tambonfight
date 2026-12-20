/** Rules shared by every ability. Anything specific to one ability belongs in its data instead. */

/** A rating of this size is worth 50%: rating / (rating + K). It never reaches 100%. */
export const RATING_SCALE_K = 100;

/** After this many rolls that average below the middle of their range, the next roll is raised. */
export const PITY_ROLLS = 5;
export const PITY_BONUS = 1.1;

/** Control is never cut shorter than this, or the viewer could not see it happen. */
export const MIN_CC_TICKS = 12;

export const TAUNT_MAX_TICKS = 150;
/** Counted from the moment the last taunt ends. */
export const TAUNT_COOLDOWN_TICKS = 240;

/** Added to a summon's damage each time a cast at the cap promotes it, up to MERGE_MAX_RANK times. */
export const MERGE_DAMAGE_BONUS = 0.1;
export const MERGE_MAX_RANK = 3;
