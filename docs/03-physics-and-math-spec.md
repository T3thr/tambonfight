# 03 — Physics & Math Spec (Custom Deterministic Impulse Kernel v2)

## Design Philosophy
We intentionally use a **Custom Deterministic Impulse Kernel v2** instead of Rapier2D so we retain exact, transparent control over **arcade feel** (Anti-lane, Hunt Instinct, Wall-Slam, Pinball Chain Combo, `enforceSeparation`) and guaranteed **mirror symmetry** for seed sync and fair matchups.

**Status:** Matches the M2 kernel (`ENGINE_VERSION = "1.2.0"`). Live values are in [constants.ts](../src/core/sim/constants.ts).

## 1. Determinism Contract (Cross-Browser Seed Sync)
- **Fixed timestep:** `TICKS_PER_SECOND = 60`, `TICK_SECONDS = 1 / 60`.
- **Forbidden inside `src/core/`:**
  - `Math.random`, `Date`, `performance`, and every other clock, browser, process or locale API
  - **Every `Math` member outside the allowlist.** Allowed: `PI`, `abs`, `ceil`, `floor`, `imul`, `max`, `min`, `round`, `sign`, `sqrt`. An allowlist is required because the ban covers more than trigonometry: `Math.hypot`, `Math.pow` and the `**` operator are also implementation-approximated and can differ in the last bit between engines. Enforced by [purity.test.ts](../tests/purity.test.ts). Use instead:
    - **Sine LUT:** 1024 steps per turn, summed from the **Taylor series with `+ - * /` only**. Never fill it from `Math.sin`, which brings the engine differences straight back. One quarter is stored and the rest reflected, so mirrored angles stay exact bit for bit. See [trig.ts](../src/core/math/trig.ts).
    - **Small rotations:** the tangent formula (`rotateByTan`), no trigonometry.
    - **Lengths:** `Math.sqrt(x * x + y * y)`. `Math.sqrt` is correctly rounded by the language spec.
  - Unordered iteration (`Set`/`Map` relying on dynamic insertion without sorting by numeric `entityId`).
- **PRNG:** Seeded `xmur3` + `mulberry32`, deterministic per-entity/per-match stream keyed by `(matchSeed, entityId)`.
- **State Checksum:** 32-bit FNV-1a over the **full match state**, not a list of chosen fields. It covers random streams, timers, knockback, props, ring, abilities and statuses. Field names are hashed along with values, so setting a different optional field is a difference too. Only the current tick's `events` and the recorded `checksums` are left out.
  - **When:** at **tick 0**, every **60 ticks** (`1.0s`), and on the **final tick**, so a desync in a match's last second is still caught.
  - **Tick 0 is a fingerprint** of engine version, seed, ruleset, map and fighter stats. Carry it in challenge links to reject a mismatched build before the match starts.
  - Exposed as `checksums: Array<{ tick, hash }>` for desync detection and CI determinism tests.
- **Chirality (which way "sideways" is):** every one-sided choice, such as exit deflection or a lane tie-break, is multiplied by the body's `chirality`, which follows `map.symmetry`:
  - `mirror_x` / `mirror_y`: `+1` on even spawn slots, `-1` on odd slots, because a reflection swaps left and right.
  - `point`: `+1` for everyone, because half a turn does not.
  - A fixed sign per team would be unfair on point-symmetric maps.

## 2. Broadphase (No Over-Engineering)
- For NvN / 8-Ball Royale + Summons (`N ≤ ~40`), use **sorted-ID pairwise `O(N²)`** (`for i = 0..N-1, for j = i+1..N-1` sorted by ascending `entityId`).
- **Do NOT add a Spatial Hash Grid** unless real benchmarks demonstrate `N > 64–100` becoming a frame-budget bottleneck.

## 3. Shapes & Geometry
- **Fighters / Summons / Projectiles:** `Circle` (physics hitbox decoupled from PNG sticker silhouette).
- **Static Obstacles (Map Layer 1):** `Circle`, `Capsule`, and **Rounded AABB** (`halfW, halfH, cornerRadius`). Rounded corners prevent dead-stop pinning in alleys.
- **Trigger Volumes / Tag Zones (Map Layer 2):** AABB / Circle / Capsule sensors separated cleanly from solid collision.
- **Line-of-Sight (LOS) Raycast:** Circle-cast / segment-vs-rounded-AABB check so ranged/dash units do not blindly fire or charge into thick walls.

