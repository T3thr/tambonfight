# 04 — Data-Driven GAS Battle System Spec

Designed from scratch as a clean, zero-hardcode **Gameplay Ability System (GAS)** for modern NvN auto-battlers.

## 1. Zero-Hardcode Tag & Interaction Matrix
All characters, skills, statuses, zones, and rulesets live in declarative JSON/TS schemas under `src/data/`. **The simulation engine never branches on character IDs.**

- **Semantic Tag Hierarchy:** Dot-namespaced strings for precise matching:
  - Species: `species.animal`, `species.human`
  - Faction/Theme: `faction.temple`, `faction.street`, `faction.law`, `faction.zoo`, `faction.village`, `faction.park`, `faction.scifi`
  - Combat Role / Trait: `trait.fast`, `trait.heavy`, `trait.pack`, `trait.amphibian`, `trait.projectile`, `trait.melee`, `trait.aoe`
  - Status Categories: `status.buff`, `status.debuff`, `status.cc.hard`, `status.cc.soft`, `status.intoxicated`, `status.rooted`, `status.stunned`, `status.shield`, `status.immune`
  - Zone Tags: `zone.alley`, `zone.temple`, `zone.water`, `zone.road`, `zone.arena_hazard`
- **Counter / Bonus Rules:** Declarative modifier rules match `attackerTags`, `defenderTags`, `sourceAbilityTags`, `zoneTags`, and `requiredStatuses` (e.g., `temple_dog`: if `defender has faction.temple` → `damageMult *= 0.75`; `bandit_cat`: if `defender has species.human` → `damageMult *= 1.20`).
- **Team Synergy Breakpoints (2 / 4 / 6):** In NvN modes (2v2, 3v3, custom squads), matching distinct fighters sharing a synergy tag activates stepped team bonuses defined in `synergies.json` (e.g., `street (2): +8% speed`, `street (4): +18% speed & +15% wall-slam`).
- **Dispel / Purge API:** Any ability can execute `purge({ target, matchTags, requireTargetTags?, bonusDamagePerPurged })` (e.g., `checkpoint_cop`: if `target has status.intoxicated`, purge ALL `status.buff` and apply bonus damage).

## 2. Status & Stacking Engine (4 Policies + Overflow Trigger)
Every status / resource definition **must** declare a `stackingPolicy`:

| Policy | Behavior on Re-apply | Example |
| :--- | :--- | :--- |
| `RefreshDuration` | Keeps max stack/intensity, resets timer to full duration | `zone.water` slow, `status.intoxicated` refresh |
| `AdditiveIntensity` | Increments `stacks` (up to `maxStacks`), sums magnitude; refreshes or independent timer | `stack:merit` (`ท่านจานบิน`), `rage` (`เหมงดู้`) |
| `IndependentInstances` | Multiple instances tick down separately | DoT ticks, overlapping buffs from distinct allies |
| `Override` | Replaces existing status unconditionally | Higher-tier shield or transformed stance |

- **Cap & Overflow Trigger (Cinematic Ultimates):**
  - Resources define `maxStacks` and optional `onOverflow: { consumeStacks, abilityId, telegraphTicks, cinematicBeat }`.
  - Event triggers supported: `on_hit`, `on_damaged`, `on_wall_slam`, `on_pinball_bounce`, `on_dispel`, `on_dodge`, `on_ally_fall`, `on_zone_enter`.
  - Example: `ท่านจานบิน` accumulates `stack:merit` via `on_hit` of hammer swing → at `4/4` triggers `ufo_beam_barrage` with clear telegraph + optional 9:16 TikTok camera cut-in!

## 3. CC Guardrails (No Stun-Lock)
- **Hard CC:** `stun`, `root`, `taunt_lock` (blocks movement and/or casting).
- **Soft CC:** `slow`, `intoxicated` (aim/bounce deflection), `charge_dampen`.
- **Sequential Diminishing Returns (Hard CC only):**
  - Inside a rolling DR window (`drWindowTicks = 300`, i.e., `5.0s` since last hard CC ended):
    - 1st Hard CC: `100%` duration
    - 2nd Hard CC: `50%` duration
    - 3rd Hard CC: `25%` duration
    - After 3rd expires: grants brief **`cc_immune`** (`1.5s` / `90 ticks` in `standard_balanced`).
- **Tenacity / Resilience:** Reduces CC duration multiplicatively (`finalDuration = base * drFactor * (1 - effectiveTenacity)`), floored to minimum visible tick count so telegraphs stay honest.

## 4. Summon Governance (Quality over Quantity)
- **Hard Caps (configured per Ruleset JSON):**
  - `maxSummonsPerOwner` (default `standard`: `3` for pack / `2` for guards)
  - `maxSummonsPerTeam` (default `standard`: `5`)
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
| Summon Caps | Owner `2–3`, Team `5` | Owner `5`, Team `10` |
| Ultimate Stack Gain | `1.0×` | `1.4×` (guarantees more UFO/combo clips) |
| Wall-Slam & Pinball Mult | `1.0×` | `1.6×` (explosive knockback drama) |
| Dynamic Map Hazards | **OFF** (static symmetric + Tag Zones + Ring) | **ON** (1–2 signature events + destructibles) |
| Shrinking Ring Start | `40s` | `25s` |
