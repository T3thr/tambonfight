import { describe, expect, it } from "vitest";
import { resolveDamage, rollDamage } from "../src/core/gas/damage";
import { registryIssues } from "../src/core/gas/registry";
import { chargeRate, diminish, factor } from "../src/core/gas/stats";
import { applyStatus, freshControl, purge, tickStatuses } from "../src/core/gas/status";
import { planSummons, promote, type Summoned } from "../src/core/gas/summons";
import { synergyModifiers } from "../src/core/gas/synergy";
import { hasTag, matchesTag } from "../src/core/gas/tags";
import { chooseTarget, type Candidate } from "../src/core/gas/targeting";
import type { Unit } from "../src/core/gas/types";
import { createRng } from "../src/core/math/random";
import { length } from "../src/core/math/vec2";
import { zoneEffectSchema, type Modifier, type StatusDef } from "../src/core/schema/gas";
import { senseFields } from "../src/core/sim/fields";
import { applyKnockback } from "../src/core/sim/impact";
import { createMatch, runMatch, spawnBody } from "../src/core/sim/match";
import { startDash } from "../src/core/sim/movement";
import { launchProjectile } from "../src/core/sim/projectiles";
import { loadRuleset } from "../src/core/sim/rulesets";
import { pickEnemy } from "../src/core/sim/targeting";
import type { Body, MatchState, SimulationEvent } from "../src/core/sim/types";
import { abilities, ability, arm, casters, give, on, registry, setupCasters, status, statuses, synergies } from "./fixtures/gas";
import { box, obstacle, ofType, place, play, scene } from "./fixtures/scene";

const NEVER = 1e9;
const rules = loadRuleset("standard_balanced");
const chaos = loadRuleset("chaos_tiktok");
const statusOf = (id: string) => statuses.find((entry) => entry.id === id)!;

function unit(change: Partial<Unit> = {}): Unit {
  return { tags: [], zones: [], statuses: [], control: freshControl(), traits: [], allyHpShare: 1, ...change };
}
const apply = (target: Unit, def: StatusDef, stacks = 1, sourceId = 1, ruleset = rules) =>
  applyStatus(target, { def, stacks, sourceId }, ruleset);
const wait = (target: Unit, ticks: number, ruleset = rules) => {
  for (let i = 0; i < ticks; i++) tickStatuses(target, ruleset);
};
const held = (target: Unit) => target.statuses.map(({ def, stacks, ticksLeft }) => [def.id, stacks, ticksLeft]);
const modifier = (stat: Modifier["stat"], bucket: "add" | "mul", value: number, when?: Modifier["when"]): Modifier => ({
  stat,
  bucket,
  value,
  ...(when && { when }),
});

/** Nobody but a swimmer is quick in it. */
const mud = zoneEffectSchema.parse({
  id: "mud",
  zoneTag: "zone.water",
  modifiers: [{ stat: "speed", bucket: "mul", value: 0.8, when: { excludeTags: ["trait.water"] } }],
});

/* ─── Pure layer ───────────────────────────────────────────── */

describe("tag matching", () => {
  it("covers nested tags at a dot, never a longer word and never upward", () => {
    expect(matchesTag("trait.weapon.shotgun", "trait.weapon")).toBe(true);
    expect(matchesTag("trait.weapon", "trait.weapon")).toBe(true);
    expect(matchesTag("trait.weaponry", "trait.weapon")).toBe(false);
    expect(matchesTag("trait.weapon", "trait.weapon.shotgun")).toBe(false);
    expect(hasTag(["species.human", "trait.weapon.shotgun"], "trait")).toBe(true);
  });
});

describe("damage", () => {
  it("adds bonuses up, then multiplies, then subtracts armor with diminishing returns", () => {
    const attacker = unit({
      tags: ["species.animal"],
      traits: [
        modifier("damage", "add", 0.2),
        modifier("damage", "add", 0.3),
        modifier("damage", "mul", 2, { defenderTags: ["trait.weapon"] }),
        modifier("damage", "mul", 100, { defenderTags: ["trait.weaponry"] }),
      ],
    });
    const plain = unit();
    const armed = unit({ tags: ["trait.weapon.shotgun"], traits: [modifier("armor", "add", 100)] });
    expect(resolveDamage(10, attacker, plain, null)).toBe(15);
    expect(resolveDamage(10, attacker, armed, null)).toBe(15); // 10 x 1.5 x 2, halved by 100 armor
    expect(resolveDamage(10, null, armed, null)).toBe(5);
  });

  it("is never less than 1 for a hit that hurts, nor more than 0 for one that does not", () => {
    const wall = unit({ traits: [modifier("armor", "add", 1e6)] });
    expect([resolveDamage(1, null, wall, null), resolveDamage(0, null, wall, null)]).toEqual([1, 0]);
  });

  it("counts an ability's own modifiers for that ability only", () => {
    const slam = ability("slam", { effects: [give("slowed")], modifiers: [modifier("damage", "mul", 3)] });
    expect([resolveDamage(10, unit(), unit(), slam), resolveDamage(10, unit(), unit(), null)]).toEqual([30, 10]);
  });

  it("raises a roll after five unlucky ones, never past the top of the range", () => {
    const rolls = (luck: number[]) =>
      Array.from({ length: 200 }, (_, i) => rollDamage({ rng: createRng(`${i}`), luck: [...luck] }, { min: 10, max: 20 }));
    const [plain, unlucky, short] = [rolls([1, 1, 1, 1, 1]), rolls([0, 0, 0, 0, 0]), rolls([0, 0, 0, 0])];
    expect(unlucky).toEqual(plain.map((roll) => Math.min(20, Math.round(roll * 1.1))));
    expect(short).toEqual(plain);
  });
});

describe("stats", () => {
  it("turn ratings into shares that never reach 100%", () => {
    expect([diminish(-50), diminish(0), diminish(100), diminish(300)]).toEqual([0, 0, 0.5, 0.75]);
    expect(diminish(1e9)).toBeLessThan(1);
  });

  it("respond to the zone, statuses and hurt teammates of whoever holds the modifier", () => {
    const traits = [
      modifier("speed", "add", 0.1, { zoneTags: ["zone.alley"] }),
      modifier("speed", "add", 0.2, { requiredStatuses: ["status.buff"] }),
      modifier("speed", "add", 0.4, { allyBelowHpRatio: 0.4 }),
    ];
    expect(factor(unit({ traits }), "speed")).toBe(1);
    expect(factor(unit({ traits, zones: [{ tag: "zone.alley" }] }), "speed")).toBeCloseTo(1.1, 12);
    expect(factor(unit({ traits, allyHpShare: 0.39 }), "speed")).toBeCloseTo(1.4, 12);
    const buffed = unit({ traits });
    apply(buffed, statusOf("stance"));
    expect(factor(buffed, "speed")).toBeCloseTo(1.2, 12);
  });

  it("leave out a holder with an excluded tag, whether innate, nested or granted in play", () => {
    const traits = [modifier("speed", "mul", 0.5, { excludeTags: ["trait.water", "status.buff"] })];
    expect(factor(unit({ traits, tags: ["trait.watery"] }), "speed")).toBe(0.5);
    expect(factor(unit({ traits, tags: ["trait.water.deep"] }), "speed")).toBe(1);
    const buffed = unit({ traits });
    apply(buffed, statusOf("stance"));
    expect(factor(buffed, "speed")).toBe(1);
  });

  it("charge faster with cdr and slower while dampened", () => {
    const dampened = unit();
    apply(dampened, statusOf("dampened"));
    expect(chargeRate(unit({ traits: [modifier("cdr", "add", 100)] }))).toBe(2);
    expect(chargeRate(dampened)).toBeCloseTo(0.7, 12);
  });
});

