import { z } from "zod";
import {
  countSchema,
  damageRangeSchema,
  idSchema,
  matchesTag,
  positiveSchema,
  statusTagSchema,
  tagSchema,
  thaiSchema,
  tickSchema,
  zoneTagSchema,
} from "./common";
import { combatantSchema } from "./roster";

/**
 * A stat change that applies while every listed condition matches.
 *
 * `damage`, `speed`, `skill_charge`, `wall_slam`, `bounce_impulse` and `zone_radius` scale a value of 1.
 * `armor`, `cdr`, `lifesteal` and `tenacity` are ratings with diminishing returns. `regen` is hit points per second.
 */
const modifierSchema = z
  .strictObject({
    stat: z.enum([
      "damage",
      "speed",
      "armor",
      "cdr",
      "lifesteal",
      "tenacity",
      "regen",
      "skill_charge",
      "wall_slam",
      "bounce_impulse",
      "zone_radius",
    ]),
    /** Additive bonuses are summed first, then multiplicative ones are multiplied in. */
    bucket: z.enum(["add", "mul"]),
    value: z.number(),
    when: z
      .strictObject({
        /** Both sides of a hit, with the status and zone tags they carry at that moment. */
        attackerTags: z.array(tagSchema),
        defenderTags: z.array(tagSchema),
        sourceAbilityTags: z.array(tagSchema),
        /** Where the holder stands, what it is under, and how badly a nearby teammate is hurt. */
        zoneTags: z.array(tagSchema),
        requiredStatuses: z.array(statusTagSchema),
        /** The holder carries none of these, innate or granted in play. */
        excludeTags: z.array(tagSchema),
        allyBelowHpRatio: z.number().positive().max(1),
      })
      .partial()
      .optional(),
  })
  .refine((modifier) => modifier.bucket === "add" || modifier.value >= 0, "a multiplier must not be negative");

function isHardCc({ tags }: { tags: string[] }): boolean {
  return tags.some((tag) => matchesTag(tag, "status.cc.hard"));
}

export const statusSchema = z
  .strictObject({
    id: idSchema,
    nameTh: thaiSchema,
    tags: z.array(statusTagSchema).min(1),
    stackingPolicy: z.enum(["RefreshDuration", "AdditiveIntensity", "IndependentInstances", "Override"]),
    /** null lasts until consumed or purged. */
    durationTicks: countSchema.nullable(),
    maxStacks: countSchema,
    modifiers: z.array(modifierSchema),
    onOverflow: z
      .strictObject({
        consumeStacks: countSchema,
        abilityId: idSchema,
        telegraphTicks: tickSchema,
        cinematicBeat: z.boolean(),
      })
      .optional(),
    /** Forces the holder to target whoever applied it. The time limits are locked rules in src/core/gas. */
    isTaunt: z.boolean().optional(),
    /** Used up by the holder's next hit that lands. */
    consumeOnHit: z.boolean().optional(),
    /** Aims and wall bounces go astray by up to this much either way. */
    deflectDegrees: z.number().positive().max(90).optional(),
    blocksMovement: z.boolean().optional(),
    blocksCasting: z.boolean().optional(),
  })
  // Otherwise a status could stun outside diminishing returns, or use them up without doing anything.
  .refine((status) => isHardCc(status) === Boolean(status.blocksMovement || status.blocksCasting), {
    error: "hard CC, and only hard CC, blocks movement or casting",
    path: ["tags"],
  })
  .refine((status) => !status.isTaunt || status.tags.some((tag) => matchesTag(tag, "status.cc.soft")), {
    error: "a taunt is soft CC",
    path: ["isTaunt"],
  })
  .refine((status) => status.durationTicks !== null || !(status.isTaunt || isHardCc(status)), {
    error: "control must end by itself",
    path: ["durationTicks"],
  })
  .refine((status) => !status.onOverflow || status.stackingPolicy === "AdditiveIntensity", {
    error: "only AdditiveIntensity builds stacks that can overflow",
    path: ["onOverflow"],
  })
  .refine((status) => !status.onOverflow || status.onOverflow.consumeStacks <= status.maxStacks, {
    error: "cannot consume more stacks than maxStacks",
    path: ["onOverflow", "consumeStacks"],
  });

const triggerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("charged"), chargeTicks: countSchema }),
  z.strictObject({
    kind: z.literal("event"),
    on: z.enum([
      "on_hit",
      "on_damaged",
      "on_wall_bounce",
      "on_wall_slam",
      "on_pinball_bounce",
      "on_dispel",
      "on_dodge",
      "on_ally_fall",
      "on_zone_enter",
    ]),
  }),
  /** Cast only by a status that overflowed. */
  z.strictObject({ kind: z.literal("overflow") }),
  /** Cast as soon as the caster is down to this share of its hit points. */
  z.strictObject({ kind: z.literal("hp_threshold"), hpRatio: z.number().positive().max(1), maxUsesPerMatch: countSchema }),
  /** Never cast: its modifiers are always on. */
  z.strictObject({ kind: z.literal("passive") }),
]);

