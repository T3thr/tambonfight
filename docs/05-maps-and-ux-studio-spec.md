# 05 — Maps, Visual Direction, 90s Intro & TikTok Studio Spec

## 1. 4-Layer Map Schema (JSON)
Every arena JSON under `src/data/maps/` is structured in 4 distinct layers:

1. **Layer 1 — Static Obstacles:**
   - Rounded AABB / Capsule / Circle (solid collision + LOS blocking flags).
   - Main geometry and team spawn points **must be Mirror-Symmetric or Point-Symmetric**.
2. **Layer 2 — Tag Zones (Trigger Volumes):**
   - Semantic volumes (`zone.alley`, `zone.temple`, `zone.water`, `zone.road`) read directly by the GAS Tag Engine.
   - Visually distinct flat tint + minimal ground emblem (low contrast so fighter stickers pop).
3. **Layer 3 — Destructible Props:**
   - Small breakable arena props (plastic crates, temple fair tables, traffic drums) with HP, bounce restitution, and optional small resource drop/pinball boost on shatter.
   - Zero unfair RNG; drops are deterministic by seed and symmetric on spawn.
4. **Layer 4 — Signature Dynamic Events / Hazards (Chaos/TikTok Mode):**
   - 100% seed-driven and **MUST follow the 3-Stage Telegraph Rule**:
     - `Warning` (`≥ 1.0–1.5s` visual floor highlight + audio cue)
     - `Active` (damage/knockback/zone flip)
     - `Recovery` (cooldown clear)
   - Never spawn instant-kill hazards without telegraph!

### Launch Maps (3 Themes, 4 JSONs)
M2 ships four map files. Only the first theme gets a squad-size version, so `3v3` and `8-Ball Royale` launch on that map alone.

| Map JSON | Theme | Arena | Modes |
| :--- | :--- | :--- | :--- |
| `soi_and_mainroad_duel` | `soi_and_mainroad` | `12×12` | `1v1`, `2v2` |
| `temple_fair_courtyard_duel` | `temple_fair_courtyard` | `12×12` | `1v1`, `2v2` |
| `zoo_lagoon_duel` | `zoo_lagoon` | `12×12` | `1v1`, `2v2` |
| `soi_and_mainroad_squad` | `soi_and_mainroad` | `16×16` | `3v3`, `8-Ball Royale` |

The themes:

1. **`soi_and_mainroad` (ปากซอย & เมืองใหญ่):** Wide central road (`zone.road` boosts `checkpoint_cop` cone radius) + symmetric side alleys (`zone.alley` boosts `alley_rider` speed & `village_chief` Wall-Slam, dampens overhead UFO strikes) + 2 rounded overpass pillars. *Chaos Event:* Crossing bus/songthaew sweep along the main road with bright yellow dashed warning lane (`1.5s`).
2. **`temple_fair_courtyard` (ลานวัดงานประจำปี):** Symmetric central rounded pavilion pillars (LOS cover) + outer fairground ring (`zone.temple` heals `temple_dog` slightly & boosts `ufo_master` skill charge). *Chaos Event:* Falling giant festival lanterns / firework burst telegraphed in circles.
3. **`zoo_lagoon` (สวนสัตว์เปิด & บึงน้ำ):** Central/flanking lagoon (`zone.water` heals `canal_monitor` & `bouncy_hippo`, mildly slows everyone without `trait.amphibian` or `trait.water`) + grassy outer lanes. *Chaos Event:* Zookeeper splash wave sweeping across the lagoon pushing non-water units outward.

### Anti-Stall & Automated Map Validator
- **Sudden Death Shrinking Ring:** Deterministic shrinking safe circle (starts `40s` Standard / `25s` Chaos) prevents endless kiting in 8-Ball Royale and tightens clip pacing.
- **Spatial Guardrails:**
  - **Minimum Corridor Clearance:** Every navigable passage **≥ 2.5×–3.0×** the diameter of the largest fighter hitbox in the roster.
  - **Automated Map Validator (`npm run validate:maps`):** Fails CI/build if a map violates:
    - **Symmetry: Layers 1–3 and spawns.** Every obstacle, tag zone and destructible needs an exact image under the map's `symmetry` (`mirror_x`, `mirror_y` or `point`), with the same properties. Near matches fail, because mirrored matches are only identical when coordinates are. Spawn slots `2k` and `2k + 1` must be each other's image.
    - **Hazards (Layer 4) are exempt from symmetry:** a bus has to come from one side, and hazards only run in rulesets with `dynamicHazards` on.
    - **Corridor width:** every gap between permanent solids must be `0` (touching) or `≥ 2.5 × maxFighterDiameter`, which is `3.0` units for the `0.6` radius limit. Destructibles are ignored because they break.
    - **Spawn clearance:** no overlap with obstacles, destructibles, the arena edge, another spawn, or any point on a hazard's route.
    - **Flood-fill / reachability** between all spawn points, ignoring destructibles.
  - Runs automatically before `npm run build`, and fails if it finds no maps. See [validator.ts](../src/core/map/validator.ts).

### Arena Scaling Tiers
Arena size follows the mode, in world units (width × height). In M1 tests, two fighters on an oversized `19×19` arena could go a whole match without touching.

| Modes | Arena size |
| :--- | :--- |
| `1v1`, `2v2` | `10×10` to `12×12` |
| `3v3`, `8-Ball Royale` | `14×14` to `16×16` |