describe("stacking policies", () => {
  it("RefreshDuration restarts the timer and keeps the higher stack count", () => {
    const target = unit();
    const def = status("wet", ["status.debuff"], { maxStacks: 3 });
    apply(target, def, 3);
    wait(target, 50);
    apply(target, def, 1);
    expect(held(target)).toEqual([["wet", 3, 120]]);
  });

  it("AdditiveIntensity adds stacks up to the limit, and the effect grows with them", () => {
    const target = unit();
    apply(target, statusOf("rage"), 2);
    expect(factor(target, "bounce_impulse")).toBeCloseTo(1.2, 12);
    apply(target, statusOf("rage"), 4);
    expect(held(target)).toEqual([["rage", 5, 300]]);
  });

  it("IndependentInstances run out one by one, and the oldest makes room at the limit", () => {
    const target = unit();
    for (let i = 0; i < 4; i++) {
      apply(target, statusOf("bleeding"));
      wait(target, 10);
    }
    expect(held(target).map(([, , ticksLeft]) => ticksLeft)).toEqual([90, 100, 110]);
    wait(target, 95);
    expect(target.statuses).toHaveLength(2);
  });

  it("Override replaces what was there, even with something weaker", () => {
    const target = unit();
    const def = status("form", ["status.buff"], { stackingPolicy: "Override", maxStacks: 3 });
    apply(target, def, 3, 1);
    apply(target, def, 1, 2);
    expect(target.statuses).toEqual([{ def, stacks: 1, ticksLeft: 120, sourceId: 2 }]);
  });

  it("report an overflow once the stacks are full, sooner when the ruleset scales the gain", () => {
    for (const [ruleset, hits] of [[rules, 4], [chaos, 3]] as const) {
      const target = unit();
      const outcomes = Array.from({ length: hits }, () => apply(target, statusOf("merit"), 1, 1, ruleset).overflow?.abilityId);
      expect(outcomes).toEqual([...Array(hits - 1).fill(undefined), "barrage"]);
      expect(target.statuses).toEqual([]);
    }
  });
});

describe("purge", () => {
  it("strips every match, but only from a target that carries the required tags", () => {
    const target = unit();
    for (const id of ["rage", "hasted", "slowed"]) apply(target, statusOf(id));
    expect(purge(target, ["status.buff"], ["status.intoxicated"])).toBe(0);
    apply(target, statusOf("drunk"));
    expect(purge(target, ["status.buff"], ["status.intoxicated"])).toBe(2);
    expect(held(target).map(([id]) => id)).toEqual(["slowed", "drunk"]);
  });
});

describe("hard CC", () => {
  const stun = statusOf("stunned");
  const land = (target: Unit, ruleset = rules) => {
    const { applied } = apply(target, stun, 1, 1, ruleset);
    return applied ? target.statuses.find(({ def }) => def === stun)!.ticksLeft : null;
  };

  it.each([
    [rules, [60, 30, 15], 90],
    [chaos, [60, 45, 30], 48],
  ])("shrinks on repeat, then gives immunity, then starts over (%#)", (ruleset, durations, immuneTicks) => {
    const target = unit();
    for (const duration of durations) {
      expect(land(target, ruleset)).toBe(duration);
      wait(target, duration, ruleset);
      expect(target.statuses).toEqual([]);
    }
    expect(land(target, ruleset)).toBeNull();
    wait(target, immuneTicks - 1, ruleset);
    expect(land(target, ruleset)).toBeNull();
    wait(target, 1, ruleset);
    expect(land(target, ruleset)).toBe(60);
  });

  it("counts different kinds together, and forgets them 300 ticks after the last one ends", () => {
    const target = unit();
    land(target);
    apply(target, statusOf("rooted"));
    expect(held(target)).toEqual([["stunned", 1, 60], ["rooted", 1, 60]]); // 120 halved
    wait(target, 60 + 299);
    expect(target.control.hardCount).toBe(2);
    wait(target, 1);
    expect(land(target)).toBe(60);
  });

  it("never cuts short what is running, and is refused past the last tier while it runs", () => {
    const target = unit();
    expect([land(target), land(target), land(target), land(target)]).toEqual([60, 60, 60, null]);
  });

  it("is shortened by tenacity, though not below what a viewer can see", () => {
    expect(land(unit({ traits: [modifier("tenacity", "add", 100)] }))).toBe(30);
    expect(land(unit({ traits: [modifier("tenacity", "add", 1e6)] }))).toBe(12);
  });
});

describe("taunt", () => {
  const taunt = statusOf("taunted"); // asks for 400 ticks

  it("lasts 150 ticks at most, ignores every taunt meanwhile and for 240 ticks after, whoever casts it", () => {
    const target = unit();
    expect(apply(target, taunt, 1, 7).applied).toBe(true);
    expect(held(target)).toEqual([["taunted", 1, 150]]);
    wait(target, 100);
    expect(apply(target, taunt, 1, 8).applied).toBe(false);
    expect(target.statuses[0]).toMatchObject({ ticksLeft: 50, sourceId: 7 });
    wait(target, 50);
    expect(target.statuses).toEqual([]);
    wait(target, 239);
    expect(apply(target, taunt, 1, 8).applied).toBe(false);
    wait(target, 1);
    expect(apply(target, taunt, 1, 8).applied).toBe(true);
  });

  it("starts the cooldown when it is purged, even in the tick it landed", () => {
    const target = unit();
    apply(target, taunt);
    purge(target, ["status.cc.soft"], []);
    expect(apply(target, taunt).applied).toBe(false);
    wait(target, 239);
    expect(apply(target, taunt).applied).toBe(false);
    wait(target, 1);
    expect(apply(target, taunt).applied).toBe(true);
  });

  it("uses up no diminishing returns and works through hard CC immunity", () => {
    const target = unit();
    target.control.immuneTicks = 50;
    expect(apply(target, taunt).applied).toBe(true);
    expect(target.control.hardCount).toBe(0);
  });
});

