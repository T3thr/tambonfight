import type { Modifier, StatusDef } from "../schema/gas";

export interface ActiveStatus {
  /** Shared with the registry: never write into it. */
  def: StatusDef;
  /** May be fractional while a ruleset scales the gain. Only whole stacks count. */
  stacks: number;
  /** null lasts until consumed or purged. */
  ticksLeft: number | null;
  sourceId: number;
}

/** Everything that limits how often a unit can be controlled. */
export interface ControlLimits {
  /** Hard CCs taken inside the current window. */
  hardCount: number;
  /** Starts running down once the last hard CC has ended. */
  hardWindowTicks: number;
  immuneTicks: number;
  tauntCooldown: number;
}

/** What this layer knows about a fighter or a summon. The kernel's Body fits it. */
export interface Unit {
  tags: readonly string[];
  zones: readonly { tag: string }[];
  statuses: ActiveStatus[];
  control: ControlLimits;
  /** Modifiers that are always on: passives, team synergies, terrain rules and promotions. */
  traits: readonly Modifier[];
  /** Hit points left, as a share, of the most hurt teammate nearby. 1 when there is none. */
  allyHpShare: number;
}
