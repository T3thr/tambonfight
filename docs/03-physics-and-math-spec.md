# 03 — Physics & Math Spec (Custom Deterministic Impulse Kernel v2)

## Design Philosophy
We intentionally use a **Custom Deterministic Impulse Kernel v2** instead of Rapier2D so we retain exact, transparent control over **arcade feel** (Anti-lane, Hunt Instinct, Wall-Slam, Pinball Chain Combo, `enforceSeparation`) and guaranteed **mirror symmetry** for seed sync and fair matchups.

## 1. Determinism Contract (Cross-Browser Seed Sync)
- **Fixed timestep:** `TICKS_PER_SECOND = 60`, `TICK_SECONDS = 1 / 60`.
- **Forbidden inside `src/core/`:**
  - `Math.random`, `Date.now`, `performance.now`
  - Native `Math.sin`, `Math.cos`, `Math.tan`, `Math.atan2` (engine implementations can differ in last ULP across V8/JavaScriptCore/SpiderMonkey). Use:
    - Unit-vector rotation via exact tangent/rational formulas or a **precomputed fixed LUT** (e.g., 1024-entry `Float64Array` quantized or exact rational table)
    - `Math.sqrt` (IEEE-754 guaranteed exact across JS engines) + basic `+ - * /`
  - Unordered iteration (`Set`/`Map` relying on dynamic insertion without sorting by numeric `entityId`).
- **PRNG:** Seeded `xmur3` + `mulberry32`, deterministic per-entity/per-match stream keyed by `(matchSeed, entityId)`.
- **State Checksum:** Compute a 32-bit FNV-1a / Murmur hash over sorted `(entityId, pos, vel, hp, stacks, statusIds)` every **60 ticks** (`1.0s`). Expose `checksums: Array<{ tick, hash }>` for multiplayer desync detection and CI determinism tests.

## 2. Broadphase (No Over-Engineering)
- For NvN / 8-Ball Royale + Summons (`N ≤ ~40`), use **sorted-ID pairwise `O(N²)`** (`for i = 0..N-1, for j = i+1..N-1` sorted by ascending `entityId`).
- **Do NOT add a Spatial Hash Grid** unless real benchmarks demonstrate `N > 64–100` becoming a frame-budget bottleneck.

## 3. Shapes & Geometry
- **Fighters / Summons / Projectiles:** `Circle` (physics hitbox decoupled from PNG sticker silhouette).
- **Static Obstacles (Map Layer 1):** `Circle`, `Capsule`, and **Rounded AABB** (`halfW, halfH, cornerRadius`). Rounded corners prevent dead-stop pinning in alleys.
- **Trigger Volumes / Tag Zones (Map Layer 2):** AABB / Circle / Capsule sensors separated cleanly from solid collision.
- **Line-of-Sight (LOS) Raycast:** Circle-cast / segment-vs-rounded-AABB check so ranged/dash units do not blindly fire or charge into thick walls.

## 4. Anti-Tunneling: Hybrid CCD
1. **Base tick:** 60Hz fixed update.
2. **Conditional Sub-stepping:** Sub-step an entity's motion ONLY when `displacement > 0.5 * entity.radius` (e.g., `substeps = clamp(ceil(disp / (0.5 * r)), 1, 4)`). Normal cruising pays 1 step.
3. **Swept Circle CCD (TOI):** Strictly for **fast dashes & projectiles** against thin alley walls, destructibles, or bodyguard shields. Compute earliest Time-of-Impact `t ∈ [0, 1]`, resolve contact at `t`, and integrate remaining `1 - t`.
4. **Sensors ≠ Solid Clips:** Trigger/damage volumes (cones, puddles, projectiles grazing dodge/shield) run against the **swept segment**, never skipped just because an entity bounced or clipped slightly early.

## 5. Motion, Collisions & Arcade Feel
Harvested and upgraded from `animal-ball-fight`'s proven kernel:

- **Speed Relaxation:**
  - `speed += (targetSpeed - speed) * relax`
  - Normal: `SPEED_RELAX = 0.085`; Dash: `DASH_SPEED_RELAX = 0.40`
  - Absolute cap: `min(MAX_SPEED_ABSOLUTE, max(targetSpeed, cruiseSpeed) * MAX_SPEED_FACTOR)` (defaults: `MAX_SPEED_ABSOLUTE = 10.5`, `MAX_SPEED_FACTOR = 2.8`).
- **Body-to-Body Elastic Impulse:**
  - `restitution = 0.6 + 0.4 * ((rA + rB) / 2)`
  - `impulse = ((1 + restitution) * closingSpeed) / (1/mA + 1/mB)`
  - Enforce minimum separation velocity `≥ 0.55 * cruiseSpeed` along the separating normal.
  - Small mirror-symmetric exit deflection (`±5°`, `tan = 0.0875`) using entity-owned PRNG so rallies never loop identically.
- **Anti-Lane Rule & Corner Stuck Escape:**
  - Consecutive bounces on the same axis (`≥ 2`) force progressive off-axis deflection (`sin(12°) → sin(20°)`).
  - **Obstacle Stuck Escape:** Track rolling net displacement over `45 ticks` (`0.75s`). If net displacement `< 0.25 * diameter` while NOT `root`/`stunned`, emit a gentle steering impulse toward the nearest open clearance waypoint / arena center.
- **Hunt Instinct (Obstacle-Aware):**
  - Melee/contact fighters idle from contact for `> 20 ticks` ramp steering bias on wall/obstacle bounces toward their highest-priority valid target (max blend `0.60`), respecting LOS rays around pillars.

## 6. TikTok Physics Twists (Momentum Juice)
1. **Momentum-Scaled Wall-Slam:**
   - When an entity carrying `knockbackState` (e.g., from `village_chief` shotgun or high-impulse slam) impacts a **Solid Obstacle / Outer Wall** at normal speed `v_n ≥ WALL_SLAM_MIN_SPEED`:
   - Deal bonus damage: `wallSlamDmg = floor(baseWallSlam * clamp((v_n - minSpeed) / refSpeed, 0.2, 2.0))` (scaled by target's `mass` factor & ruleset multiplier)
   - Trigger brief hitstop (`40–70ms`), wall crack decal, camera shake trauma, and event `WALL_SLAM` (also counts toward `on_wall_slam` GAS triggers & SeedScout highlight score!).
2. **Pinball Chain Combo:**
   - A knocked-back entity hitting a **teammate / summon** transfers impulse and increments `pinballChainCount` (resets on relax below threshold or after `1.2s`).
   - Each bounce escalates bonus impact damage & combo popup (`x2`, `x3`, `BOUNCE!`), creating hilarious viral 9:16 chain reactions.

## 7. Tick Execution Order (Fixed & Symmetric)
1. Advance shrinking ring & map dynamic event stage transitions (`warning → active → recovery`)
2. Decrement timers, CC immunity windows, summon lifetimes, and stack decay
3. Compute effective stats (GAS Additive/Multiplicative buckets + Asymptotic DR) & skill charge ticks
4. Execute AI target selection (LOS-aware) & skill casting / triggers
5. Movement integration (conditional sub-stepping + swept CCD for dashes/projectiles + obstacle bounce + wall-slam + pinball chain)
6. Pairwise sorted-ID body collision + contact combat
7. Sensor volume sweeps (Tag Zones, police barricades, mud/canal puddles, slipstream trails)
8. Pending damage/heal resolution (simultaneous tick commit, photo-finish tiebreaker), KO & summon expiry/cleanup
9. Compute 60-tick checksum (if `tick % 60 === 0`) and emit `SimulationEvent[]`
