import { z } from "zod";
import { idSchema } from "./common";

/** Bounded because challenge links are user input: a huge value would overflow into a fighter with no heading. */
const aimSchema = z.number().min(-1).max(1);

export const matchConfigSchema = z
  .strictObject({
    seed: z.string().min(1).max(64),
    rulesetId: idSchema,
    mapId: idSchema,
    /** A fighter's place in this list fixes its entity id and random stream. Swapping sides never changes either. */
    fighters: z
      .array(
        z.strictObject({
          fighterId: idSchema,
          teamId: z.int().min(0),
          spawnSlot: z.int().min(0),
          /** Opening direction picked in the studio. Omitted: drawn from the seed. */
          launch: z
            .strictObject({ x: aimSchema, y: aimSchema })
            .refine((aim) => aim.x !== 0 || aim.y !== 0, "needs a direction")
            .optional(),
        }),
      )
      .min(2)
      .max(8),
  })
  .refine((match) => new Set(match.fighters.map((f) => f.spawnSlot)).size === match.fighters.length, {
    error: "two fighters share a spawn slot",
    path: ["fighters"],
  })
  .refine((match) => new Set(match.fighters.map((f) => f.teamId)).size >= 2, {
    error: "needs at least two teams",
    path: ["fighters"],
  });

export type MatchConfig = z.infer<typeof matchConfigSchema>;
