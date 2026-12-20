import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { expect, it } from "vitest";
import { loadGameContent } from "../src/data/index";

const CORE = "src/core";
/** Each layer may import itself and the ones before it. */
const LAYERS = ["math", "schema", "map", "gas", "sim"];

const sources = readdirSync(CORE, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".ts"))
  .map((name) => ({
    name,
    code: readFileSync(join(CORE, name), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""),
  }));

/** Every match of a pattern across src/core, as "file: match". */
const uses = (pattern: RegExp) =>
  sources.flatMap(({ name, code }) => [...code.matchAll(pattern)].map((match) => `${name}: ${match[0]}`));

it("finds the sources", () => {
  expect(new Set(sources.map(({ name }) => name.split("/")[0]))).toEqual(new Set(LAYERS));
});

it("does only arithmetic that every engine rounds the same way", () => {
  // An allowlist, because the rest of Math may differ in the last bit: hypot and pow (so ** too) as much as sin.
  expect(uses(/\bMath\b(?!\.(?:PI|abs|ceil|floor|imul|max|min|round|sign|sqrt)\b)(?:\.\w+)?|\*\*/g)).toEqual([]);
});

it("touches no clock, browser, process or locale", () => {
  const ambient = [
    "Date performance setTimeout setInterval requestAnimationFrame",
    "window document navigator localStorage sessionStorage indexedDB fetch",
    "globalThis process crypto Intl localeCompare toLocale\\w+",
  ];
  expect(uses(new RegExp(String.raw`\b(${ambient.join(" ").replaceAll(" ", "|")})\b`, "g"))).toEqual([]);
});

it("never names a fighter", () => {
  const roster =
    /temple_dog|bandit_cat|ufo_master|bouncy_hippo|checkpoint_cop|village_chief|alley_rider|canal_monitor/g;
  expect(uses(roster)).toEqual([]);
});

it("never compares anything with the id of shipped content", () => {
  const { abilities, maps, roster, statuses, synergies, zoneEffects } = loadGameContent();
  const ids = [abilities, maps, roster, statuses, synergies, zoneEffects].flatMap((entries) => entries.map(({ id }) => id));
  expect(uses(new RegExp(`["'\`](${ids.join("|")})["'\`]`, "g"))).toEqual([]);
});

it("imports only zod, its data files and its own or lower layers", () => {
  const upward = sources.flatMap(({ name, code }) => {
    const layer = LAYERS.indexOf(name.split("/")[0]!);
    return [...code.matchAll(/\b(?:from|import)\s*\(?\s*["']([^"']+)["']/g)]
      .map((match) => match[1]!)
      .filter((specifier) => {
        if (specifier === "zod") return false;
        const target = normalize(join(CORE, dirname(name), specifier));
        const allowed = ["src/data", ...LAYERS.slice(0, layer + 1).map((lower) => `${CORE}/${lower}`)];
        return !specifier.startsWith(".") || !allowed.some((folder) => target.startsWith(`${folder}/`));
      })
      .map((specifier) => `${name}: ${specifier}`);
  });
  expect(upward).toEqual([]);
});
