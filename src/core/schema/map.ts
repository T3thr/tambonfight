import { z } from "zod";
import {
  countSchema,
  idSchema,
  pointSchema,
  positiveSchema,
  tagSchema,
  thaiSchema,
  tickSchema,
  zoneTagSchema,
} from "./common";

/** World units with the arena centred on (0, 0): +x right, +y down the screen. */
const shapeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("circle"), x: z.number(), y: z.number(), radius: positiveSchema }),
  z
    .strictObject({
      kind: z.literal("capsule"),
      x1: z.number(),
      y1: z.number(),
      x2: z.number(),
      y2: z.number(),
      radius: positiveSchema,
    })
    .refine((s) => s.x1 !== s.x2 || s.y1 !== s.y2, "capsule ends coincide: use a circle"),
  z
    .strictObject({
      kind: z.literal("aabb"),
      x: z.number(),
      y: z.number(),
      halfW: positiveSchema,
      halfH: positiveSchema,
      cornerRadius: z.number().min(0),
    })
    .refine((s) => s.cornerRadius <= Math.min(s.halfW, s.halfH), "cornerRadius must fit inside the box"),
]);

const hazardSchema = z
  .strictObject({
    id: idSchema,
    shape: shapeSchema,
    /** How far the shape moves, at constant speed, over the active stage. */
    travel: pointSchema,
    /** The first warning starts at a seeded tick between these two, both included. */
    startTick: z.tuple([tickSchema, tickSchema]),
    /** The telegraph. A full second is the least a viewer needs to read the floor marking. */
    warningTicks: z.int().min(60),
    activeTicks: countSchema,
    recoveryTicks: countSchema,
    repeats: countSchema,
    damage: z.int().min(0),
    /** Pushes along `travel`, or away from the centre when the hazard stands still. */
    impulse: z.number().min(0),
    immuneTags: z.array(tagSchema),
  })
  .refine((h) => h.startTick[0] <= h.startTick[1], { error: "earliest start is after the latest", path: ["startTick"] });

export const mapSchema = z
  .strictObject({
    id: idSchema,
    nameTh: thaiSchema,
    /** mirror_x swaps left and right, mirror_y swaps top and bottom, point turns the map half a turn. */
    symmetry: z.enum(["mirror_x", "mirror_y", "point"]),
    /** Bounded so that a typo cannot hang the validator's flood fill. */
    arena: z.strictObject({ width: positiveSchema.max(40), height: positiveSchema.max(40) }),
    /** Slots 2k and 2k + 1 are each other's image: even slots are one side, odd slots the other. */
    spawns: z.array(pointSchema).min(2),
    /** Layer 1. */
    obstacles: z.array(z.strictObject({ id: idSchema, shape: shapeSchema, blocksLos: z.boolean() })),
    /** Layer 2. */
    zones: z.array(z.strictObject({ id: idSchema, tag: zoneTagSchema, shape: shapeSchema })),
    /** Layer 3. */
    destructibles: z.array(
      z.strictObject({ id: idSchema, shape: shapeSchema, hp: countSchema, restitution: z.number().min(0).max(1) }),
    ),
    /** Layer 4. */
    hazards: z.array(hazardSchema),
  })
  .refine(
    (map) => {
      const ids = [...map.obstacles, ...map.zones, ...map.destructibles, ...map.hazards].map((item) => item.id);
      return new Set(ids).size === ids.length;
    },
    "every obstacle, zone, destructible and hazard needs its own id",
  );

export type Shape = z.infer<typeof shapeSchema>;
export type HazardDef = z.infer<typeof hazardSchema>;
export type MapDefinition = z.infer<typeof mapSchema>;