- A map JSON has one fixed `arena`, so a theme offered in both tiers needs one JSON per tier. At launch only `soi_and_mainroad` is (see [Launch Maps](#launch-maps-3-themes-4-jsons)).
- Three `3.0`-unit lanes already take `9.0` units. On a `10`-wide arena that leaves `1.0` in total for the two dividers of a road-plus-alleys layout such as `soi_and_mainroad`, which is why the launch duel maps are `12×12` (`3.0` left).
- Tiers are a design rule. The validator does not check them yet.
- The M1 practice map [training_yard.json](../src/data/maps/training_yard.json) is `11×14` and sits outside the tiers. Do not use it to judge pacing.

## 2. Visual Identity: Thai Street Arcade × Bold Editorial Comic
- **No AI Slop:** Ban purple gradients, gratuitous neon glows, glossy blobs, gradient text, emoji soup, and busy noisy backgrounds.
- **No Full Pixel Art / CRT Scanlines:** Scanlines create ugly moiré banding after TikTok video compression, and pixel art slows adding new fighters.
- **Palette & 60-30-10 Rule:**
  - `60%` Calm low-contrast stage / paper / night-asphalt base (Figure-Ground Separation so fighters pop in 0.1s on a phone screen).
  - `30%` Team inks & structured comic panels (Vermilion Red `#E03A32`, Deep Cobalt Blue `#2563EB`, Charcoal Ink `#141418`).
  - `10%` Marigold Gold `#FFB020` for primary CTAs, Ready states, Stack/Ultimate telegraphs.
- **Surface Style:** Flat bold ink borders (`2–3px`), hard-offset arcade drop shadows (no blurry glows), selective halftone dot accents in cut-ins/VS banners.
- **Typography:** Bold Thai Display font (`Kanit` 700/900) for headlines, VS Slam & cut-ins + crisp Thai UI sans; **`tabular-nums` mandatory** for HP, DMG, Timer, Stack, and Seed. Respect `prefers-reduced-motion` across all web UI.

### Unslop Guardrails (Brand-Preserving Light Unslop)

Unslop passes polish toward the brand above, never toward neutral grey SaaS. They keep `Kanit` 700/900, the 60-30-10 Thai Street Arcade palette, `2–3px` ink borders, hard-offset shadows and curb stripes.

- **Quiet Chrome:** the `9:16` arena is the *One Bright Moment*. Menus, panels and Studio chrome stay calm around it.
- **Spacing:** every gap, padding and size sits on the 4px grid.
- **Numbers:** `tabular-nums` wherever a value changes live.
- **Motion:** named property transitions only (`transition-colors`, `transition-transform`). Leave out `transition-all` and `hover:scale`; `animate-pulse` is reserved for a live state.
- **Copy:** plain labels with no emoji soup and no `!` in UI chrome. `!` belongs to in-arena comic callouts.

Adapted from unslop by Damir Sokolovsky (@heydamir), CC BY 4.0.

## 3. 90s Arcade Intro Hook (0.0–1.8s)
Critical for TikTok scroll-stop retention:
- **`0.0s – 1.2s` — Arcade Grid Roulette:** Rapid highlight cursor bounces across all 8 sticker portraits (previewing the full roster in the very first video frame!), decelerating with crisp rhythmic tick SFX into the selected fighters.
- **`1.2s – 1.8s` — VS Slam Card:** Diagonal split card showing ONLY:
  - Large sticker portraits
  - Fighter display nicknames
  - Compact Species / Tag / Counter icon badges (zero walls of text!)
- **`1.8s+` — Arena Launch:** Instant drop into combat with smooth hitstop, camera focus on ultimates/combos, and optional Meme Cut-in lines strictly inside Safe Zone.

## 4. TikTok 9:16 Safe Zone & 3-Tab Studio UX
Base export canvas: `1080 × 1920` (reference constants harvested from `animal-ball-fight`):
- **Top excluded zone:** `0 → 130px` (TikTok tabs / search)
- **Bottom excluded zone:** `1540 → 1920px` (380px for caption / audio bar)
- **Right action rail:** `x ≥ 930px`, `y ≥ 44%` (150px wide for like/comment/share)
- All HUD, HP bars, VS Slam, Ultimate Cut-ins, and subtitles stay strictly inside the safe box. Include a **Safe-Zone Guide Overlay toggle** inside the Studio preview (never baked into the exported video).

### Studio 3-Tab Workflow (Replacing Cluttered Single-Page Accordions)
1. **Tab 1 — จัดแมตช์ & แมพ (Match & Map):** Mode (`1v1 / 2v2 / 3v3 / Royale`), Draft fighters (click-to-pick sticker grid + Species/Tag synergy chips), Map selector, Ruleset toggle (`Standard` / `Chaos`), Seed & launch aim arrows.
2. **Tab 2 — กำกับคลิป & อินโทร (Direct & Intro):** Live 9:16 preview, Arcade Roulette Intro toggle, Safe-Zone Guide toggle, HUD/Sticker Popups/Cut-in toggles, Hook headline & watermark.
3. **Tab 3 — คัดฉาก & ส่งออก (Scout & Export):** Web Worker `SeedScout` (filters: *Cinematic Ultimate* (e.g. the Golden Dome UFO), *Buff Purge* (e.g. a checkpoint stripping buffs), *Wall-Slam KO*, *Close Comeback*, *18–42s ideal*; all read from events and data, never from a fighter id) + one-click **WebCodecs + Mediabunny MP4 Export** (with clear fallback indicator if browser falls back to `MediaRecorder`).