## 4. Anti-Tunneling: Sweep All vs Solids, Sub-step Body-to-Body
1. **Base tick:** 60Hz fixed update.
2. **Swept Circle CCD (TOI) for every body and projectile against solids:** outer walls, obstacles and props. Compute earliest Time-of-Impact `t ∈ [0, 1]`, resolve contact at `t`, and integrate remaining `1 - t` (at most 4 bounces per body and sub-step). A projectile stops at its first hit instead. Positional corrections after body overlaps are swept too, so no code path can push a body through a wall.
3. **Sub-stepping for body-to-body contacts:** two moving bodies are checked discretely, so the whole tick is split when any body needs it: `substeps = clamp(ceil(disp / (0.5 * r)), 1, 4)`, taking the largest over all bodies. Under the `10.5` speed cap this only engages for a radius below `0.35`, i.e. small summons. Normal cruising pays 1 step.
4. **Projectiles vs bodies:** swept relative to the target's own motion this tick. The body speed cap does not apply to projectiles.
5. **Sensors ≠ Solid Clips:** Trigger/damage volumes (cones, puddles, projectiles grazing dodge/shield) run against the **whole swept path**, bounces included, never skipped just because an entity bounced or clipped slightly early.

## 5. Motion, Collisions & Arcade Feel
Harvested and upgraded from `animal-ball-fight`'s proven kernel:

- **Speed Relaxation:**
  - `speed += (targetSpeed - speed) * relax`
  - Normal: `SPEED_RELAX = 0.085`; Dash: `DASH_SPEED_RELAX = 0.40`; Knockback: `KNOCKBACK_SPEED_RELAX = 0.03`
  - Knockback needs its own slower rate: at `0.085` a shove fades in about `0.4s`, so the `1.2s` pinball window would never matter.
  - Absolute cap: `min(MAX_SPEED_ABSOLUTE, max(targetSpeed, cruiseSpeed) * MAX_SPEED_FACTOR)` (defaults: `MAX_SPEED_ABSOLUTE = 10.5`, `MAX_SPEED_FACTOR = 2.8`).
- **Body-to-Body Elastic Impulse:**
  - `restitution = 0.6 + 0.4 * ((rA + rB) / 2)`
  - `impulse = ((1 + restitution) * closingSpeed) / (1/mA + 1/mB)`
  - Enforce minimum separation velocity `≥ 0.55 * cruiseSpeed` along the separating normal.
  - Small exit deflection (`±5°`, `tan = 0.0875`) using entity-owned PRNG, turned by `chirality` (§1), so rallies never loop identically and mirrored matches stay exact.
- **Anti-Lane Rule & Corner Stuck Escape:**
  - Consecutive bounces between parallel surfaces force progressive off-axis deflection, **starting at `sin 12°`** on the 2nd bounce, then about `sin 16°`, capped at `sin 20°`. (The reference kernel started at 16° by mistake.)
  - **Obstacle Stuck Escape:** A body is stuck when it has **stayed within `0.25 × diameter` of one spot for `45 ticks`** (`0.75s`) while NOT `root`/`stunned`. Do not compare only the two ends of the window: a healthy alley bounce whose round trip takes 45 ticks would be flagged.
  - **Escape:** steer along the direction with the most free travel (ties go to the arena center), then pause hunting for another 45 ticks so it is not pulled straight back in.
- **Hunt Instinct (Obstacle-Aware):**
  - Melee/contact fighters idle from contact for `> 20 ticks` ramp steering bias on wall/obstacle bounces toward their highest-priority valid target (max blend `0.60`), respecting LOS rays around pillars.

## 6. TikTok Physics Twists (Momentum Juice)
1. **Momentum-Scaled Wall-Slam:**
   - When an entity carrying `knockbackState` (e.g., from `village_chief` shotgun or high-impulse slam) impacts a **Solid Obstacle / Outer Wall** at normal speed `v_n ≥ WALL_SLAM_MIN_SPEED`:
   - Deal bonus damage: `wallSlamDmg = max(1, floor(WALL_SLAM_BASE_DAMAGE * clamp((v_n - WALL_SLAM_MIN_SPEED) / WALL_SLAM_REF_SPEED, 0.2, 2.0) * mass * impactMultiplier))`. Round once, after every multiplier.
   - **One slam per shove.** Otherwise a narrow alley would pay out on every ricochet.
   - Props do not cause a slam; they take impact damage instead.
   - **Mass scaling is under watch:** heavier targets take more slam damage. The M2 balance runner must monitor this, because it could make tanks too fragile.
   - Trigger brief hitstop (`40–70ms`), wall crack decal, camera shake trauma, and event `WALL_SLAM` (also counts toward `on_wall_slam` GAS triggers & SeedScout highlight score!).
