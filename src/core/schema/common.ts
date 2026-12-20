import { z } from "zod";

/** ASCII only: ids double as file names and export names, where Thai text gets stripped. */
export const idSchema = z.string().regex(/^[a-z][a-z0-9_]*$/, "must be lowercase ASCII words joined by _");

/** Text players read. */
export const thaiSchema = z.string().regex(/[\u0E00-\u0E7F]/, "must be written in Thai");

const tag = (namespaces: string) =>
  z.string().regex(new RegExp(String.raw`^(${namespaces})(\.[a-z][a-z0-9_]*)+$`), `must be a dotted tag under ${namespaces}`);

export const tagSchema = tag("species|faction|trait|status|zone");
export const statusTagSchema = tag("status");
export const zoneTagSchema = tag("zone");

/** Whether `tag` is `rule` or nested below it: trait.weapon covers trait.weapon.shotgun, but never trait.weaponry. */
export function matchesTag(tag: string, rule: string): boolean {
  return tag === rule || tag.startsWith(`${rule}.`);
}

export const tickSchema = z.int().min(0);
export const countSchema = z.int().min(1);
export const positiveSchema = z.number().positive();

export const pointSchema = z.strictObject({ x: z.number(), y: z.number() });

export const damageRangeSchema = z
  .strictObject({ min: z.int().min(0), max: z.int().min(0) })
  .refine((range) => range.min <= range.max, "min must not exceed max");
