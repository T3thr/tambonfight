import { z } from "zod";
import {
  countSchema,
  damageRangeSchema,
  idSchema,
  positiveSchema,
  statusTagSchema,
  tagSchema,
  thaiSchema,
  tickSchema,
} from "./common";
import { combatantSchema } from "./roster";

/** A stat change that applies while every listed condition matches. */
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
    ]),
    /** Additive bonuses are summed first, then multiplicative ones are multiplied in. */
    bucket: z.enum(["add", "mul"]),
    value: z.number(),
    when: z
      .strictObject({
        attackerTags: z.array(tagSchema),
        defenderTags: z.array(tagSchema),
        sourceAbilityTags: z.array(tagSchema),
        zoneTags: z.array(tagSchema),
        requiredStatuses: z.array(statusTagSchema),
      })
      .partial()
      .optional(),
  })
  .refine((modifier) => modifier.bucket === "add" || modifier.value >= 0, "a multiplier must not be negative");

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
  /** Never cast: its modifiers are always on. */
  z.strictObject({ kind: z.literal("passive") }),
]);

/** How an ability reaches its targets. `effects` then apply to everyone it reaches. */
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
]);

const effectSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("damage"), amount: damageRangeSchema }),
  z.strictObject({ kind: z.literal("knockback"), impulse: positiveSchema }),
  z.strictObject({
    kind: z.literal("apply_status"),
    statusId: idSchema,
    stacks: countSchema,
    to: z.enum(["target", "self", "allies"]),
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
    count: countSchema,
    /** This ability's own cap. The ruleset's owner and team caps still apply on top. */
    maxAlive: countSchema,
    lifetimeTicks: countSchema,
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

export type StatusDef = z.infer<typeof statusSchema>;
export type AbilityDef = z.infer<typeof abilitySchema>;