2. **Pinball Chain Combo:**
   - A knocked-back entity hitting a **teammate / summon** transfers impulse and raises the chain count. Resolved in the **body-contact step** (§7, step 6), not during movement.
   - Damage per hit: `max(1, floor(PINBALL_BASE_DAMAGE * chain * impactMultiplier))`, ending at `PINBALL_MAX_CHAIN`.
   - The shove ends once the body slows to `1.25 × cruiseSpeed`, or after `1.2s` (`72 ticks`). The time left is handed on, so a chain cannot outlive the shove that started it.
   - Each bounce escalates the combo popup (`x2`, `x3`, `BOUNCE!`), creating hilarious viral 9:16 chain reactions.
3. **Stun / Root stay knockbackable:** a stunned or rooted body stops moving itself but can still be shoved, slammed and chained. `village_chief` depends on this: one shot both stuns and knocks back.
4. **Shrinking Ring is a sensor, not a wall:** it damages bodies whose center is outside and never blocks them. As a solid it would crush bodies against obstacles.
   - **Director Ruling: soft inward bounce bias.** When a body outside the ring bounces, bend its exit gently toward the arena center, with the blend locked at `RING_INWARD_BLEND = 0.45`. Skip bodies that are dashing or knocked back. Added in engine `1.1.0`.

### Baseline Constants (M1)
Starting values for the M2 balance runner to tune.

| Value | Standard | Chaos |
| :--- | :--- | :--- |
| `WALL_SLAM_BASE_DAMAGE` | `10` | same |
| `WALL_SLAM_MIN_SPEED` | `5` | same |
| `WALL_SLAM_REF_SPEED` | `3` | same |
| `PINBALL_BASE_DAMAGE` | `4` | same |
| `PINBALL_MAX_CHAIN` | `5` | same |
| `impactMultiplier` (slam & pinball) | `1.0×` | `1.6×` |
| Ring starts closing | `40s` | `25s` |
| Ring closes fully (to radius 0) over | `20s` | `15s` |
| Ring damage outside, every `0.5s` | `4` | `6` |
| Match limit | `90s` | `60s` |

The first five rows live in [constants.ts](../src/core/sim/constants.ts). The rest are ruleset data: [standard_balanced.json](../src/data/rulesets/standard_balanced.json) and [chaos_tiktok.json](../src/data/rulesets/chaos_tiktok.json).

## 7. Tick Execution Order (Fixed & Symmetric)
1. Advance shrinking ring & map dynamic event stage transitions (`warning → active → recovery`)
2. Decrement timers, CC immunity windows, summon lifetimes, and stack decay
3. Compute effective stats (GAS Additive/Multiplicative buckets + Asymptotic DR, terrain [zone effects](./04-gas-battle-system-spec.md#zone-effects-engine-120) included) & skill charge ticks
4. Execute AI target selection (LOS-aware) & skill casting / triggers
5. Movement integration (speed relaxation, then swept CCD vs solids for every body + obstacle bounce + wall-slam)
6. Pairwise sorted-ID body collision + contact combat + **pinball chain**. Steps 5–6 repeat together when the tick is sub-stepped. Projectiles then fly and hit, and stuck bodies are freed.
7. Sensor volume sweeps (Tag Zones, police barricades, mud/canal puddles, slipstream trails)
8. Pending damage/heal resolution (simultaneous tick commit, photo-finish tiebreaker), KO & summon expiry/cleanup
9. Compute the checksum (if `tick % 60 === 0` or the match just ended; tick 0 is recorded at setup) and emit `SimulationEvent[]`

In step 4 everyone decides and aims before anyone acts, and all attacks go out before any caster heals, guards or blinks, so draft order is no advantage. Events raised in steps 4–8 are answered in step 4 of the next tick.
