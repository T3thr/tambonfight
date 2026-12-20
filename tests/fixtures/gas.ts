import type { MapDefinition } from "../../src/core/schema/map";
import { abilitySchema, statusSchema, synergySchema, type AbilityDef, type StatusDef } from "../../src/core/schema/gas";
import { rosterEntrySchema, type RosterEntry } from "../../src/core/schema/roster";
import type { MatchConfig } from "../../src/core/schema/match";
import type { MatchContent } from "../../src/core/sim/match";
import type { Body, MatchState } from "../../src/core/sim/types";
import { fighters } from "./fighters";
import { setup, type Mode, type RulesetId } from "./scene";

const nameTh = "ทดสอบ";
const unit = { ...fighters[0]!.stats, radius: 0.3, mass: 0.4, maxHp: 20, contactDamage: { min: 1, max: 3 } };

export function status(id: string, tags: string[], change: object = {}): StatusDef {
  const base = { id, nameTh, tags, stackingPolicy: "RefreshDuration", durationTicks: 120, maxStacks: 1, modifiers: [] };
  return statusSchema.parse({ ...base, ...change });
}

export function ability(id: string, change: object): AbilityDef {
  const base = { id, nameTh, tags: [], telegraphTicks: 0, delivery: { kind: "self" }, effects: [], modifiers: [] };
  return abilitySchema.parse({ ...base, trigger: { kind: "charged", chargeTicks: 150 }, ...change });
}

export const on = (event: string) => ({ kind: "event", on: event });
export const give = (statusId: string, to = "target", change: object = {}) => ({
  kind: "apply_status",
  statusId,
  stacks: 1,
  to,
  ...change,
});
const damage = (min: number, max: number) => ({ kind: "damage", amount: { min, max } });
const boost = (stat: string, value: number, when?: object) => ({ stat, bucket: "add", value, ...(when && { when }) });

export const statuses = [
  status("stunned", ["status.cc.hard", "status.stunned"], { durationTicks: 60, blocksMovement: true, blocksCasting: true }),
  status("rooted", ["status.cc.hard", "status.rooted"], { blocksMovement: true }),
  status("taunted", ["status.cc.soft"], { isTaunt: true, durationTicks: 400 }),
  status("slowed", ["status.cc.soft", "status.debuff"], { modifiers: [{ stat: "speed", bucket: "mul", value: 0.6 }] }),
  status("drunk", ["status.intoxicated", "status.debuff"], { deflectDegrees: 25, durationTicks: 240 }),
  status("dampened", ["status.debuff"], { modifiers: [{ stat: "skill_charge", bucket: "mul", value: 0.7 }] }),
  status("hasted", ["status.buff"], { modifiers: [boost("speed", 0.25)] }),
  status("revenge", ["status.buff"], { consumeOnHit: true, durationTicks: 300, modifiers: [boost("damage", 1)] }),
  status("rage", ["status.buff"], {
    stackingPolicy: "AdditiveIntensity",
    durationTicks: 300,
    maxStacks: 5,
    modifiers: [boost("bounce_impulse", 0.1), boost("lifesteal", 10)],
  }),
  status("bleeding", ["status.debuff"], {
    stackingPolicy: "IndependentInstances",
    maxStacks: 3,
    modifiers: [boost("regen", -2)],
  }),
  status("stance", ["status.buff"], { stackingPolicy: "Override", modifiers: [boost("armor", 25)] }),
  status("merit", ["status.buff"], {
    stackingPolicy: "AdditiveIntensity",
    durationTicks: null,
    maxStacks: 4,
    onOverflow: { consumeStacks: 4, abilityId: "barrage", telegraphTicks: 45, cinematicBeat: true },
  }),
];

