import { z } from "zod";
import { countSchema, idSchema, positiveSchema, thaiSchema, tickSchema } from "./common";

export const rulesetSchema = z
  .strictObject({
    id: idSchema,
    nameTh: thaiSchema,
    /** Hard stop. The ring normally ends a match first; this guarantees it for headless batches. */
    maxTicks: countSchema,
    /** Turns on map layers 3 and 4: destructible props and signature events. */
    dynamicHazards: z.boolean(),
    /** Scales wall-slam and pinball damage. */
    impactMultiplier: positiveSchema,
    stackGainMultiplier: positiveSchema,
    hardCc: z.strictObject({
      /** Duration share of the 1st, 2nd, 3rd... hard CC inside the window. Immunity follows the last one. */
      durationFactors: z
        .array(positiveSchema.max(1))
        .min(1)
        .refine((factors) => factors.every((f, i) => i === 0 || f <= factors[i - 1]!), "must never increase"),
      windowTicks: countSchema,
      immuneTicks: tickSchema,
    }),
    summons: z
      .strictObject({ maxPerOwner: countSchema, maxPerTeam: countSchema })
      .refine((caps) => caps.maxPerOwner <= caps.maxPerTeam, "an owner cannot hold more than its team"),
    ring: z.strictObject({
      startTick: tickSchema,
      shrinkTicks: countSchema,
      endRadius: z.number().min(0),
      /** Bodies outside take `pulseDamage` every `pulseTicks`, so hit points stay whole numbers on screen. */
      pulseTicks: countSchema,
      pulseDamage: countSchema,
    }),
  })
  .refine((rules) => rules.ring.startTick + rules.ring.shrinkTicks < rules.maxTicks, {
    error: "the ring must finish closing before maxTicks",
    path: ["ring"],
  });

export type RulesetConfig = z.infer<typeof rulesetSchema>;
