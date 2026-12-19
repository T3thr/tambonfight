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

### Launch Maps (3 Maps)
1. **`soi_and_mainroad` (ปากซอย & เมืองใหญ่):** Wide central road (`zone.road` boosts `checkpoint_cop` cone radius) + symmetric side alleys (`zone.alley` boosts `alley_rider` speed & `village_chief` Wall-Slam, dampens overhead UFO strikes) + 2 rounded overpass pillars. *Chaos Event:* Crossing bus/songthaew sweep along the main road with bright yellow dashed warning lane (`1.5s`).
2. **`temple_fair_courtyard` (ลานวัดงานประจำปี):** Symmetric central rounded pavilion pillars (LOS cover) + outer fairground ring (`zone.temple` heals `temple_dog` slightly & boosts `ufo_master` merit gain). *Chaos Event:* Falling giant festival lanterns / firework burst telegraphed in circles.
3. **`zoo_lagoon` (สวนสัตว์เปิด & บึงน้ำ):** Central/flanking lagoon (`zone.water` heals `canal_monitor` & `bouncy_hippo`, mildly slows non-amphibians) + grassy outer lanes. *Chaos Event:* Zookeeper splash wave sweeping across the lagoon pushing non-water units outward.

### Anti-Stall & Automated Map Validator
- **Sudden Death Shrinking Ring:** Deterministic shrinking safe circle (starts `40s` Standard / `25s` Chaos) prevents endless kiting in 8-Ball Royale and tightens clip pacing.
- **Spatial Guardrails:**
  - **Minimum Corridor Clearance:** Every navigable passage **≥ 2.5×–3.0×** the diameter of the largest fighter hitbox in the roster.
  - **Automated Map Validator (`npm run validate:maps`):** Fails CI/build if a map violates:
    - Symmetry check (Layer 1 & spawns)
    - Corridor width check (`≥ 2.5 × maxFighterDiameter`)
    - Spawn clearance (no overlap with obstacles or hazard cores)
    - Flood-fill / reachability between all spawn points.

## 2. Visual Identity: Thai Street Arcade × Bold Editorial Comic
- **No AI Slop:** Ban purple gradients, gratuitous neon glows, glossy blobs, gradient text, emoji soup, and busy noisy backgrounds.
- **No Full Pixel Art / CRT Scanlines:** Scanlines create ugly moiré banding after TikTok video compression, and pixel art slows adding new fighters.
- **Palette & 60-30-10 Rule:**
  - `60%` Calm low-contrast stage / paper / night-asphalt base (Figure-Ground Separation so fighters pop in 0.1s on a phone screen).
  - `30%` Team inks & structured comic panels (Vermilion Red `#E03A32`, Deep Cobalt Blue `#2563EB`, Charcoal Ink `#141418`).
  - `10%` Marigold Gold `#FFB020` for primary CTAs, Ready states, Stack/Ultimate telegraphs.
- **Surface Style:** Flat bold ink borders (`2–3px`), hard-offset arcade drop shadows (no blurry glows), selective halftone dot accents in cut-ins/VS banners.
- **Typography:** Bold Thai Display font (`Kanit` 700/900) for headlines, VS Slam & cut-ins + crisp Thai UI sans; **`tabular-nums` mandatory** for HP, DMG, Timer, Stack, and Seed. Respect `prefers-reduced-motion` across all web UI.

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
3. **Tab 3 — คัดฉาก & ส่งออก (Scout & Export):** Web Worker `SeedScout` (filters: *UFO Triggered*, *Cop Purged Buffs*, *Wall-Slam KO*, *Close Comeback*, *18–42s ideal*) + one-click **WebCodecs + Mediabunny MP4 Export** (with clear fallback indicator if browser falls back to `MediaRecorder`).
