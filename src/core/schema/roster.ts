import { z } from "zod";
import { countSchema, damageRangeSchema, idSchema, positiveSchema, tagSchema, thaiSchema } from "./common";

/** Maps are validated against this bound, so a new fighter can never invalidate an existing map. */
export const MAX_FIGHTER_RADIUS = 0.6;

/** Everything the physics kernel needs to put a fighter or a summon in the arena. Units: world units and seconds. */
export const combatantSchema = z.strictObject({
  /** Below 0.0875 the four sub-steps allowed per tick would no longer cover the global speed cap. */
  radius: z.number().min(0.1).max(MAX_FIGHTER_RADIUS),
  /** 1 is an average fighter. */
  mass: z.number().min(0.1).max(10),
  restitution: z.number().min(0).max(1),
  cruiseSpeed: positiveSchema,
  maxHp: countSchema,
  contactDamage: damageRangeSchema,
  contactCooldownTicks: countSchema,
});

export const rosterEntrySchema = z
  .strictObject({
    id: idSchema,
    nameTh: thaiSchema,
    tags: z
      .array(tagSchema)
      .refine((tags) => tags.filter((tag) => tag.startsWith("species.")).length === 1, "needs exactly one species tag")
      .refine((tags) => !tags.some((tag) => /^(status|zone)\./.test(tag)), "status and zone tags are granted in play"),
    stats: combatantSchema,
    abilities: z.array(idSchema).refine((ids) => new Set(ids).size === ids.length, "lists an ability twice"),
    /** The ability whose charge the HUD shows. null for a fighter without one. */
    primaryActiveId: idSchema.nullable(),
  })
  .refine((entry) => entry.primaryActiveId === null || entry.abilities.includes(entry.primaryActiveId), {
    error: "must be one of the fighter's abilities",
    path: ["primaryActiveId"],
  });

export type Combatant = z.infer<typeof combatantSchema>;
export type RosterEntry = z.infer<typeof rosterEntrySchema>;
