import type { Registry } from "../core/gas/registry";
import { loadMap } from "../core/map/loader";
import { abilitySchema, statusSchema, synergySchema, zoneEffectSchema } from "../core/schema/gas";
import type { MapDefinition } from "../core/schema/map";
import { rosterEntrySchema, type RosterEntry } from "../core/schema/roster";
import type { RulesetConfig } from "../core/schema/ruleset";
import { loadRuleset } from "../core/sim/rulesets";
import abilities from "./abilities.json";
import soiAndMainroadDuel from "./maps/soi_and_mainroad_duel.json";
import soiAndMainroadSquad from "./maps/soi_and_mainroad_squad.json";
import templeFairCourtyardDuel from "./maps/temple_fair_courtyard_duel.json";
import trainingYard from "./maps/training_yard.json";
import zooLagoonDuel from "./maps/zoo_lagoon_duel.json";
import alleyRider from "./roster/alley_rider.json";
import banditCat from "./roster/bandit_cat.json";
import bouncyHippo from "./roster/bouncy_hippo.json";
import canalMonitor from "./roster/canal_monitor.json";
import checkpointCop from "./roster/checkpoint_cop.json";
import templeDog from "./roster/temple_dog.json";
import ufoMaster from "./roster/ufo_master.json";
import villageChief from "./roster/village_chief.json";
import statuses from "./statuses.json";
import synergies from "./synergies.json";
import zoneEffects from "./zone_effects.json";

export interface GameContent extends Registry {
  rulesets: RulesetConfig[];
  maps: MapDefinition[];
  /** In the order of docs/01. */
  roster: RosterEntry[];
}

/** Everything the game ships with, parsed. Add one ruleset and one map to it and it is a match's content. */
export function loadGameContent(): GameContent {
  const fighters = [templeDog, banditCat, ufoMaster, bouncyHippo, checkpointCop, villageChief, alleyRider, canalMonitor];
  const maps = [soiAndMainroadDuel, templeFairCourtyardDuel, zooLagoonDuel, soiAndMainroadSquad, trainingYard];
  return {
    rulesets: [loadRuleset("standard_balanced"), loadRuleset("chaos_tiktok")],
    maps: maps.map(loadMap),
    roster: fighters.map((entry) => rosterEntrySchema.parse(entry)),
    abilities: abilitySchema.array().parse(abilities),
    statuses: statusSchema.array().parse(statuses),
    synergies: synergySchema.array().parse(synergies),
    zoneEffects: zoneEffectSchema.array().parse(zoneEffects),
  };
}
