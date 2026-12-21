import { byId, registryIssues, type Registry } from "../gas/registry";
import { tickStatuses } from "../gas/status";
import { synergyModifiers } from "../gas/synergy";
import { buildArena } from "../map/loader";
import { ringRadius } from "../map/ring";
import { checksum } from "../math/checksum";
import { createRng, nextInt } from "../math/random";
import { cosStep, sinStep } from "../math/trig";
import { length, normalize, rotate, type Vec2 } from "../math/vec2";
import type { MapDefinition } from "../schema/map";
import type { MatchConfig } from "../schema/match";
import type { RosterEntry } from "../schema/roster";
import type { RulesetConfig } from "../schema/ruleset";
import { castAbilities, refreshStats } from "./casting";
import { reportExpired } from "./combat";
import {
  CHECKSUM_INTERVAL_TICKS,
  CONTACT_REARM_TICKS,
  ENGINE_VERSION,
  LAUNCH_CONE_STEPS,
  MAX_SUBSTEPS,
  SUBSTEP_RADIUS_SHARE,
  TICK_SECONDS,
} from "./constants";
import { collideBodies } from "./contact";
import { ageFields, layTrails, senseFields } from "./fields";
import { raise } from "./impact";
import { freeStuckBodies, moveBodies, relaxSpeeds } from "./movement";
import { moveProjectiles } from "./projectiles";
import { advanceHazards, pulseRing, senseZones, strikeWithHazards } from "./sensors";
import { expireSummons, spawnBody } from "./spawn";
import type { Body, Checksum, MatchResult, MatchState, SimulationEvent } from "./types";

export { spawnBody };

/** The data a config refers to by id. The GAS registries are needed only by a roster with abilities. */
export interface MatchContent extends Partial<Registry> {
  ruleset: RulesetConfig;
  map: MapDefinition;
  roster: RosterEntry[];
}

/* ─── Setup ────────────────────────────────────────────────── */

/** How a caller drives a match. Not part of the state: replays and challenge links never see it. */
export interface MatchOptions {
  /**
   * Record a state checksum at the opening bell, every `CHECKSUM_INTERVAL_TICKS` and at the end. Default true.
   * With false, `state.checksums` stays `[]`; result and events are unchanged. For callers that never read them.
   */
  readonly checksums?: boolean;
}

/** Set up a match. Pass `{ checksums: false }` to skip the opening checksum, leaving `state.checksums` as `[]`. */
export function createMatch(config: MatchConfig, content: MatchContent, { checksums = true }: MatchOptions = {}): MatchState {
  const state = setupMatch(config, content);
  if (checksums) recordChecksum(state);
  return state;
}

function setupMatch(
  config: MatchConfig,
  { ruleset, map, roster, abilities = [], statuses = [], synergies = [], zoneEffects = [] }: MatchContent,
): MatchState {
  if (config.rulesetId !== ruleset.id || config.mapId !== map.id) {
    throw new Error(`Match wants ${config.rulesetId} on ${config.mapId}, got ${ruleset.id} on ${map.id}`);
  }
  const registry = { abilities, statuses, synergies, zoneEffects };
  const issues = registryIssues(registry, roster);
  if (issues.length > 0) throw new Error(`Broken match data: ${issues.join("; ")}`);

  const { halfW, halfH, solids, zones, hazards } = buildArena(map, ruleset.dynamicHazards);
  const hazardRng = createRng(`${config.seed}:hazards`);
  const state: MatchState = {
    engineVersion: ENGINE_VERSION,
    seed: config.seed,
    tick: 0,
    ruleset,
    arena: { halfW, halfH },
    solids,
    zones,
    hazards: hazards.map(({ def, collider }) => ({
      def,
      collider,
      startTick: nextInt(hazardRng, ...def.startTick),
      stage: "idle",
      struck: [],
    })),
    ringRadius: ringRadius(ruleset.ring, halfW, halfH, 0),
    bodies: [],
    projectiles: [],
    nextEntityId: 1,
    contacts: [],
    pendingDamage: [],
    pendingHeals: [],
    fields: [],
    castHits: [],
    nextCastId: 1,
    reactions: [],
    registry,
    teams: [],
    result: null,
    events: [],
    checksums: [],
  };

  for (const { teamId } of config.fighters) {
    if (state.teams.some((team) => team.teamId === teamId)) continue;
    const picks = config.fighters.filter((pick) => pick.teamId === teamId);
    const drafted = roster.filter(({ id }) => picks.some((pick) => pick.fighterId === id));
    state.teams.push({ teamId, maxHp: 0, synergies: synergyModifiers(synergies, drafted) });
  }
  for (const { fighterId, teamId, spawnSlot, launch } of config.fighters) {
    const entry = roster.find((candidate) => candidate.id === fighterId);
    const position = map.spawns[spawnSlot];
    if (!entry) throw new Error(`Fighter ${fighterId} is not in the roster`);
    if (!position) throw new Error(`Map ${map.id} has no spawn slot ${spawnSlot}`);

    const chirality = map.symmetry !== "point" && spawnSlot % 2 === 1 ? -1 : 1;
    const inward = normalize(-position.x, -position.y, { x: 0, y: 1 });
    const team = state.teams.find((candidate) => candidate.teamId === teamId)!;
    const owned = entry.abilities.map((id) => byId(abilities, id));
    const body = spawnBody(state, {
      teamId,
      chirality,
      tags: entry.tags,
      stats: entry.stats,
      position,
      heading: inward,
      abilities: owned.map((ability) => ({ ability, charge: 0, uses: 0 })),
      traits: [...team.synergies, ...owned.flatMap(({ modifiers, trigger }) => (trigger.kind === "passive" ? modifiers : []))],
    });
    team.maxHp += entry.stats.maxHp;
    const lean = nextInt(body.rng, -LAUNCH_CONE_STEPS, LAUNCH_CONE_STEPS) * chirality;
    body.heading = launch ? normalize(launch.x, launch.y, inward) : rotate(inward, cosStep(lean), sinStep(lean));
    body.velocity = { x: body.heading.x * entry.stats.cruiseSpeed, y: body.heading.y * entry.stats.cruiseSpeed };
  }
  return state;
}

