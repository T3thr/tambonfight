# 04 — Data-Driven GAS Battle System Spec

Designed from scratch as a clean, zero-hardcode **Gameplay Ability System (GAS)** for modern NvN auto-battlers.

## 1. Zero-Hardcode Tag & Interaction Matrix
All characters, skills, statuses, zones, and rulesets live in declarative JSON/TS schemas under `src/data/`. **The simulation engine never branches on character IDs.**

- **Semantic Tag Hierarchy:** Dot-namespaced strings for precise matching:
  - Species: `species.animal`, `species.human`
  - Faction/Theme: `faction.temple`, `faction.street`, `faction.law`, `faction.zoo`, `faction.village`, `faction.park`, `faction.scifi`
  - Combat Role / Trait: `trait.fast`, `trait.heavy`, `trait.pack`, `trait.amphibian`, `trait.projectile`, `trait.melee`, `trait.aoe`, plus the ten roster traits mapped below
  - Status Categories: `status.buff`, `status.debuff`, `status.cc.hard`, `status.cc.soft`, `status.intoxicated`, `status.rooted`, `status.stunned`, `status.shield`, `status.immune`
  - Zone Tags: `zone.alley`, `zone.temple`, `zone.water`, `zone.road`, `zone.arena_hazard`
- **Roster Trait Mapping (Director Ruling):** the shorthand tags in [01](./01-vision-and-roster.md) that had no namespace here are all traits:

  | Shorthand in 01 | Canonical tag | Fighter |
  | :--- | :--- | :--- |
  | `night` | `trait.night` | `bandit_cat` |
  | `trickster` | `trait.trickster` | `bandit_cat` |
  | `wealth` | `trait.wealth` | `ufo_master` |
  | `star` | `trait.star` | `bouncy_hippo` |
  | `water` | `trait.water` | `bouncy_hippo` |
  | `vehicle` | `trait.vehicle` | `alley_rider` |
  | `weapon` | `trait.weapon` | `village_chief` |
  | `shotgun` | `trait.weapon.shotgun` | `village_chief` |
  | `checkpoint` | `trait.checkpoint` | `checkpoint_cop` |
  | `toxin` | `trait.toxin` | `canal_monitor` |

  - Only dotted tags are valid data. The validator ([common.ts](../src/core/schema/common.ts)) rejects the colon forms used as shorthand in 01, such as `species:human`. `stack:merit` in 01 is not a tag at all: it means the status with id `merit`.
  - `trait.water` describes a fighter; `zone.water` is a place. Neither implies the other.
  - **Nested tags match by whole segments (locked):** a rule's tag matches itself and anything nested below it at a dot. `trait.weapon` matches `trait.weapon.shotgun`, never `trait.weaponry`. It does not work upward: `trait.weapon.shotgun` does not match a plain `trait.weapon`. Test `tag === rule || tag.startsWith(rule + ".")`, never a bare `startsWith(rule)`.
- **Counter / Bonus Rules:** Declarative modifier rules match `attackerTags`, `defenderTags`, `sourceAbilityTags`, `zoneTags`, and `requiredStatuses` (e.g., `temple_dog`: if `defender has faction.temple` → `damageMult *= 0.75`; `bandit_cat`: if `defender has species.human` → `damageMult *= 1.20`).
- **Team Synergy Breakpoints (2 / 4 / 6):** In NvN modes (2v2, 3v3, custom squads), matching distinct fighters sharing a synergy tag activates stepped team bonuses defined in `synergies.json` (e.g., `street (2): +8% speed`, `street (4): +18% speed & +15% wall-slam`).
- **Dispel / Purge API:** Any ability can execute `purge({ target, matchTags, requireTargetTags?, bonusDamagePerPurged })` (e.g., `checkpoint_cop`: if `target has status.intoxicated`, purge ALL `status.buff` and apply bonus damage).

## 2. Status & Stacking Engine (4 Policies + Overflow Trigger)
Every status / resource definition **must** declare a `stackingPolicy`:

| Policy | Behavior on Re-apply | Example |
| :--- | :--- | :--- |
| `RefreshDuration` | Keeps max stack/intensity, resets timer to full duration | Canal puddle slow, `status.intoxicated` refresh |
| `AdditiveIntensity` | Increments `stacks` (up to `maxStacks`), sums magnitude; refreshes or independent timer | `merit` (`status.buff`, `ท่านจานบิน`), `rage` (`เหมงดู้`) |
| `IndependentInstances` | Multiple instances tick down separately | DoT ticks, overlapping buffs from distinct allies |
| `Override` | Replaces existing status unconditionally | Higher-tier shield or transformed stance |

- **Cap & Overflow Trigger (Cinematic Ultimates):**
  - Resources define `maxStacks` and optional `onOverflow: { consumeStacks, abilityId, telegraphTicks, cinematicBeat }`.
  - Event triggers supported: `on_hit`, `on_damaged`, `on_wall_slam`, `on_pinball_bounce`, `on_dispel`, `on_dodge`, `on_ally_fall`, `on_zone_enter`.
  - Example: `ท่านจานบิน` accumulates `merit` (`status.buff`) via `on_hit` of hammer swing → at `4/4` triggers `ufo_beam_barrage` with clear telegraph + optional 9:16 TikTok camera cut-in!