describe("target choice", () => {
  const candidate = (entityId: number, distance: number, change: Partial<Candidate> = {}): Candidate => ({
    entityId,
    distance,
    tags: [],
    hpShare: 1,
    isSummon: false,
    ...change,
  });
  const all = [
    candidate(1, 1, { isSummon: true }),
    candidate(2, 3),
    candidate(3, 3, { hpShare: 0.5 }),
    candidate(4, 2, { hpShare: 0.9 }),
    candidate(5, 6, { tags: ["trait.protector"], isSummon: true }),
    candidate(6, 9),
  ];
  const order = (tauntedBy: number | null) => {
    const left = [...all];
    const picks: number[] = [];
    let pick = chooseTarget(left, tauntedBy, () => true);
    while (pick) {
      picks.push(pick.entityId);
      left.splice(left.indexOf(pick), 1);
      pick = chooseTarget(left, tauntedBy, () => true);
    }
    return picks;
  };

  it("goes taunter, protector, nearest fighter, most hurt, then summon", () => {
    expect(order(null)).toEqual([5, 4, 3, 2, 6, 1]);
    expect(order(6)).toEqual([6, 5, 4, 3, 2, 1]);
  });

  it("skips what it cannot see, and holds its fire for a taunter it sees out of reach", () => {
    const near = ({ distance }: Candidate) => distance < 5;
    expect(chooseTarget(all, null, ({ entityId }) => entityId !== 5)!.entityId).toBe(4);
    expect(chooseTarget(all, 6, () => true, near)).toBeNull();
    expect(chooseTarget(all, 6, ({ entityId }) => entityId !== 6, near)!.entityId).toBe(4);
  });
});

describe("summon caps", () => {
  const summon = (entityId: number, ownerId: number, abilityId: string, decoy = false): Summoned => ({
    entityId,
    ownerId,
    teamId: 0,
    summon: { abilityId, ticksLeft: 10, decoy, rank: 0 },
  });
  const order = { ownerId: 1, teamId: 0, abilityId: "pack", count: 3, maxAlive: 3 };
  const plan = (alive: Summoned[], change: object = {}) => {
    const { spawn, merge } = planSummons(alive, { ...order, ...change }, rules.summons);
    return [spawn, merge.map((unit) => unit.entityId)];
  };

  it("apply per ability, per owner and per team, and turn the rest of the cast into promotions", () => {
    expect(plan([])).toEqual([3, []]);
    expect(plan([summon(10, 1, "pack")], { maxAlive: 2 })).toEqual([1, [10]]);
    expect(plan([summon(10, 1, "pack"), summon(11, 1, "guards")])).toEqual([1, [10]]);
    const allies = [10, 11, 12, 13, 14].map((id) => summon(id, id < 13 ? 2 : 3, "pack"));
    expect(plan(allies.slice(0, 4))).toEqual([1, [10, 11, 12, 13]]);
    expect(plan(allies)).toEqual([0, [10, 11, 12, 13, 14]]);
  });

  it("do not count decoys, fighters or the other team", () => {
    const fighter: Summoned = { entityId: 1, ownerId: 1, teamId: 0, summon: null };
    const enemy = { ...summon(20, 9, "pack"), teamId: 1 };
    expect(plan([fighter, enemy, summon(10, 1, "vanish", true), summon(11, 1, "vanish", true)])).toEqual([3, []]);
  });

  it("limit how far one summon can be promoted", () => {
    const pup = { ...summon(10, 1, "pack"), hp: 1, stats: { maxHp: 20 }, traits: [] };
    for (let i = 0; i < 5; i++) promote(pup, 400);
    expect(pup).toMatchObject({ hp: 20, summon: { ticksLeft: 400, rank: 3 } });
    expect(factor(unit(pup), "damage")).toBeCloseTo(1.3, 12);
  });
});

describe("synergies", () => {
  const draft = (...counts: number[]) => counts.map((n) => ({ id: `fighter_${n}`, tags: ["faction.street.racer"] }));
  const value = (entries: ReturnType<typeof draft>) => synergyModifiers(synergies, entries).map((entry) => entry.value);

  it("give the highest step reached by different fighters", () => {
    expect(value(draft(1))).toEqual([]);
    expect(value(draft(1, 1, 1))).toEqual([]);
    expect(value(draft(1, 2, 3))).toEqual([0.08]);
    expect(value(draft(1, 2, 3, 4, 5))).toEqual([0.18, 0.15]);
  });

  it("reach everyone on the team, and only that team", () => {
    const { config, content } = setupCasters("3v3", "synergy");
    const ids = ["dodger", "summoner", "warden", "hammerer", "gunner", "polluter"];
    config.fighters.forEach((entry, i) => (entry.fighterId = ids[i]!));
    const { bodies } = createMatch(config, content);
    expect(bodies.map((body) => factor(body, "speed"))).toEqual([1.08, 1, 1.08, 1, 1.08, 1]);
  });
});

describe("registry", () => {
  it("accepts the fixtures and names every id that is repeated or leads nowhere", () => {
    expect(registryIssues(registry, casters)).toEqual([]);
    const broken = {
      abilities: [ability("a", { effects: [give("ghost")] }), ability("a", { effects: [give("slowed")] })],
      statuses: [statusOf("slowed"), statusOf("merit")],
      synergies,
      zoneEffects: [mud, mud],
    };
    expect(registryIssues(broken, [{ ...casters[0]!, abilities: ["nope"] }])).toEqual([
      "a is defined twice",
      "mud is defined twice",
      "summoner has an unknown ability nope",
      "a applies an unknown status ghost",
      "merit overflows into barrage, which is not an overflow ability",
    ]);
    const { config, content } = setupCasters("1v1", "broken");
    expect(() => createMatch(config, { ...content, statuses: [] })).toThrow(/Broken match data/);
  });

  it("is part of the tick 0 fingerprint, down to which optional field is set", () => {
    const hashWith = (change: object) => {
      const { config, content } = setupCasters("1v1", "fingerprint");
      const extra = { ...statusOf("slowed"), id: "extra", ...change };
      return createMatch(config, { ...content, statuses: [...statuses, extra] }).checksums[0]!.hash;
    };
    const hashes = [{}, { isTaunt: true }, { consumeOnHit: true }, { deflectDegrees: 5 }, { deflectDegrees: 6 }].map(hashWith);
    expect(new Set(hashes).size).toBe(hashes.length);
  });
});

/* ─── In the arena ─────────────────────────────────────────── */

type Scene = [MatchState, ...Body[]];

/** Bodies parked at the given spots, out of contact and with flat contact damage. */
function stage(spots: [number, number][], options: Parameters<typeof scene>[0] = {}): Scene {
  const state = scene({ teams: spots.map((_, i) => i % 2), ...options });
  state.registry = registry;
  state.bodies.forEach((body, i) => {
    body.stats = { ...body.stats, maxHp: 1000, contactDamage: { min: 10, max: 10 } };
    body.hp = 1000;
    place(body, { x: spots[i]![0], y: spots[i]![1] }, { x: 0, y: 0 }).immobileTicks = NEVER;
  });
  return [state, ...state.bodies];
}

const casts = (events: SimulationEvent[]) => ofType(events, "ABILITY_CAST").map((event) => event.abilityId);
const applied = (events: SimulationEvent[], statusId: string) =>
  ofType(events, "STATUS_APPLIED").filter((event) => event.statusId === statusId);
const hits = (events: SimulationEvent[], cause: string) =>
  ofType(events, "DAMAGE").filter((event) => event.cause === cause);
const afflict = (body: Body, id: string, sourceId = 99) => applyStatus(body, { def: statusOf(id), stacks: 1, sourceId }, rules);

