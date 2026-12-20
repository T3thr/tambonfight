import type { Registry } from "../core/gas/registry";
import { hasTag } from "../core/gas/tags";
import type { AbilityDef } from "../core/schema/gas";
import type { RosterEntry } from "../core/schema/roster";

/** What the VS card says about a fighter in three words: what it is, where it is from, and what it does to the other side. */
export interface Badges {
  species: { tag: string; label: string };
  home: string | null;
  counter: string | null;
}

/** Thai words for the tags a badge can show. A tag that is not here is not shown. */
const TAG_LABELS: Record<string, string> = {
  "species.animal": "สัตว์",
  "species.human": "คน",
  "faction.temple": "วัด",
  "faction.street": "ซอย",
  "faction.zoo": "สวนสัตว์",
  "faction.law": "ด่าน",
  "faction.village": "หมู่บ้าน",
  "faction.park": "สวน",
  "faction.scifi": "ไซไฟ",
  "trait.pack": "ฝูง",
};

type Rule = (ability: AbilityDef, registry: Registry) => string | null;

/** The first rule a fighter's abilities meet names its counter. All of it is read from the data. */
const COUNTER_RULES: Rule[] = [
  ({ effects }) => (effects.some(({ kind }) => kind === "purge") ? "ล้างบัฟ" : null),
  ({ effects, tags }) => (effects.some(({ kind }) => kind === "summon") && hasTag(tags, "trait.protector") ? "บังกระสุน" : null),
  ({ modifiers }) => {
    const bonus = modifiers.find(({ bucket, stat, value, when }) => stat === "damage" && bucket === "mul" && value > 1 && when?.defenderTags?.length === 1);
    const label = bonus && TAG_LABELS[bonus.when!.defenderTags![0]!];
    return label ? `ข่ม${label}` : null;
  },
  ({ effects }, { statuses }) =>
    effects.some((effect) => effect.kind === "apply_status" && statuses.find(({ id }) => id === effect.statusId)?.deflectDegrees) ? "ทำเมา" : null,
  ({ effects }) => (effects.some(({ kind }) => kind === "summon") ? "เรียกพวก" : null),
  ({ delivery }) => (delivery.kind === "dash" ? "พุ่งชน" : null),
  ({ effects }, { statuses }) =>
    effects.some((effect) => effect.kind === "apply_status" && statuses.find(({ id }) => id === effect.statusId)?.onOverflow) ? "มีไม้ตาย" : null,
];

export function badgesOf(fighter: RosterEntry, registry: Registry): Badges {
  const species = fighter.tags.find((tag) => tag.startsWith("species."))!;
  const home = fighter.tags.find((tag) => tag.startsWith("faction.") && TAG_LABELS[tag]);
  const abilities = fighter.abilities.map((id) => registry.abilities.find((ability) => ability.id === id)!);
  let counter: string | null = null;
  for (const rule of COUNTER_RULES) {
    counter = abilities.map((ability) => rule(ability, registry)).find((label) => label !== null) ?? null;
    if (counter) break;
  }
  return { species: { tag: species, label: TAG_LABELS[species] ?? species }, home: home ? TAG_LABELS[home]! : null, counter };
}