## 3. CC Guardrails (No Stun-Lock)
- **Hard CC:** `stun`, `root` (blocks movement and/or casting). Neither blocks knockback: a stunned or rooted target can still be shoved and slammed ([03 §6](./03-physics-and-math-spec.md#6-tiktok-physics-twists-momentum-juice)).
- **Soft CC:** `slow`, `intoxicated` (aim/bounce deflection), `charge_dampen`, `taunt` (forces target choice). `taunt` was previously listed as hard CC (`taunt_lock`); the Director ruled it soft.
- **Sequential Diminishing Returns (Hard CC only):**
  - Inside a rolling DR window (`drWindowTicks = 300`, i.e., `5.0s` since last hard CC ended):
    - 1st Hard CC: `100%` duration
    - 2nd Hard CC: `50%` duration
    - 3rd Hard CC: `25%` duration
    - After 3rd expires: grants brief **`cc_immune`** (`1.5s` / `90 ticks` in `standard_balanced`).
- **Tenacity / Resilience:** Reduces CC duration multiplicatively (`finalDuration = base * drFactor * (1 - effectiveTenacity)`), floored to minimum visible tick count so telegraphs stay honest.

## 4. Summon Governance (Quality over Quantity)
- **Hard Caps (configured per Ruleset JSON):**
  - `summons.maxPerOwner`: one number for every owner (`3` standard / `5` chaos)
  - `summons.maxPerTeam` (`5` standard / `10` chaos)
- **Per-Ability Cap:** lives on the summon effect itself as `effects[].maxAlive`, e.g. `2` for `bouncy_hippo` guards. The ruleset caps still apply on top.
- **Lifetime & Decay:** Every summon has `maxLifetimeTicks` (and optional HP decay) so matches never stall behind infinite meat-shields.
- **Overflow Behavior:** When casting a summon while at cap, execute **`merge_or_refresh`** (promote/heal/refresh duration + minor buff on existing live summons) instead of spawning clutter that ruins 9:16 readability.
- **Target Priority:** Explicit weight rules (`protector/taunt > nearest valid LOS > low HP > summon`) so summons never cause awkward AI deadlocks.

## 5. Scaling Guardrails (Damage & Utility Buckets)
To prevent one-shots and immortal tanks:
- **Damage Formula Order:**
  1. Base roll (with 5-hit Pity Buffer from `animal-ball-fight` pattern)
  2. **Additive bucket:** `base * (1 + sum(additiveBonuses))`
  3. **Multiplicative bucket:** `* prod(species/tag/passive/crit/suddenDeath multipliers)`
  4. **Mitigation:** `effectiveArmor / (effectiveArmor + K)` (Hyperbolic/Asymptotic DR — never hits 100% immunity!)
  5. Clamp to `≥ 1` (unless dodged/shield-absorbed).
- **Utility Hyperbolic DR:** Applied to `armor`, `cdr` (cooldown reduction), `lifesteal`, and `tenacity` via `eff = raw / (raw + scaleK)`.

## 6. Dual-Preset Ruleset JSON
Same simulation engine, zero branch divergence — just swap JSON:

| Parameter | `standard_balanced.json` | `chaos_tiktok.json` |
| :--- | :--- | :--- |
| Intended Use | Seed-Sync duels, balance testing, fair drafts | Viral TikTok clips, comedy highlights |
| CC DR & Immunity | Active (`100% / 50% / 25% → 1.5s immune`) | Relaxed (`100% / 75% / 50% → 0.8s immune`) |
| Summon Caps (`summons.maxPerOwner` / `summons.maxPerTeam`) | `3` / `5` | `5` / `10` |
| Ultimate Stack Gain | `1.0×` | `1.4×` (guarantees more UFO/combo clips) |
| Wall-Slam & Pinball Mult | `1.0×` | `1.6×` (explosive knockback drama) |
| Dynamic Map Hazards | **OFF** (static symmetric + Tag Zones + Ring) | **ON** (1–2 signature events + destructibles) |
| Shrinking Ring Start | `40s` | `25s` |
| Shrinking Ring Closes Over | `20s` | `15s` |
| Match Limit | `90s` | `60s` |

## 7. Ability Primitives (Director Ruling)
Built in engine `1.1.0`, with zone effects added in `1.2.0`. Field names are final and live in [gas.ts](../src/core/schema/gas.ts). Everything marked **Locked** is a Director ruling.

| Primitive | Where it goes | Used by |
| :--- | :--- | :--- |
| `grant_guard` | new `effects[].kind` | `bandit_cat` (เก้าชีวิตทรงโจร) |
| `blink_decoy` | new `effects[].kind`, with a new `trigger.kind = "hp_threshold"` | `ufo_master` (หนีหายไร้ร่องรอย) |
| `taunt` | a status tagged `status.cc.soft`, applied with the existing `apply_status` | `bouncy_hippo` (ขี้เหวี่ยงแต่ขี้อ้อน) |
| `trail` | new `delivery.kind` | `alley_rider` (ซอกแซกปาดหน้า) |

1. **`grant_guard` (evade):** arms the caster to negate the next incoming hit, then emits the existing `on_dodge` event. The speed burst and empowered counter hang off `on_dodge` as ordinary data.
   - `{ kind: "grant_guard", charges, durationTicks }`
   - Only contact, projectile and ability hits spend it, never the ring, a slam or pinball. One charge avoids a whole volley. An ability whose effects cannot apply to the holder's tags is not a hit.
2. **`blink_decoy` (escape):** leaves a decoy behind and moves the caster to a safe spot.
   - `{ kind: "blink_decoy", unit, lifetimeTicks, distance, clearance }`. The jump is shortened only when no spot at full `distance` is clear.
   - Trigger: `{ kind: "hp_threshold", hpRatio: 0.35, maxUsesPerMatch: 1 }`. The use count is match state, so the checksum covers it.
   - The destination must be clear of solids and chosen symmetrically, so that mirrored matches stay exact.
   - **Locked:** the decoy does not count toward `summons.maxPerOwner` or `summons.maxPerTeam`, so a full team can still blink.
   - Enemies treat a decoy as a fighter, not as a summon, when they choose a target.
   - A blink is not a move: it must not be swept, or it would hit walls and trigger every zone in between.
3. **`taunt` (soft CC):** the target prefers the taunter when choosing a target (top of the priority order in §4). It can still move and cast, and hard-CC diminishing returns do not apply.
   - **Locked:** the status carries the data flag `isTaunt: true`, and remembers who applied it. The engine must not check for the id `"taunt"`.
   - **Locked guardrail:** `maxDurationTicks = 150` (`2.5s`) and `reapplyCooldownTicks = 240` (`4.0s`), counted per target from the moment its last taunt expires.
   - **Locked:** duration never stacks. A taunt that lands while one is running, or during the cooldown, is ignored, whoever casts it.
4. **`delivery.kind = "trail"` (slipstream):** drops short-lived sensor nodes along the caster's path. Allies who touch a node receive the ability's `effects` (`+25%` speed for `alley_rider`).
   - `{ kind: "trail", radius, nodeIntervalTicks, nodeLifetimeTicks }`
   - It has no duration of its own: a charged trail waits for its caster to dash and lasts as long as that dash. Pair it with a dash ability.
   - Nodes are sensors, never solids, and are swept in tick step 7 ([03 §7](./03-physics-and-math-spec.md#7-tick-execution-order-fixed--symmetric)).

### Zone Effects (Engine 1.2.0)
Terrain rules that hold on every map, for every team, listed in [zone_effects.json](../src/data/zone_effects.json):

- `{ id, zoneTag, modifiers }`: whoever stands in a zone with that tag, or one nested below it, holds the modifiers. Summons and decoys count too.
- `when.excludeTags` leaves out a holder that carries any of the listed tags, innate or granted in play. It works on every modifier, not only here.
- Launch rule: `zone.water` slows everyone without `trait.amphibian` or `trait.water` to `0.85×` speed.
- **Not a status:** it starts and ends at the edge of the zone, so it cannot be purged, resisted or refreshed, and it raises no `STATUS_APPLIED`. Use `ZONE_ENTER` and `ZONE_EXIT` to show it.
- A passive for one fighter in one zone stays an ordinary modifier with `when.zoneTags`.

### `RosterEntry` Expansion (Locked)
Since engine `1.1.0`, a list in [roster.ts](../src/core/schema/roster.ts) replaces the two fixed ability slots, so a fighter can own any number of abilities:

| M1 | M2 |
| :--- | :--- |
| `activeAbilityId` + `passiveAbilityId` | `abilities: id[]` + `primaryActiveId` |

`primaryActiveId` must be one of `abilities`, or `null` for a fighter without one.

### How the Data Is Read
Choices the rulings left open, settled in engine `1.1.0`:

- **Conditions:** every tag in a list must match. `attackerTags` and `defenderTags` see a unit's own tags plus those of its current statuses and zones. `zoneTags`, `requiredStatuses`, `excludeTags` and `allyBelowHpRatio` describe whoever holds the modifier. For `excludeTags`, one match is enough to switch it off.
- **Ability modifiers:** those of a passive are always on. Those of any other ability count only for its own hits and zones.
- **`apply_status.to`:** `target` is each enemy reached. `self` is the caster, once per cast, and only on a hit if the ability can miss. `allies` is teammates in the burst, zone or trail, or all of them for other deliveries.
- **Zones and trails** apply their effects once per entry. Leaving and coming back counts again.
- **Events** go to whoever caused them: `on_wall_slam` and `on_pinball_bounce` to the shover, `on_dispel` to the purger, `on_dodge` to the dodger. Hits of an ability cast by an event or an overflow raise no `on_hit` or `on_damaged`, so two fighters cannot loop.
- **A caster whose casting is blocked** keeps its charge, holds its telegraphs and misses events.
- **Engine-wide constants** are in [gas/constants.ts](../src/core/gas/constants.ts): rating scale `K = 100`, pity, the shortest CC, the taunt limits, and promotion (`+10%` damage per cast at the cap, up to 3 times).