describe("casting", () => {
  it("holds a full charge until somebody is in reach, then shows the telegraph before it strikes", () => {
    const [state, caster, target] = stage([[0, 0], [8, 0]]);
    arm(state, caster!, "hammer");
    expect(casts(play(state, 100))).toEqual([]);
    place(target!, { x: 2, y: 0 }, { x: 0, y: 0 }).immobileTicks = NEVER;
    const start = state.tick + 1;
    const events = play(state, 20);
    expect(ofType(events, "ABILITY_TELEGRAPH")).toMatchObject([{ tick: start, abilityId: "hammer", ticks: 12, cinematic: false }]);
    expect(ofType(events, "ABILITY_CAST")).toMatchObject([{ tick: start + 12, aim: { x: 1, y: 0 } }]);
    expect(hits(events, "ability")).toMatchObject([{ tick: start + 12, entityId: target!.entityId, sourceId: caster!.entityId }]);
    expect(target!.velocity.x).toBeGreaterThan(0);
  });

  it("recharges at one per tick", () => {
    const [state, caster] = stage([[0, 0], [8, 0]]);
    arm(state, caster!, "nine_lives");
    expect(ofType(play(state, 320), "ABILITY_CAST").map((event) => event.tick)).toEqual([1, 151, 301]);
  });

  it("does not let whoever was drafted first strike first", () => {
    const [state, a, b] = stage([[0, 0], [1.5, 0]]);
    const bash = ability("bash", { delivery: { kind: "burst", radius: 2, arcDegrees: 360 }, effects: [give("stunned")] });
    arm(state, a!, bash);
    arm(state, b!, bash);
    expect(applied(play(state, 1), "stunned").map((event) => event.entityId)).toEqual([b!.entityId, a!.entityId]);
  });

  it("freezes a telegraph while its caster is stunned", () => {
    const [state, caster] = stage([[0, 0], [2, 0]]);
    arm(state, caster!, "hammer");
    play(state, 6);
    afflict(caster!, "stunned");
    expect(ofType(play(state, 100), "ABILITY_CAST")[0]!.tick).toBe(1 + 12 + 59);
  });

  it("turns full stacks into a telegraphed ultimate", () => {
    const [state, caster, target] = stage([[0, 0], [2, 0]]);
    target!.stats = { ...target!.stats, mass: 10 };
    arm(state, caster!, "hammer");
    const events = play(state, 400, () => casts(state.events).includes("barrage"));
    expect(casts(events).filter((id) => id === "hammer")).toHaveLength(4);
    const telegraph = ofType(events, "ABILITY_TELEGRAPH").find((event) => event.abilityId === "barrage")!;
    expect(telegraph).toMatchObject({ ticks: 45, cinematic: true });
    expect(state.tick).toBe(telegraph.tick + 45);
    expect(state.projectiles).toHaveLength(8);
  });

  it("answers every kind of event", () => {
    const kinds = ["hit", "damaged", "wall_bounce", "wall_slam", "pinball_bounce", "dispel", "dodge", "ally_fall", "zone_enter"];
    const listeners = kinds.map((kind) => ability(`hears_${kind}`, { trigger: on(`on_${kind}`), effects: [give("hasted", "self")] }));
    const strip = ability("strip", {
      delivery: { kind: "burst", radius: 3, arcDegrees: 360 },
      effects: [{ kind: "purge", matchTags: ["status.buff"], requireTargetTags: [], bonusDamagePerPurged: 0 }],
    });
    const { config, content } = setupCasters("3v3", "listen", "chaos_tiktok");
    const owned = [...listeners.map((entry) => entry.id), "strip", "shotgun", "nine_lives"];
    const roster = content.roster.map((entry) => ({ ...entry, abilities: owned, primaryActiveId: null }));
    const heard = new Set<string>();
    for (const seed of ["a", "b", "c"]) {
      const run = runMatch({ ...config, seed }, { ...content, roster, abilities: [...abilities, ...listeners, strip] });
      for (const id of casts(run.events)) heard.add(id);
    }
    expect([...heard].sort()).toEqual([...owned].sort());
  });

  it("does not let two reactions set each other off for ever", () => {
    const [state, a, b] = stage([[0, 0], [1.005, 0]]);
    const thorns = ability("thorns", {
      trigger: on("on_damaged"),
      effects: [{ kind: "damage", amount: { min: 3, max: 3 } }],
    });
    arm(state, a!, thorns);
    arm(state, b!, thorns);
    place(a!, { x: 0, y: 0 }, { x: 3, y: 0 });
    const events = play(state, 5);
    expect(hits(events, "contact")).toHaveLength(2);
    expect(hits(events, "ability").map((event) => event.amount)).toEqual([3, 3]);
  });
});

describe("a burst of pellets", () => {
  it("hurts with each one but stuns once, at the first tier", () => {
    const [state, shooter, target] = stage([[0, 0], [2, 0]]);
    arm(state, shooter!, "shotgun");
    const events = play(state, 40);
    expect(hits(events, "projectile")).toHaveLength(5);
    expect(applied(events, "stunned")).toHaveLength(1);
    expect(target!.control.hardCount).toBe(1);
    expect(state.castHits).toEqual([]);
  });

  it("is avoided whole by a single dodge", () => {
    const [state, shooter, target] = stage([[0, 0], [2, 0]]);
    arm(state, shooter!, "shotgun");
    target!.guard = { charges: 2, ticksLeft: 100 };
    const events = play(state, 40);
    expect(ofType(events, "PROJECTILE_HIT")).toHaveLength(5);
    expect(ofType(events, "DODGE")).toHaveLength(1);
    expect(target).toMatchObject({ hp: 1000, knockback: null, statuses: [], guard: { charges: 1 } });
  });

  it("rewards its caster once, even if a target it already hit dodges the rest", () => {
    const [state, shooter, first, , second] = stage([[0, 0], [2, 0], [-8, -8], [0, 4]]);
    const volley = ability("volley", {
      delivery: { kind: "projectiles", count: 1, spreadDegrees: 0, speed: 18, radius: 0.1, lifetimeTicks: 40 },
      effects: [{ kind: "damage", amount: { min: 2, max: 2 } }, give("rage", "self")],
    });
    const cast = { castId: 1, ability: volley, casterId: shooter!.entityId, ownerId: shooter!.entityId, teamId: 0 };
    // One pellet after another: two at the first target, then one at the second.
    const shots = [[0.5, 0, 1, 0], [-1, 0, 1, 0], [0, -2, 0, 1]] as const;
    for (const [x, y, dx, dy] of shots) {
      const velocity = { x: dx * 18, y: dy * 18 };
      const shot = { position: { x, y }, velocity, radius: 0.1, damage: 2, impulse: 0, ticksLeft: 60, cast };
      launchProjectile(state, { ownerId: cast.ownerId, teamId: 0, ...shot });
    }
    const events = play(state, 60, () => first!.hp < 1000);
    first!.guard = { charges: 1, ticksLeft: 100 };
    events.push(...play(state, 60));

    const order = events.filter(({ type }) => type === "DODGE" || type === "DAMAGE" || type === "STATUS_APPLIED");
    expect(order).toMatchObject([
      { type: "STATUS_APPLIED", entityId: shooter!.entityId, statusId: "rage" },
      { type: "DAMAGE", entityId: first!.entityId },
      { type: "DODGE", entityId: first!.entityId },
      { type: "DAMAGE", entityId: second!.entityId },
    ]);
    expect(state.castHits).toEqual([]);
  });

  it("slams harder into a wall when the ability says so", () => {
    const slam = (armed: boolean) => {
      const [state, shooter, target] = stage([[5, 0], [7.5, 0]]);
      const shot = abilities.find((entry) => entry.id === "shotgun")!;
      arm(state, shooter!, armed ? shot : { ...shot, modifiers: [] });
      target!.stats = { ...target!.stats, mass: 1, cruiseSpeed: 3.5 };
      return ofType(play(state, 60), "WALL_SLAM")[0]!;
    };
    const [plain, strong] = [slam(false), slam(true)];
    expect(strong.speed).toBe(plain.speed);
    const force = 10 * ((plain.speed - 5) / 3);
    expect([plain.damage, strong.damage]).toEqual([Math.floor(force), Math.floor(force * 1.5)]);
  });
});