/* ─── Tick ─────────────────────────────────────────────────── */

/**
 * Advance one tick. `state.events` then holds what happened in it: nothing, once the match is over.
 * Pass `{ checksums: false }` to skip this tick's checksum; `state.checksums` then gains nothing.
 */
export function stepMatch(state: MatchState, { checksums = true }: MatchOptions = {}): void {
  state.events = [];
  if (state.result) return;
  state.tick += 1;

  // 1. Map
  state.ringRadius = ringRadius(state.ruleset.ring, state.arena.halfW, state.arena.halfH, state.tick);
  advanceHazards(state);

  // 2. Timers
  for (const body of state.bodies) tickTimers(state, body);
  expireSummons(state);
  ageFields(state);
  state.contacts = state.contacts.filter((contact) => state.tick - contact.tick < CONTACT_REARM_TICKS);

  // 3 and 4. Effective stats, then casting
  refreshStats(state);
  castAbilities(state);

  // 5 and 6. Motion, then body contacts. Both repeat together when a fast, small body needs a finer step.
  relaxSpeeds(state);
  const steps = substepsNeeded(state.bodies);
  for (let i = 0; i < steps; i++) {
    moveBodies(state, TICK_SECONDS / steps);
    collideBodies(state);
  }
  moveProjectiles(state);
  freeStuckBodies(state);

  // 7. Sensors
  senseZones(state);
  layTrails(state);
  senseFields(state);
  strikeWithHazards(state);
  pulseRing(state);

  // 8 and 9
  resolveTick(state);
  if (checksums && (state.tick % CHECKSUM_INTERVAL_TICKS === 0 || state.result)) recordChecksum(state);
}

function tickTimers(state: MatchState, body: Body): void {
  body.path = [body.position];
  reportExpired(state, body, tickStatuses(body, state.ruleset));
  if (body.guard && --body.guard.ticksLeft <= 0) body.guard = null;
  if (body.contactCooldown > 0) body.contactCooldown -= 1;
  if (body.immobileTicks > 0) body.immobileTicks -= 1;
  if (body.dash && --body.dash.ticksLeft <= 0) body.dash = null;
  if (body.knockback && --body.knockback.ticksLeft <= 0) body.knockback = null;
}

/** Solids are swept exactly at any speed. Two moving bodies are not, so this bounds how far either goes between checks. */
function substepsNeeded(bodies: Body[]): number {
  let steps = 1;
  for (const { velocity, stats } of bodies) {
    const travel = length(velocity.x, velocity.y) * TICK_SECONDS;
    steps = Math.max(steps, Math.ceil(travel / (SUBSTEP_RADIUS_SHARE * stats.radius)));
  }
  return Math.min(steps, MAX_SUBSTEPS);
}