/** How an ability reaches others. A hostile effect lands on every enemy it reaches. */
const deliverySchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("self") }),
  z.strictObject({ kind: z.literal("burst"), radius: positiveSchema, arcDegrees: positiveSchema.max(360) }),
  z.strictObject({
    kind: z.literal("projectiles"),
    count: countSchema,
    spreadDegrees: z.number().min(0).max(360),
    speed: positiveSchema,
    radius: positiveSchema,
    lifetimeTicks: countSchema,
  }),
  z.strictObject({ kind: z.literal("dash"), speed: positiveSchema, durationTicks: countSchema }),
  z.strictObject({ kind: z.literal("zone"), radius: positiveSchema, durationTicks: countSchema }),
  /** Waits for the caster to dash, then drops a node at every interval until the dash ends. */
  z.strictObject({
    kind: z.literal("trail"),
    radius: positiveSchema,
    nodeIntervalTicks: countSchema,
    nodeLifetimeTicks: countSchema,
  }),
]);

const effectSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("damage"), amount: damageRangeSchema }),
  z.strictObject({ kind: z.literal("knockback"), impulse: positiveSchema }),
  z.strictObject({
    kind: z.literal("apply_status"),
    statusId: idSchema,
    stacks: countSchema,
    /**
     * target: each enemy reached. self: the caster, once per cast, and only if the cast hits when it is one
     * that can miss. allies: teammates in the burst, zone or trail, or every teammate for other deliveries.
     */
    to: z.enum(["target", "self", "allies"]),
    /** The recipient must carry all of these. */
    requireTargetTags: z.array(tagSchema).optional(),
  }),
  z.strictObject({
    kind: z.literal("purge"),
    matchTags: z.array(statusTagSchema).min(1),
    requireTargetTags: z.array(tagSchema),
    bonusDamagePerPurged: z.int().min(0),
  }),
  z.strictObject({
    kind: z.literal("summon"),
    unit: combatantSchema,
    /** Omitted: the same tags as the caster. Enemies go for a `trait.protector` first. */
    tags: z.array(tagSchema).optional(),
    count: countSchema,
    /** This ability's own cap. The ruleset's owner and team caps still apply on top. */
    maxAlive: countSchema,
    lifetimeTicks: countSchema,
  }),
  /** Negates the next hostile attacks. The ring, slams and pinball are not attacks. */
  z.strictObject({ kind: z.literal("grant_guard"), charges: countSchema, durationTicks: countSchema }),
  /** Leaves a decoy, which never counts toward summon caps, and moves the caster without crossing what lies between. */
  z.strictObject({
    kind: z.literal("blink_decoy"),
    unit: combatantSchema,
    lifetimeTicks: countSchema,
    /** Length of the jump. Shortened only when no spot that far is clear. */
    distance: positiveSchema,
    /** Free space to leave between the caster and any solid where it lands. */
    clearance: z.number().min(0),
  }),
]);

export const abilitySchema = z
  .strictObject({
    id: idSchema,
    nameTh: thaiSchema,
    tags: z.array(tagSchema),
    trigger: triggerSchema,
    telegraphTicks: tickSchema,
    delivery: deliverySchema,
    effects: z.array(effectSchema),
    modifiers: z.array(modifierSchema),
  })
  .refine((ability) => (ability.trigger.kind === "passive") === (ability.effects.length === 0), {
    error: "a passive has modifiers and no effects; anything that is cast needs at least one effect",
    path: ["effects"],
  });

/** A team bonus for drafting different fighters that share a tag. Only the highest step reached applies. */
export const synergySchema = z.strictObject({
  id: idSchema,
  nameTh: thaiSchema,
  tag: tagSchema,
  breakpoints: z
    .array(z.strictObject({ count: z.literal([2, 4, 6]), modifiers: z.array(modifierSchema).min(1) }))
    .min(1)
    .refine((steps) => steps.every((step, i) => i === 0 || step.count > steps[i - 1]!.count), "must ascend"),
});

/** A rule of the terrain: everyone standing in a zone with this tag holds the modifiers, on every map and team. */
export const zoneEffectSchema = z.strictObject({
  id: idSchema,
  zoneTag: zoneTagSchema,
  modifiers: z.array(modifierSchema).min(1),
});

export type Modifier = z.infer<typeof modifierSchema>;
export type Stat = Modifier["stat"];
export type SynergyDef = z.infer<typeof synergySchema>;
export type ZoneEffectDef = z.infer<typeof zoneEffectSchema>;
export type EffectDef = z.infer<typeof effectSchema>;
export type StatusDef = z.infer<typeof statusSchema>;
export type AbilityDef = z.infer<typeof abilitySchema>;