describe("guard", () => {
  it("is not spent on the ring, a slam or pinball", () => {
    const [state, owner, enemy, friend] = stage([[8, 0], [-8, -8], [6.9, 0]]);
    state.ruleset = { ...rules, ring: { startTick: 0, shrinkTicks: 1, endRadius: 0, pulseTicks: 30, pulseDamage: 4 } };
    owner!.guard = { charges: 1, ticksLeft: 500 };
    const shove = (body: Body) => applyKnockback(body, { x: 10 * body.stats.mass, y: 0 }, enemy!.entityId);
    shove(friend!);
    const events = play(state, 60);
    const causes = ofType(events, "DAMAGE").filter((event) => event.entityId === owner!.entityId).map((event) => event.cause);
    expect(new Set(causes)).toEqual(new Set(["ring", "pinball", "wall_slam"]));
    expect(ofType(events, "DODGE")).toEqual([]);
    expect(owner!.guard).toMatchObject({ charges: 1 });
  });

  it("negates one hit and arms a counter that is used up by the next", () => {
    const [state, dodger, attacker] = stage([[0, 0], [1.005, 0]]);
    arm(state, dodger!, "counter");
    dodger!.guard = { charges: 1, ticksLeft: 500 };
    const bump = () => {
      place(dodger!, { x: 0, y: 0 }, { x: 0, y: 0 }).immobileTicks = NEVER;
      place(attacker!, { x: 1.005, y: 0 }, { x: -3.5, y: 0 });
      const events = play(state, 30);
      return { dodges: ofType(events, "DODGE").length, casts: casts(events), dealt: hits(events, "contact") };
    };
    const first = bump();
    expect(first).toMatchObject({ dodges: 1, casts: ["counter"] });
    expect(first.dealt).toMatchObject([{ entityId: attacker!.entityId, amount: 10 }]);
    expect(dodger!.hp).toBe(1000);
    const blows = [bump(), bump()].map(({ dealt }) => dealt.find((event) => event.entityId === attacker!.entityId)!.amount);
    expect(blows).toEqual([20, 10]);
    expect(dodger!.hp).toBeLessThan(1000);
  });

  it("is not spent on the touch of a body that deals no damage", () => {
    const [state, owner, decoy] = stage([[0, 0], [1.005, 0]]);
    decoy!.stats = { ...decoy!.stats, contactDamage: { min: 0, max: 0 } };
    owner!.guard = { charges: 1, ticksLeft: 500 };
    place(decoy!, { x: 1.005, y: 0 }, { x: -3.5, y: 0 });
    const events = play(state, 10);
    expect(ofType(events, "BODY_COLLISION")).toHaveLength(1);
    expect(ofType(events, "DODGE")).toEqual([]);
    expect(owner!.guard).not.toBeNull();
  });

  it("is not spent on a cast whose effects all pass its holder by, but is on one that would take", () => {
    const tease = (tags: string[]) => {
      const [state, teaser, dodger] = stage([[0, 0], [3, 0]]);
      arm(state, teaser!, "tease");
      arm(state, dodger!, "counter");
      dodger!.tags = tags;
      dodger!.guard = { charges: 1, ticksLeft: 500 };
      const events = play(state, 5);
      expect(applied(events, "taunted")).toEqual([]);
      return { dodges: ofType(events, "DODGE").length, casts: casts(events), charges: dodger!.guard?.charges };
    };
    expect(tease(["species.animal"])).toEqual({ dodges: 0, casts: ["tease"], charges: 1 });
    expect(tease(["species.human"])).toEqual({ dodges: 1, casts: ["tease", "counter"], charges: undefined });
  });

  it("runs out", () => {
    const [state, dodger] = stage([[0, 0], [8, 0]]);
    arm(state, dodger!, "nine_lives");
    play(state, 100);
    dodger!.abilities = [];
    expect(dodger!.guard).toEqual({ charges: 1, ticksLeft: 81 });
    play(state, 81);
    expect(dodger!.guard).toBeNull();
  });
});

describe("a deployed zone", () => {
  it("affects whoever comes in once per visit, not on every tick inside", () => {
    const [state, warden, visitor] = stage([[0, 0], [1, 1]]);
    arm(state, warden!, "checkpoint");
    const events = play(state, 100);
    expect(applied(events, "rooted")).toHaveLength(1);
    expect(visitor!.control.hardCount).toBe(1);
    const move = (x: number) => (place(visitor!, { x, y: 1 }, { x: 0, y: 0 }).immobileTicks = NEVER);
    move(6);
    expect(applied(play(state, 5), "rooted")).toEqual([]);
    move(1);
    expect(applied(play(state, 5), "rooted")).toHaveLength(1);
  });

  it("strips and punishes a drunk, and leaves the buffs of a sober one", () => {
    for (const drunk of [true, false]) {
      const [state, warden, visitor] = stage([[0, 0], [1, 1]]);
      arm(state, warden!, "checkpoint");
      for (const id of ["hasted", "rage", ...(drunk ? ["drunk"] : [])]) afflict(visitor!, id);
      const events = play(state, 25);
      expect(ofType(events, "PURGE").map((event) => event.count)).toEqual(drunk ? [2] : []);
      expect(hits(events, "ability").map((event) => event.amount)).toEqual(drunk ? [12] : []);
      expect(visitor!.statuses.some(({ def }) => def.tags.includes("status.buff"))).toBe(!drunk);
    }
  });

  it("is larger where a modifier says so", () => {
    const radiusAt = (zones: object[]) => {
      const [state, warden] = stage([[0, 0], [8, 8]], { layers: { zones } as never });
      play(state, 1);
      arm(state, warden!, "checkpoint");
      play(state, 25);
      return state.fields[0]!.collider.r;
    };
    expect([radiusAt([]), radiusAt([{ id: "pond", tag: "zone.water", shape: box(0, 0, 2, 2) }])]).toEqual([1.4, 1.75]);
  });
});