/** Apply everything queued this tick at once, then decide whether the match is over. */
function resolveTick(state: MatchState): void {
  applyPendingHealth(state);
  settleSolids(state);

  const fallen = state.bodies.filter((body) => body.hp <= 0);
  for (const { entityId, position } of fallen) state.events.push({ type: "KO", tick: state.tick, entityId, at: position });
  state.bodies = state.bodies.filter((body) => body.hp > 0);
  for (const { entityId, teamId } of fallen.filter(isFighter)) {
    for (const body of state.bodies) if (body.teamId === teamId) raise(state, body.entityId, "on_ally_fall", entityId);
  }

  const standing = new Set(state.bodies.filter(isFighter).map((body) => body.teamId));
  if (standing.size === 1) finish(state, [...standing][0]!, "knockout");
  else if (standing.size === 0) finish(state, photoFinish(fallen), "knockout");
  else if (state.tick >= state.ruleset.maxTicks) finish(state, healthiestTeam(state), "time_limit");
}

function applyPendingHealth(state: MatchState): void {
  for (const entry of state.pendingDamage) {
    const body = state.bodies.find((candidate) => candidate.entityId === entry.entityId);
    if (body) body.hp -= entry.amount;
    state.events.push({ type: "DAMAGE", tick: state.tick, ...entry });
  }
  state.pendingDamage = [];
  for (const { entityId, amount } of state.pendingHeals) {
    const body = state.bodies.find((candidate) => candidate.entityId === entityId);
    const healed = body ? Math.min(amount, body.stats.maxHp - body.hp) : 0;
    if (!body || healed <= 0) continue;
    body.hp += healed;
    state.events.push({ type: "HEAL", tick: state.tick, entityId, amount: healed });
  }
  state.pendingHeals = [];
}

function settleSolids(state: MatchState): void {
  for (const solid of state.solids) {
    solid.hp -= solid.pendingDamage;
    solid.pendingDamage = 0;
  }
  state.solids = state.solids.filter((solid) => {
    if (solid.kind !== "prop" || solid.hp > 0) return true;
    const at: Vec2 = { x: solid.collider.x, y: solid.collider.y };
    state.events.push({ type: "PROP_SHATTER", tick: state.tick, propId: solid.id, at });
    return false;
  });
}

const isFighter = (body: Body) => body.ownerId === body.entityId;

/** Nobody is left: the team whose last fighter was beaten by the smallest share of its hit points takes it. */
function photoFinish(fallen: Body[]): number | null {
  const closest = new Map<number, number>();
  for (const { teamId, hp, stats } of fallen.filter(isFighter)) {
    closest.set(teamId, Math.max(closest.get(teamId) ?? -Infinity, hp / stats.maxHp));
  }
  return leader(closest);
}

function healthiestTeam(state: MatchState): number | null {
  return leader(
    new Map(
      state.teams.map(({ teamId, maxHp }) => {
        const team = state.bodies.filter((body) => body.teamId === teamId && isFighter(body));
        return [teamId, team.reduce((sum, body) => sum + body.hp, 0) / maxHp];
      }),
    ),
  );
}

/** Team with the highest score, or null on a tie. Breaking ties by id would favour whoever was drafted first. */
function leader(scores: Map<number, number>): number | null {
  const best = Math.max(...scores.values());
  const leaders = [...scores].filter(([, score]) => score === best);
  return leaders.length === 1 ? leaders[0]![0] : null;
}

function finish(state: MatchState, winnerTeamId: number | null, reason: MatchResult["reason"]): void {
  state.result = { winnerTeamId, reason, endTick: state.tick };
  state.events.push({ type: "MATCH_END", tick: state.tick, winnerTeamId, reason });
}

function recordChecksum(state: MatchState): void {
  const { events: _events, checksums: _checksums, ...live } = state;
  state.checksums.push({ tick: state.tick, hash: checksum(live) });
}

/* ─── Headless runs ────────────────────────────────────────── */

export interface MatchRun {
  result: MatchResult;
  events: SimulationEvent[];
  checksums: Checksum[];
}

/** Play a match to the end. `maxTicks` guarantees there is one. */
export function runMatch(config: MatchConfig, content: MatchContent): MatchRun {
  const state = createMatch(config, content);
  const events: SimulationEvent[] = [];
  for (;;) {
    stepMatch(state);
    events.push(...state.events);
    if (state.result) return { result: state.result, events, checksums: state.checksums };
  }
}
