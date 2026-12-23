# TambonFight (ตำบลไฟต์) — Specification Index

> **Status:** **Phase 1 / M1–M4 Complete (`v1.0.0`)** · M1 (Deterministic Kernel, Map Validator) Done (`v0.1.0-m1`) · M2 (GAS Engine, Roster, Maps, Balance) Done (`v0.2.0-m2`) · M3 (Arena, Stickers, HUD, Intro, Cut-ins, Sound) Done (`v0.3.0-m3`) · M4 (SeedScout, Challenge Links, MP4 Export, Storage, Studio & Replays UI) Done (`v1.0.0`) · Phase 2 In Progress: Task #1 SeedScout perf (`d44fe2b`) Done · Task #2A Cross-Browser determinism CI (`a7b8bb1`) Done · Task #2B Static-export E2E + CI hygiene (`8f22858`) Done · Task #3A Sticker processing pipeline + `temple_dog` Pilot (`bad7877`, `5158f06`) Done · Task #3B-POC `temple_dog` Hybrid Paper-Puppet Rig Done · Next: AI Art Pack swap for the other 7 fighters, Online Rooms  
> **Directory:** `tambonfight/`  
> **Repository:** `https://github.com/T3thr/tambonfight`  
> **Author:** `T3thr` (`t.theerapat33@gmail.com`) — sole author  
> **Git Author Policy:** Every commit must use author & committer `T3thr` only. Never use company emails or add `Co-Authored-By` trailers.  
> **Role Split:** Antigravity (Director / Systems & Physics Architect) · Claude Opus 5.6 (Executor / Critical Thinker)

## Locked Architectural Decisions (ADR Summary)

| ID | Decision | Locked Choice |
| :--- | :--- | :--- |
| **ADR-001** | Core Loop | Auto-Battler + Tactical Draft (100% deterministic simulation) |
| **ADR-002** | v1 Scope | NvN engine (`1v1 / 2v2 / 3v3 / 8-Ball Royale`) + Local/Bot + Seed-Sync challenge links + TikTok-clip-first; Online Rooms deferred to Phase 2 |
| **ADR-003** | Web Framework | Next.js 16 (Static Export) + React 19 + Tailwind CSS 4 + TypeScript (no Vite migration) |
| **ADR-004** | Renderer | PixiJS v8 with **WebGL2 default** (optional WebGPU fallback only), plus **DOM / Canvas 2D overlay** for all Thai text (never `BitmapText` for Thai) |
| **ADR-005** | Video Export | **WebCodecs + Mediabunny** deterministic frame-by-frame `1080×1920 @ 60fps` (no `mp4-muxer`), pre-checked with `VideoEncoder.isConfigSupported()`, monotonic media clock A/V sync, `MediaRecorder` fallback |
| **ADR-006** | Simulation Core | Pure deterministic TypeScript (headless), offloaded to Web Workers for SeedScout / Balance runner; Rust/WASM only if benchmarks prove bottleneck |
| **ADR-007** | Physics Kernel | Custom Deterministic Impulse Kernel v2 (not Rapier2D), 60Hz fixed tick, sorted-ID `O(N²)` broadphase, swept-circle CCD (TOI) for every body and projectile vs solids + conditional sub-stepping for body-to-body contacts, LUT/non-trig math + 60-tick checksum |
| **ADR-008** | Battle System | Zero-hardcode Data-Driven GAS: Tag & Interaction Matrix, 4 StackingPolicies + Overflow Ultimate, Sequential CC DR + Immunity, Summon Governance (Cap + Merge/Promote), Dual-Preset Ruleset JSON (`standard_balanced` vs `chaos_tiktok`) |
| **ADR-009** | Maps & Hazards | 4-Layer Map Schema (Rounded Obstacles, Tag Zones, Destructibles, Seeded 3-Stage Telegraph Hazards) + Sudden Death Shrinking Ring + Automated Map Validator |
| **ADR-010** | Visual & IP | **AI-generated / cartoon PNG sticker sprites** (NOT balls; circles/capsules are physics hitboxes only), Thai Street Arcade × Bold Editorial Comic (no AI slop, no pixel/CRT scanlines), **Safe Parody 100%** |

## Reading Order