describe("a taunt in play", () => {
  it("decides the target while the taunter is in sight", () => {
    const wall = { obstacles: [obstacle("wall", box(-3, 0, 0.1, 2))] };
    const [state, , near, , far] = stage([[0, 0], [0, 3], [0, 9], [6, 0], [0, 8], [-6, 0]]);
    const [walled] = stage([[0, 0], [0, 3], [0, 9], [6, 0], [0, 8], [-6, 0]], { layers: wall });
    const targetOf = (from: MatchState, tauntedBy: number | null) => {
      const body = from.bodies[0]!;
      body.statuses = [];
      body.control.tauntCooldown = 0;
      if (tauntedBy !== null) afflict(body, "taunted", tauntedBy);
      return pickEnemy(from, body)!.entityId;
    };
    expect(targetOf(state, null)).toBe(near!.entityId);
    expect(targetOf(state, far!.entityId)).toBe(far!.entityId);
    expect(targetOf(walled, 6)).toBe(near!.entityId);
    expect(targetOf(state, 6)).toBe(6);
  });

  it("lands only on those with the right tags, and costs them no diminishing returns", () => {
    const [state, protector, human, , animal] = stage([[0, 0], [2, 0], [0, 9], [0, 3]]);
    animal!.tags = ["species.animal"];
    arm(state, protector!, "tease");
    const events = play(state, 1);
    expect(applied(events, "taunted").map((event) => event.entityId)).toEqual([human!.entityId]);
    expect(human).toMatchObject({ control: { hardCount: 0 }, statuses: [{ sourceId: protector!.entityId, ticksLeft: 150 }] });
  });
});

describe("summons in play", () => {
  it("appear in clear space around the caster, and a cast at the cap promotes them", () => {
    const [state, caster] = stage([[-9.4, -9.4], [8, 8]]);
    arm(state, caster!, "pack");
    const spawned = ofType(play(state, 1), "SPAWN");
    expect(spawned).toHaveLength(3);
    for (const { at } of spawned) expect(Math.max(Math.abs(at.x), Math.abs(at.y))).toBeLessThanOrEqual(9.7);
    const pups = state.bodies.filter((body) => body.summon);
    pups.forEach((pup) => (pup.hp = 5));
    const events = play(state, 150);
    expect(ofType(events, "SPAWN")).toEqual([]);
    expect(ofType(events, "PROMOTE").map((event) => event.rank)).toEqual([1, 1, 1]);
    expect(pups.map((pup) => [pup.hp, pup.summon!.ticksLeft])).toEqual([[20, 400], [20, 400], [20, 400]]);
  });

  it("leave when their time is up, which is not a knockout", () => {
    const [state, caster] = stage([[0, 0], [8, 8]]);
    arm(state, caster!, "pack");
    play(state, 1);
    caster!.abilities = [];
    const events = play(state, 400);
    expect(ofType(events, "EXPIRE")).toHaveLength(3);
    expect(ofType(events, "KO")).toEqual([]);
    expect(state.bodies).toHaveLength(2);
  });
});

describe("blink", () => {
  const strip = { id: "strip", tag: "zone.road", shape: box(0, 0, 1, 10) };

  /** A hurt caster at (-6, 2), or at its image, with an enemy close by. */
  function escape(signs: [number, number], chirality: 1 | -1): { state: MatchState; events: SimulationEvent[]; caster: Body } {
    const at = (x: number, y: number): [number, number] => [x * signs[0], y * signs[1]];
    const [state, caster, enemy] = stage([at(-6, 2), at(-7.5, 3)], { layers: { zones: [strip] } });
    caster!.chirality = chirality;
    enemy!.chirality = chirality;
    arm(state, caster!, "vanish");
    caster!.hp = 350;
    return { state, caster: caster!, events: play(state, 1) };
  }

  it.each([
    ["mirror_x", [-1, 1], -1],
    ["mirror_y", [1, -1], -1],
    ["point", [-1, -1], 1],
  ] as [string, [number, number], 1 | -1][])("lands on the exact image of the spot on a %s map", (_, signs, chirality) => {
    const [original] = ofType(escape([1, 1], 1).events, "BLINK");
    const [image] = ofType(escape(signs, chirality).events, "BLINK");
    expect(length(original!.to.x - original!.from.x, original!.to.y - original!.from.y)).toBeCloseTo(6, 12);
    expect(image!.to).toEqual({ x: original!.to.x * signs[0], y: original!.to.y * signs[1] });
  });

  it("crosses nothing on the way, leaves a decoy behind and works once per match", () => {
    const [state, caster] = stage([[-3, 0], [-5, 0]], {
      layers: { zones: [strip], obstacles: [obstacle("wall", box(0, 0, 0.2, 9.9))] },
    });
    arm(state, caster!, "vanish");
    caster!.hp = 350;
    const events = play(state, 1);
    const { from, to } = ofType(events, "BLINK")[0]!;
    expect(from).toEqual({ x: -3, y: 0 });
    expect(to.x).toBeGreaterThan(1);
    expect(ofType(events, "ZONE_ENTER").filter((event) => event.entityId === caster!.entityId)).toEqual([]);
    expect(ofType(events, "WALL_BOUNCE").filter((event) => event.entityId === caster!.entityId)).toEqual([]);
    expect(state.bodies.find((body) => body.summon?.decoy)).toMatchObject({ ownerId: caster!.entityId });

    caster!.hp = 1000;
    play(state, 10);
    caster!.hp = 100;
    expect(casts(play(state, 10))).toEqual([]);
  });

  it("stays in the arena, though there is room beyond its walls", () => {
    for (const [x, y] of [[8, 0], [-8, 0], [0, 8], [0, -8]] as const) {
      const [state, caster, enemy] = stage([[x, y], [x * 0.7, y * 0.7]]);
      arm(state, caster!, "vanish");
      caster!.hp = 350;
      const { to } = ofType(play(state, 1), "BLINK")[0]!;
      expect(Math.max(Math.abs(to.x), Math.abs(to.y))).toBeLessThan(9.5);
      expect(length(to.x - enemy!.position.x, to.y - enemy!.position.y)).toBeGreaterThan(5);
    }
  });

  it("waits for the threshold, and its decoy takes no summon slot", () => {
    const [state, caster] = stage([[0, 0], [8, 8]]);
    arm(state, caster!, "vanish", "pack");
    caster!.hp = 351;
    expect(casts(play(state, 1))).toEqual(["pack"]);
    caster!.hp = 350;
    expect(casts(play(state, 1))).toEqual(["vanish"]);
    expect(state.bodies.filter((body) => body.summon).map((body) => body.summon!.decoy)).toEqual([false, false, false, true]);
    state.bodies = state.bodies.filter((body) => !body.summon || body.summon.decoy);
    caster!.abilities[1]!.charge = 150;
    expect(ofType(play(state, 1), "SPAWN")).toHaveLength(3);
  });
});

