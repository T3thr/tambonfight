/** Usage: npm run validate:data [-- directory]. Exits 1 if any entry fails, or if a dataset is empty. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { prettifyError, type ZodType } from "zod";
import { registryIssues } from "../src/core/gas/registry";
import { abilitySchema, statusSchema, synergySchema, zoneEffectSchema } from "../src/core/schema/gas";
import { rosterEntrySchema } from "../src/core/schema/roster";
import { rulesetSchema } from "../src/core/schema/ruleset";
import { puppetSchema } from "../src/data/puppets/index";
import { dataDirectory } from "./data-directory";

/** The locked launch roster: docs/01. */
const SPECIES_SPLIT = { "species.animal": 4, "species.human": 4 };

const directory = dataDirectory("src/data");
const issues: string[] = [];

const readJson = (path: string): unknown => JSON.parse(readFileSync(join(directory, path), "utf8"));

/** One entry per file of a folder. The file is named after the entry, so it can be found by id. */
function folder(name: string): [string, unknown][] {
  const files = readdirSync(join(directory, name)).filter((file) => file.endsWith(".json"));
  return files.toSorted((a, b) => a.localeCompare(b)).map((file) => [`${name}/${file}`, readJson(`${name}/${file}`)]);
}

/** A file holding a list of entries. */
function list(file: string): [string, unknown][] {
  const entries = readJson(file);
  if (!Array.isArray(entries)) throw new TypeError(`${file} must hold a list`);
  return entries.map((entry, i) => [`${file}[${i}]`, entry]);
}

/** Parse a dataset and report every bad entry in it. Returns the good ones. */
function check<T extends { id: string }>(name: string, schema: ZodType<T>, read: () => [string, unknown][]): T[] {
  const before = issues.length;
  const valid: T[] = [];
  try {
    const entries = read();
    if (entries.length === 0) issues.push(`${name}: nothing to check`);
    for (const [where, entry] of entries) {
      const { data, error, success } = schema.safeParse(entry);
      if (success) valid.push(data);
      else issues.push(`${where}: ${prettifyError(error)}`);
      if (success && where.endsWith(".json") && !where.endsWith(`/${data.id}.json`)) {
        issues.push(`${where}: holds ${data.id}, so it must be named ${data.id}.json`);
      }
    }
  } catch (error) {
    issues.push(`${name}: ${String(error)}`);
  }
  console.log(`${issues.length > before ? "FAIL" : "PASS"} ${name} (${valid.length})`);
  return valid;
}

check("rulesets", rulesetSchema, () => folder("rulesets"));
const roster = check("roster", rosterEntrySchema, () => folder("roster"));
const puppets = check("puppets", puppetSchema, () => folder("puppets"));
const registry = {
  abilities: check("abilities", abilitySchema, () => list("abilities.json")),
  statuses: check("statuses", statusSchema, () => list("statuses.json")),
  synergies: check("synergies", synergySchema, () => list("synergies.json")),
  zoneEffects: check("zone effects", zoneEffectSchema, () => list("zone_effects.json")),
};

// An entry that failed to parse would also show up as a missing reference, which is noise.
if (issues.length === 0) issues.push(...registryIssues(registry, roster));
for (const [species, wanted] of Object.entries(SPECIES_SPLIT)) {
  const count = roster.filter(({ tags }) => tags.includes(species)).length;
  if (count !== wanted) issues.push(`roster: needs exactly ${wanted} ${species}, has ${count}`);
}

for (const { id } of puppets) if (!roster.some((entry) => entry.id === id)) issues.push(`puppets/${id}.json: no such fighter in roster/`);

for (const issue of issues) console.log(`     ${issue}`);
console.log(issues.length > 0 ? `${issues.length} problems in ${directory}` : `All data in ${directory} is valid`);
if (issues.length > 0) process.exitCode = 1;
