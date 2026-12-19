# Milestone 1 Delegation Prompt (Claude Opus 5.5)

> **ARCHIVED, historical.** Milestone 1 shipped from this prompt. It is kept as a delegation log, is not canonical, and must not be run again. Where it disagrees with the [specs](../README.md), the specs win. Everything below is unchanged from when it was used.

> Copy the fenced block below directly into Claude Code (running **Claude Opus 5.5**) while its working directory is `tambonfight/` (or parent `games/`).  
> Designed per Anthropic's Opus 5.5 guidance: literal instructions, XML sections, no legacy "think hard" boilerplate, explicit Definition of Done, and invites critical engineering pushback before writing code.

---

```markdown
Build Milestone 1 (Foundation & Deterministic Core Kernel) for TambonFight (ตำบลไฟต์) inside `/Users/3rapat/MyWork/Project/WebApp/games/tambonfight`, strictly following the locked canonical specs in `docs/`.

<context>
Read these canonical specs first before editing or creating files:
- [docs/README.md](file;///Users/3rapat/MyWork/Project/WebApp/games/tambonfight/docs/README.md)
- [docs/02-tech-stack-and-architecture.md](file;///Users/3rapat/MyWork/Project/WebApp/games/tambonfight/docs/02-tech-stack-and-architecture.md)
- [docs/03-physics-and-math-spec.md](file;///Users/3rapat/MyWork/Project/WebApp/games/tambonfight/docs/03-physics-and-math-spec.md)
- [docs/04-gas-battle-system-spec.md](file;///Users/3rapat/MyWork/Project/WebApp/games/tambonfight/docs/04-gas-battle-system-spec.md)
- [docs/05-maps-and-ux-studio-spec.md](file;///Users/3rapat/MyWork/Project/WebApp/games/tambonfight/docs/05-maps-and-ux-studio-spec.md)

Read-only reference for proven physics/PRNG patterns (DO NOT modify anything inside it):
- [animal-ball-fight/src/features/simulation/random.ts](file;///Users/3rapat/MyWork/Project/WebApp/games/animal-ball-fight/src/features/simulation/random.ts)
- [animal-ball-fight/src/features/simulation/constants.ts](file;///Users/3rapat/MyWork/Project/WebApp/games/animal-ball-fight/src/features/simulation/constants.ts)
- [animal-ball-fight/src/features/simulation/systems/movement.ts](file;///Users/3rapat/MyWork/Project/WebApp/games/animal-ball-fight/src/features/simulation/systems/movement.ts)
</context>

<requirements>
Before creating code files, perform a brief spec audit: flag any contradiction, edge case, or over-engineering risk you detect across `docs/02`–`05` and propose concrete resolutions (do not silently rubber-stamp weak assumptions). If any flaw would invalidate core architecture, pause and report it before implementing.

Otherwise, implement Milestone 1 only:
1. Project scaffold in `tambonfight/`: Next.js 16 (static export `output: "export"`), React 19, TypeScript strict, Tailwind CSS 4, Vitest 4, `tsx`, `@fontsource/kanit`. Do NOT install `mp4-muxer`, `rapier2d`, or PixiJS yet (PixiJS & `mediabunny` land in M3/M4 — verify `mediabunny` latest version only when M4 starts).
2. `src/core/math/`: seeded PRNG (`xmur3` + `mulberry32`), deterministic LUT trig / rational rotation helpers (zero native `Math.sin`/`Math.cos`/`Math.tan`/`Math.atan2`), `vec2`, and 32-bit FNV-1a checksum helper.
3. `src/core/schema/`: TypeScript types + runtime validators for `RosterEntry`, `AbilityDef`, `StatusDef`, `RulesetConfig`, `MapDefinition` (4-layer: obstacles, tag zones, destructibles, 3-stage telegraph hazards), and `MatchConfig`.
4. `src/core/sim/`: Custom Deterministic Impulse Kernel v2 supporting:
   - NvN entities (`entityId`, `teamId`, `ownerId`) with sorted-ID pairwise `O(N²)` broadphase (no Spatial Hash Grid).
   - Circle vs Circle, Circle vs Rounded AABB / Capsule, Tag Zone sensor sweeps, Line-of-Sight raycast.
   - Conditional sub-stepping (`displacement > 0.5 * radius`) + Swept Circle CCD (TOI) for fast dashes/projectiles.
   - Speed relaxation, elastic mass impulse, min separation velocity, mirror-symmetric exit deflection, Anti-Lane rule, Obstacle-aware Hunt Instinct, Corner Stuck Escape (`45-tick` displacement check).
   - Momentum-Scaled Wall-Slam & Pinball Chain Combo emitting typed `SimulationEvent[]`.
   - 60-tick state checksums and dual-preset JSON loader (`standard_balanced.json`, `chaos_tiktok.json`).
5. `src/core/map/`: 4-layer map loader, deterministic Sudden Death Shrinking Ring, and Automated Map Validator (`scripts/validate-maps.ts`, checks symmetry, `>= 2.5x maxFighterDiameter` corridor clearance, spawn clearance, and reachability).
6. Regression tests covering:
   - Tick-for-tick determinism (same seed -> identical checksums & events).
   - Mirror symmetry (swapping spawn teams/positions yields exact mirrored trajectories & winner).
   - CCD anti-tunneling (fast projectile/dash hits thin wall & sensor reliably without passing through).
   - Wall-Slam & Pinball chain damage/events.
   - Stuck escape recovery in a tight rounded pocket.
   - Map validator catching invalid symmetry / narrow corridor / blocked spawn fixtures.
</requirements>

<constraints>
- Never modify any file outside `/Users/3rapat/MyWork/Project/WebApp/games/tambonfight` (treat `../animal-ball-fight` as strictly read-only).
- Never use `Math.random`, `Date.now`, `performance.now`, or native `Math.sin`/`Math.cos`/`Math.tan`/`Math.atan2` inside `src/core/`.
- Never import React, DOM, Canvas, Pixi, or storage modules inside `src/core/`.
- Never branch on character IDs inside simulation logic.
- Do not build UI screens, PixiJS renderer, AI stickers, or Mediabunny exporter in Milestone 1.
- Do not commit unless explicitly asked.
</constraints>

<definition_of_done>
Run all commands inside `/Users/3rapat/MyWork/Project/WebApp/games/tambonfight` and confirm every check passes with zero errors:
- `npm run typecheck`
- `npm test`
- `npm run validate:maps` (with at least 1 valid minimal test map fixture proving pass and negative fixtures in unit tests proving fail)
- `npm run build`
</definition_of_done>

<deliverable>
Return a concise report containing:
1. Spec Audit Findings (real contradictions, edge cases, or recommended simplifications — be candid, not agreeable).
2. Summary of files created and key architectural choices.
3. Exact command outputs confirming Definition of Done.
4. Any deferred risks or questions for Milestone 2 (GAS Battle Engine & 8-Fighter Roster).
</deliverable>
```