describe("a slipstream", () => {
  it("is laid for as long as the dash lasts and speeds up teammates only", () => {
    const [state, runner, enemy, friend] = stage([[-6, 0], [6, 0], [-4, 2]]);
    place(runner!, { x: -6, y: 0 }, { x: 3.5, y: 0 });
    place(friend!, { x: -4, y: 2 }, { x: 0, y: -3.5 });
    arm(state, runner!, "cut_in", "slipstream");
    const events = play(state, 40);
    expect(casts(events)).toEqual(["cut_in", "slipstream"]);
    expect(state.fields.length).toBeGreaterThan(3);
    expect(applied(events, "hasted").length).toBeGreaterThan(0);
    expect(new Set(applied(events, "hasted").map((event) => event.entityId))).toEqual(new Set([friend!.entityId]));

    play(state, 200, () => runner!.dash === null);
    play(state, 1);
    expect(runner!.trail).toBeNull();
    expect(enemy!.statuses).toEqual([]);
    play(state, 90);
    expect(state.fields).toEqual([]);
  });

  it("catches a teammate who crossed a node between two ticks", () => {
    const [state, runner, , friend] = stage([[-6, 0], [8, 8], [5, 0]]);
    const cast = { castId: 1, ability: abilities.find((entry) => entry.id === "slipstream")!, casterId: 1, ownerId: 1, teamId: 0 };
    const collider = { x: 0, y: 0, ux: 1, uy: 0, hw: 0, hh: 0, r: 0.1 };
    state.fields = [{ entityId: 50, cast, collider, damage: 0, ticksLeft: 10, inside: [] }];
    friend!.path = [{ x: 4, y: 0 }, { x: -5, y: 0 }, friend!.position];
    senseFields(state);
    expect(friend!.statuses.map(({ def }) => def.id)).toEqual(["hasted"]);
    expect(runner!.statuses).toEqual([]);
  });
});

describe("leaving a wall", () => {
  /** The exit of a body that meets the right wall head-on at y = 5. */
  function exit(prepare: (body: Body, state: MatchState) => void): { x: number; y: number } {
    const [state, body] = stage([[9.45, 5], [-8, -8]]);
    place(body!, { x: 9.45, y: 5 }, { x: 3.5, y: 0 });
    body!.idleSince = NEVER; // no hunting
    prepare(body!, state);
    expect(ofType(play(state, 1), "WALL_BOUNCE").length).toBeGreaterThan(0);
    return body!.heading;
  }
  const closeRing = (state: MatchState) =>
    (state.ruleset = { ...rules, ring: { ...rules.ring, startTick: 0, shrinkTicks: 1, endRadius: 4 } });

  it("bends 45% toward the centre outside the ring", () => {
    expect(exit(() => {})).toEqual({ x: -1, y: 0 });
    const bent = exit((_, state) => closeRing(state));
    const reach = Math.hypot(9.5, 5);
    const [x, y] = [-0.55 - (0.45 * 9.5) / reach, (-0.45 * 5) / reach];
    expect(bent.x).toBeCloseTo(x / Math.hypot(x, y), 9);
    expect(bent.y).toBeCloseTo(y / Math.hypot(x, y), 9);
  });

  it("leaves a dashing or shoved body alone", () => {
    for (const push of [
      (body: Body) => startDash(body, { x: 1, y: 0 }, 9, 60),
      (body: Body) => applyKnockback(body, { x: 5, y: 0 }, null),
    ]) {
      expect(
        exit((body, state) => {
          closeRing(state);
          push(body);
        }),
      ).toEqual({ x: -1, y: 0 });
    }
  });

  it("goes up to 25 degrees astray while drunk, to a seeded side", () => {
    const angles = Array.from({ length: 80 }, (_, i) => {
      const heading = exit((body) => {
        afflict(body, "drunk");
        body.rng.state = i * 7919;
      });
      expect(heading.x).toBeLessThan(0);
      return (Math.atan2(heading.y, -heading.x) * 180) / Math.PI;
    });
    expect(Math.max(...angles)).toBeGreaterThan(18);
    expect(Math.min(...angles)).toBeLessThan(-18);
    expect(Math.max(...angles.map(Math.abs))).toBeLessThan(25.2);
  });

  it("spoils the aim of a drunk by the same amount", () => {
    const aims = Array.from({ length: 40 }, (_, i) => {
      const [state, shooter] = stage([[0, 0], [4, 0]]);
      arm(state, shooter!, "shotgun");
      afflict(shooter!, "drunk");
      shooter!.rng.state = i * 7919;
      return ofType(play(state, 20), "ABILITY_CAST")[0]!.aim;
    });
    expect(Math.min(...aims.map((aim) => aim.x))).toBeGreaterThan(Math.cos((25.2 * Math.PI) / 180));
    expect(new Set(aims.map((aim) => aim.y)).size).toBeGreaterThan(20);
  });
});

describe("a zone effect", () => {
  const zones = [{ id: "pond", tag: "zone.water.deep", shape: box(0, 0, 4, 4) }];

  it("holds for every unit in the zone except the excluded, and ends on the way out", () => {
    const [state, wader, frog] = stage([[0, 0], [2, 2]], { layers: { zones } });
    state.registry = { ...registry, zoneEffects: [mud] };
    const { entityId: ownerId, stats } = wader!;
    const enter = (tags: string[], x: number) =>
      spawnBody(state, { ownerId, teamId: 0, chirality: 1, tags, stats, position: { x, y: 0 }, heading: { x: 1, y: 0 } });
    const [summon, swimmer, dry] = [enter([], -3), enter(["trait.water"], 3), enter([], 8)];
    play(state, 2);
    expect([summon, swimmer, dry].map((body) => body.speedFactor)).toEqual([0.8, 1, 1]);
    // Drafted before the rule was swapped in, so these two never got it.
    expect([wader, frog].map((body) => body!.speedFactor)).toEqual([1, 1]);
    place(summon, { x: -8, y: 0 }, { x: 0, y: 0 });
    play(state, 2);
    expect(summon.speedFactor).toBe(1);
  });

  it("comes with the match content, and is part of its fingerprint", () => {
    const { config, content } = setupCasters("1v1", "terrain");
    const [plain, muddy] = [content, { ...content, zoneEffects: [mud] }].map((data) => createMatch(config, data));
    expect(muddy!.bodies.every(({ traits }) => traits.at(-1)?.value === 0.8)).toBe(true);
    expect(muddy!.checksums).not.toEqual(plain!.checksums);
  });
});

