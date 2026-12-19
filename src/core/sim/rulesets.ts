import chaosTiktok from "../../data/rulesets/chaos_tiktok.json";
import standardBalanced from "../../data/rulesets/standard_balanced.json";
import { rulesetSchema, type RulesetConfig } from "../schema/ruleset";

const PRESETS = { standard_balanced: standardBalanced, chaos_tiktok: chaosTiktok };

export function loadRuleset(id: keyof typeof PRESETS): RulesetConfig {
  return rulesetSchema.parse(PRESETS[id]);
}