export const abilities = [
  ability("pack", { effects: [{ kind: "summon", unit, count: 3, maxAlive: 3, lifetimeTicks: 400 }] }),
  ability("manners", {
    trigger: { kind: "passive" },
    modifiers: [
      { stat: "damage", bucket: "mul", value: 0.75, when: { defenderTags: ["faction.temple"] } },
      boost("regen", 3, { zoneTags: ["zone.water"] }),
    ],
  }),
  ability("nine_lives", { effects: [{ kind: "grant_guard", charges: 1, durationTicks: 180 }] }),
  ability("counter", { trigger: on("on_dodge"), effects: [give("hasted", "self"), give("revenge", "self"), give("stance", "self")] }),
  ability("hammer", {
    tags: ["trait.melee"],
    trigger: { kind: "charged", chargeTicks: 60 },
    telegraphTicks: 12,
    delivery: { kind: "burst", radius: 2.5, arcDegrees: 140 },
    effects: [damage(6, 12), give("merit", "self"), { kind: "knockback", impulse: 5 }],
  }),
  ability("barrage", {
    trigger: { kind: "overflow" },
    delivery: { kind: "projectiles", count: 8, spreadDegrees: 360, speed: 14, radius: 0.2, lifetimeTicks: 90 },
    effects: [damage(6, 10), give("bleeding")],
  }),
  ability("vanish", {
    trigger: { kind: "hp_threshold", hpRatio: 0.35, maxUsesPerMatch: 1 },
    effects: [{ kind: "blink_decoy", unit, lifetimeTicks: 180, distance: 6, clearance: 0.2 }],
  }),
  ability("bodyguards", {
    effects: [{ kind: "summon", unit, tags: ["species.human", "trait.protector"], count: 2, maxAlive: 2, lifetimeTicks: 600 }],
  }),
  ability("tantrum", { trigger: on("on_damaged"), effects: [give("rage", "self")] }),
  ability("tease", {
    trigger: { kind: "charged", chargeTicks: 240 },
    delivery: { kind: "burst", radius: 5, arcDegrees: 360 },
    effects: [give("taunted", "target", { requireTargetTags: ["species.human"] })],
  }),
  ability("checkpoint", {
    tags: ["trait.aoe"],
    telegraphTicks: 20,
    delivery: { kind: "zone", radius: 1.4, durationTicks: 240 },
    effects: [
      { kind: "purge", matchTags: ["status.buff"], requireTargetTags: ["status.intoxicated"], bonusDamagePerPurged: 6 },
      give("rooted"),
      give("dampened"),
    ],
    modifiers: [{ stat: "zone_radius", bucket: "mul", value: 1.25, when: { zoneTags: ["zone.water"] } }],
  }),
  ability("shotgun", {
    tags: ["trait.projectile"],
    trigger: { kind: "charged", chargeTicks: 120 },
    telegraphTicks: 10,
    delivery: { kind: "projectiles", count: 5, spreadDegrees: 30, speed: 18, radius: 0.12, lifetimeTicks: 40 },
    effects: [damage(2, 4), { kind: "knockback", impulse: 4 }, give("stunned")],
    modifiers: [boost("wall_slam", 0.5)],
  }),
  ability("turf", { trigger: { kind: "passive" }, modifiers: [boost("damage", 0.2, { allyBelowHpRatio: 0.4 })] }),
  ability("cut_in", {
    delivery: { kind: "dash", speed: 9, durationTicks: 45 },
    effects: [damage(5, 9), { kind: "knockback", impulse: 6 }],
  }),
  ability("slipstream", {
    delivery: { kind: "trail", radius: 0.6, nodeIntervalTicks: 6, nodeLifetimeTicks: 90 },
    effects: [give("hasted", "allies")],
  }),
  ability("ricochet", { trigger: on("on_wall_bounce"), effects: [give("revenge", "self")] }),
  ability("puddle", { delivery: { kind: "zone", radius: 1.6, durationTicks: 200 }, effects: [give("slowed"), give("drunk")] }),
  ability("tough_skin", { trigger: { kind: "passive" }, modifiers: [boost("tenacity", 60), boost("armor", 20), boost("cdr", 15)] }),
];

const pick = (id: string, base: number, tags: string[], owned: string[]): RosterEntry =>
  rosterEntrySchema.parse({ ...fighters[base], id, tags, abilities: owned, primaryActiveId: owned[0] });

/** One fighter per mechanic. Between them they use everything a launch fighter will need. */
export const casters = [
  pick("summoner", 1, ["species.animal", "faction.temple"], ["pack", "manners"]),
  pick("hammerer", 1, ["species.human", "faction.temple"], ["hammer", "vanish"]),
  pick("dodger", 0, ["species.animal", "faction.street"], ["nine_lives", "counter"]),
  pick("gunner", 1, ["species.human", "trait.weapon.shotgun"], ["shotgun", "turf"]),
  pick("protector", 2, ["species.animal", "faction.zoo"], ["bodyguards", "tantrum", "tease"]),
  pick("warden", 2, ["species.human", "faction.street"], ["checkpoint"]),
  pick("runner", 0, ["species.human", "faction.street"], ["cut_in", "slipstream", "ricochet"]),
  pick("polluter", 2, ["species.animal", "faction.park"], ["puddle", "tough_skin"]),
];

export const synergies = [
  synergySchema.parse({
    id: "street",
    nameTh,
    tag: "faction.street",
    breakpoints: [
      { count: 2, modifiers: [boost("speed", 0.08)] },
      { count: 4, modifiers: [boost("speed", 0.18), boost("wall_slam", 0.15)] },
    ],
  }),
];

export const registry = { abilities, statuses, synergies, zoneEffects: [] };

/** `setup`, but with casters. `shift` rotates who plays. */
export function setupCasters(
  mode: Mode,
  seed: string,
  rulesetId?: RulesetId,
  map?: MapDefinition,
  shift = 0,
): { config: MatchConfig; content: MatchContent } {
  const { config, content } = setup(mode, seed, rulesetId, map);
  const lineup = config.fighters.map((entry, i) => ({ ...entry, fighterId: casters[(i + shift) % casters.length]!.id }));
  return { config: { ...config, fighters: lineup }, content: { ...content, ...registry, roster: casters } };
}

/** Hand a body of a staged scene some abilities, fully charged. */
export function arm(state: MatchState, body: Body, ...ids: (string | AbilityDef)[]): void {
  state.registry = registry;
  for (const id of ids) {
    const def = typeof id === "string" ? abilities.find((candidate) => candidate.id === id)! : id;
    body.abilities.push({ ability: def, charge: def.trigger.kind === "charged" ? def.trigger.chargeTicks : 0, uses: 0 });
    if (def.trigger.kind === "passive") body.traits = [...body.traits, ...def.modifiers];
  }
}