describe("stats in play", () => {
  it("change how fast a body cruises", () => {
    const cruise = (id: string) => {
      const [state, body] = stage([[-9, 5], [8, -8]]);
      place(body!, { x: -9, y: 5 }, { x: 3.5, y: 0 });
      afflict(body!, id);
      play(state, 100);
      return length(body!.velocity.x, body!.velocity.y);
    };
    expect(cruise("hasted")).toBeCloseTo(3.5 * 1.25, 2);
    expect(cruise("slowed")).toBeCloseTo(3.5 * 0.6, 2);
  });

  it("stop a rooted body from moving but not from casting", () => {
    const [state, body] = stage([[0, 5], [8, -8]]);
    place(body!, { x: 0, y: 5 }, { x: 3.5, y: 0 });
    arm(state, body!, "nine_lives");
    afflict(body!, "rooted");
    body!.immobileTicks = 120;
    expect(casts(play(state, 60))).toEqual(["nine_lives"]);
    expect(length(body!.velocity.x, body!.velocity.y)).toBeLessThan(0.1);
  });

  it("heal or hurt in whole points over time", () => {
    const [state, healer, victim] = stage([[0, 0], [8, 8]], { layers: { zones: [{ id: "pond", tag: "zone.water", shape: box(0, 0, 2, 2) }] } });
    arm(state, healer!, "manners");
    healer!.hp = 500;
    afflict(victim!, "bleeding");
    const events = play(state, 121);
    expect(healer!.hp).toBe(506); // 3 a second in water
    expect(victim!.hp).toBe(997); // 2 a second for 119 ticks
    expect(ofType(events, "HEAL").every((event) => event.amount === 1)).toBe(true);
    expect(hits(events, "status")).toHaveLength(3);
  });

  it("return part of the damage dealt, and throw others further", () => {
    const collide = (stacks: number) => {
      const [state, a, b] = stage([[0, 0], [1.005, 0]]);
      place(a!, { x: 0, y: 0 }, { x: 3.5, y: 0 });
      a!.hp = 500;
      if (stacks > 0) applyStatus(a!, { def: statusOf("rage"), stacks, sourceId: 1 }, rules);
      const events = play(state, 2);
      return { healed: ofType(events, "HEAL").map((event) => event.amount), thrown: b!.velocity.x, own: a!.velocity.x };
    };
    const [calm, furious] = [collide(0), collide(5)];
    expect([calm.healed, furious.healed]).toEqual([[], [3]]); // 50 lifesteal is a third of 10
    expect(furious.thrown).toBeGreaterThan(calm.thrown * 1.3);
    expect(furious.own).toBeCloseTo(calm.own, 9);
  });
});

/* ─── Events for the renderer ──────────────────────────────── */

describe("presentation events", () => {
  const expired = (events: SimulationEvent[]) => ofType(events, "STATUS_EXPIRED").map(({ entityId, statusId }) => [entityId, statusId]);

  it("credit a hit to its ability, and leave the field out when there was none", () => {
    const [state, shooter, target] = stage([[0, 0], [2, 0]]);
    arm(state, shooter!, "shotgun");
    const pellets = hits(play(state, 40), "projectile");
    expect(pellets).toHaveLength(5);
    expect(new Set(pellets.map((event) => event.abilityId))).toEqual(new Set(["shotgun"]));

    shooter!.abilities = [];
    place(shooter!, { x: 0, y: 0 }, { x: 0, y: 0 }).immobileTicks = NEVER;
    place(target!, { x: 1.005, y: 0 }, { x: -3.5, y: 0 });
    const [bump] = hits(play(state, 5), "contact");
    expect(bump).toBeDefined();
    expect(bump).not.toHaveProperty("abilityId");
  });

  it("credit the bonus damage of a purge to the ability that purged", () => {
    const [state, warden, visitor] = stage([[0, 0], [1, 1]]);
    arm(state, warden!, "checkpoint");
    for (const id of ["hasted", "drunk"]) afflict(visitor!, id);
    expect(hits(play(state, 25), "ability")).toMatchObject([{ amount: 6, abilityId: "checkpoint" }]);
  });

  it("announce each projectile where it starts, with the id it keeps", () => {
    const [state, shooter] = stage([[0, 0], [5, 0]]);
    arm(state, shooter!, "shotgun");
    const events = play(state, 40, () => state.projectiles.length > 0);
    const spawns = ofType(events, "PROJECTILE_SPAWN");
    expect(spawns.map((event) => event.projectileId)).toEqual(state.projectiles.map((shot) => shot.entityId));
    expect(spawns).toHaveLength(5);
    for (const [i, spawn] of spawns.entries()) {
      expect(spawn).toMatchObject({ ownerId: shooter!.entityId, teamId: 0, abilityId: "shotgun", at: { x: 0, y: 0 }, radius: 0.12 });
      expect(spawn.velocity).toEqual(state.projectiles[i]!.velocity);
    }

    const shot = { ownerId: 1, teamId: 0, position: { x: 0, y: 0 }, velocity: { x: 1, y: 0 }, radius: 0.1, damage: 1, impulse: 0, ticksLeft: 9 };
    launchProjectile(state, shot);
    expect(ofType(state.events, "PROJECTILE_SPAWN").at(-1)).toMatchObject({ abilityId: null });
  });

  it("announce a status that runs out on the tick it does, once for each instance", () => {
    const [state, body] = stage([[0, 0], [8, 0]]);
    afflict(body!, "stunned");
    applyStatus(body!, { def: statusOf("bleeding"), stacks: 2, sourceId: 99 }, rules);
    expect(expired(play(state, 59))).toEqual([]);
    expect(expired(play(state, 1))).toEqual([[body!.entityId, "stunned"]]);
    expect(expired(play(state, 59))).toEqual([]);
    expect(expired(play(state, 1))).toEqual([[body!.entityId, "bleeding"], [body!.entityId, "bleeding"]]);
    expect(expired(play(state, 60))).toEqual([]);
  });

  it("announce a status used up by a hit, but not one that was purged", () => {
    const [state, attacker] = stage([[0, 0], [1.005, 0]]);
    afflict(attacker!, "revenge");
    place(attacker!, { x: 0, y: 0 }, { x: 3.5, y: 0 });
    expect(expired(play(state, 5))).toEqual([[attacker!.entityId, "revenge"]]);

    const [other, warden, visitor] = stage([[0, 0], [1, 1]]);
    arm(other, warden!, "checkpoint");
    for (const id of ["hasted", "drunk"]) afflict(visitor!, id);
    const events = play(other, 25);
    expect(ofType(events, "PURGE")).toHaveLength(1);
    expect(expired(events)).toEqual([]);
  });

  it("announce a deployed zone when it appears and when it goes", () => {
    const [state, warden] = stage([[3, 1], [-8, -8]]);
    arm(state, warden!, "checkpoint");
    const events = play(state, 300);
    const [spawn, ...more] = ofType(events, "FIELD_SPAWN");
    const [expiry] = ofType(events, "FIELD_EXPIRE");
    const zone = { ownerId: warden!.entityId, teamId: 0, abilityId: "checkpoint", at: { x: 3, y: 1 }, radius: 1.4, kind: "zone" };
    expect(spawn).toMatchObject(zone);
    expect(expiry).toMatchObject({ ...zone, fieldId: spawn!.fieldId, tick: spawn!.tick + 240 });
    expect(new Set(more.map((event) => event.fieldId))).not.toContain(spawn!.fieldId);
  });

  it("announce every node of a trail, and each one's end", () => {
    const [state, runner] = stage([[-6, 0], [6, 0]]);
    place(runner!, { x: -6, y: 0 }, { x: 3.5, y: 0 });
    arm(state, runner!, "cut_in", "slipstream");
    const events = play(state, 60);
    runner!.abilities = [];
    events.push(...play(state, 200));
    const nodes = ofType(events, "FIELD_SPAWN");
    expect(nodes.length).toBeGreaterThan(3);
    expect(new Set(nodes.map(({ abilityId, kind }) => `${abilityId} ${kind}`))).toEqual(new Set(["slipstream trail"]));
    expect(ofType(events, "FIELD_EXPIRE").map((event) => event.fieldId)).toEqual(nodes.map((event) => event.fieldId));
  });
});