1. [01-vision-and-roster.md](./01-vision-and-roster.md) — Identity, Safe Parody rules, Sticker Sprite rig, 8-fighter launch roster (4 Animals : 4 Humans)
2. [02-tech-stack-and-architecture.md](./02-tech-stack-and-architecture.md) — Stack, Mediabunny pipeline, target repo layout, lessons harvested from `animal-ball-fight`
3. [03-physics-and-math-spec.md](./03-physics-and-math-spec.md) — Deterministic Impulse Kernel v2, CCD, anti-stuck, determinism checksums, Wall-Slam & Pinball combos
4. [04-gas-battle-system-spec.md](./04-gas-battle-system-spec.md) — Data-driven GAS, Tag/Synergy matrix, Stacking, CC DR, Summon Governance, Scaling & Ruleset JSON
5. [05-maps-and-ux-studio-spec.md](./05-maps-and-ux-studio-spec.md) — 4-layer map schema, 4 launch map JSONs across 3 themes, validator, Visual/UX rules, 90s Arcade Intro, TikTok 9:16 Safe Zones, 3-Tab Studio
6. [asset-pipeline.md](./asset-pipeline.md) — Sticker sprite contract (files, framing, states), summon and decoy looks, Safe Parody check for art

**Historical, not canonical:** [prompts/](./prompts/) holds past delegation prompts, such as [m1-foundation.md](./prompts/m1-foundation.md). The specs above always win.

## Governance & Versioning

- [AGENTS.md](../AGENTS.md) — Working rules for coding agents
- [coding-standards.md](./coding-standards.md) — Lint gate, SonarCloud-only rules, `// NOSONAR` policy
- [CHANGELOG.md](../CHANGELOG.md) — What changed in each release
- `ENGINE_VERSION` in [constants.ts](../src/core/sim/constants.ts) — Simulation version, separate from the repo's release tags. It changes only when old seeds play out differently.

## Delivery Milestones

- **M1 — Foundation & Deterministic Kernel:** Repo scaffold, `src/core/math`, `src/core/sim` (NvN Impulse Kernel v2 + CCD + checksum), `src/core/map` (4-layer validator), unit & mirror-symmetry tests.
- **M2 — GAS Battle Engine & 8-Fighter Roster:** `src/core/gas` (Tags, Status 4-policy, CC DR, Summon Governance, Dual Ruleset), `src/data/roster/*.json`, `src/data/maps/*.json`, data validator (`npm run validate:data`), headless balance runner (`npm run balance`).
- **M3 — PixiJS v8 Sticker Arena & 90s Intro:** WebGL2 arena + procedural bouncy PNG sticker rig (placeholder cartoon art ok until final AI art pack) + DOM/Canvas2D Thai text overlay + 0.0–1.8s Arcade Grid Roulette + VS Slam.
  - **M3-A:** presentation events, sticker contract and placeholders, `src/render/`, Thai HUD, `/arena` test bench.
  - **M3-B:** Arcade Grid Roulette, VS Slam, meme cut-ins, procedural Web Audio SFX, WCAG contrast check.
- **M4 — TikTok Studio & Mediabunny Exporter:** 3-Tab Studio, Safe-Zone overlay, SeedScout (highlight-aware), frame-exact `1080×1920 @ 60fps` Mediabunny exporter with monotonic A/V sync + `MediaRecorder` fallback.
  - **M4-A:** SeedScout engine and worker, challenge link codec, Canvas 2D HUD painter, offline soundtrack, MP4 exporter with fallback, Dexie and Zustand stores.
  - **M4-B:** the 3-tab `/studio` with a live preview that matches the export, `/replays`, and the home page leading to both.
  - **Release:** SonarCloud Security and Reliability hardening, then `v1.0.0`.
- **Phase 2 (in progress):** Online Rooms, AI Art Pack swap, Cross-Browser CI.
  - **Task #1 (`d44fe2b`):** checksum allocations removed from the kernel; SeedScout skips checksums.
  - **Task #2A (`a7b8bb1`):** `npm run test:determinism:browsers` plays the golden seeds bit for bit in V8, SpiderMonkey and JSC on CI ([02](./02-tech-stack-and-architecture.md#cross-browser-evidence--bounded-caveat)).
  - **Task #2B (`8f22858`):** `npm run test:e2e` drives the static export `out/` in all three engines; CI invokes `./node_modules/.bin/playwright` and keys its browser cache on the resolved Playwright version.
  - **Task #3A (`bad7877`, `5158f06`):** `scripts/process-stickers.ts` turns raw AI art into contract stickers ([asset-pipeline.md](./asset-pipeline.md)), the art docs carry the Unslop rules, and `temple_dog` is the Pilot fighter.
  - **Task #3B-POC:** `temple_dog` fights as a data-driven 2D paper puppet with 8 live `RigBehavior` states, in the arena and in exported clips ([asset-pipeline.md §9](./asset-pipeline.md#9-hybrid-paper-puppet-rig-optional)). The other 7 fighters stay stickers.
  - **Open:** clip export on real devices (Safari macOS/iOS, Firefox desktop/Android, phones). Headless runs verify only the capability probe and the fallback UI.
