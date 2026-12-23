import { z } from "zod";
import templeDog from "./temple_dog.json";

/** What a puppet can be doing in the arena: the six sticker states, and the two only a jointed body can show. */
export const RIG_BEHAVIORS = ["idle", "walk", "turn", "charge", "hit", "skill", "win", "ko"] as const;
export type RigBehavior = (typeof RIG_BEHAVIORS)[number];

const point = z.tuple([z.number(), z.number()]);

/** `base + swing · sin(2π · (rate · clock + phase))`. The stride clock moves on by 1 for every hop of a walking fighter. */
const waveSchema = z.strictObject({
  base: z.number().default(0),
  swing: z.number().default(0),
  rate: z.number().min(0).default(0),
  phase: z.number().default(0),
  clock: z.enum(["time", "stride"]).default("time"),
});
export type Wave = z.infer<typeof waveSchema>;

/** How a joint leaves its resting place: a turn in degrees, clockwise, and a shift in canvas pixels. */
const motionSchema = z.strictObject({ turn: waveSchema.optional(), x: waveSchema.optional(), y: waveSchema.optional() });

const partSchema = z.strictObject({
  /** The pixel of the PNG that sits on the joint. */
  pivot: point,
  /** Canvas pixels per pixel of the PNG. */
  scale: z.number().positive(),
  /** Degrees, clockwise. */
  tilt: z.number().default(0),
  /** What a `front` piece draws again over whatever covers the part: outlines in pixels of the PNG, with or without an ink line along them. */
  front: z.strictObject({ outlines: z.array(z.array(point).min(3)).min(1), inked: z.boolean().default(false) }).optional(),
});
export type PuppetPart = z.infer<typeof partSchema>;

const jointSchema = z.strictObject({ id: z.string().min(1), parent: z.string().optional(), at: point });

/** Why the joints cannot be placed in one pass from first to last. */
function jointIssues(joints: readonly z.infer<typeof jointSchema>[]): string[] {
  const known = new Set<string>();
  const issues: string[] = [];
  for (const { id, parent } of joints) {
    if (known.has(id)) issues.push(`joint ${id} is listed twice`);
    if (parent !== undefined && !known.has(parent)) issues.push(`joint ${id} needs its parent ${parent} listed before it`);
    known.add(id);
  }
  return issues;
}

/**
 * A fighter cut into parts, laid out on the 512 canvas of docs/asset-pipeline.md §2. Each part is
 * `public/sprites/puppets/<id>/<part>.png`.
 */
export const puppetSchema = z
  .strictObject({
    id: z.string().min(1),
    parts: z.record(z.string().regex(/^[a-z][a-z0-9_]*$/), partSchema),
    /** Parents first. `at` is where the joint rests. */
    joints: z.array(jointSchema).min(1),
    /** From back to front. A piece without a part shows the face of the current behavior. */
    pieces: z.array(z.strictObject({ joint: z.string(), part: z.string().optional(), front: z.boolean().default(false) })).min(1),
    behaviors: z.record(z.enum(RIG_BEHAVIORS), z.strictObject({ face: z.string(), joints: z.record(z.string(), motionSchema) })),
  })
  .superRefine(({ behaviors, joints, parts, pieces }, context) => {
    const complain = (message: string) => context.addIssue({ code: "custom", message });
    jointIssues(joints).forEach(complain);
    const known = new Set(joints.map(({ id }) => id));
    const needPart = (where: string, part: string, front = false) => {
      const found = parts[part];
      if (!found) complain(`${where}: unknown part ${part}`);
      else if (front && !found.front) complain(`${where}: ${part} has no front`);
    };
    const faces = Object.values(behaviors).map(({ face }) => face);
    for (const { front, joint, part } of pieces) {
      if (!known.has(joint)) complain(`pieces: unknown joint ${joint}`);
      for (const name of part === undefined ? faces : [part]) needPart("pieces", name, front);
    }
    for (const [behavior, { face, joints: moved }] of Object.entries(behaviors)) {
      needPart(behavior, face);
      for (const joint of Object.keys(moved)) if (!known.has(joint)) complain(`${behavior}: unknown joint ${joint}`);
    }
  });
export type PuppetRig = z.infer<typeof puppetSchema>;

const PUPPETS = new Map([templeDog].map((entry) => puppetSchema.parse(entry)).map((rig) => [rig.id, rig]));

/** A fighter's puppet, or null for one that is drawn as a plain sticker. */
export const puppetOf = (fighterId: string): PuppetRig | null => PUPPETS.get(fighterId) ?? null;
