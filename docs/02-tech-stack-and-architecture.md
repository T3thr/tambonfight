# 02 — Tech Stack & Architecture

## Locked Tech Stack (Dec 2026)

| Layer | Choice | Rationale |
| :--- | :--- | :--- |
| **App Framework** | **Next.js 16** (`output: "export"`) + **React 19** + **TypeScript** + **Tailwind CSS 4** | Matches existing proven static-export workflow; zero wasted migration cost to Vite |
| **State & Storage** | Zustand 5 (UI prefs) + Dexie 4 (IndexedDB saved matches/presets) | Lightweight, offline-first, already battle-tested |
| **Arena Renderer** | **PixiJS v8** (`preference: "webgl"` — **WebGL2 default**) | Rich GPU particles, glow, hit-flash shaders, halftone accents at 60–120fps; optional WebGPU opt-in with graceful fallback (no hard WebGPU dependency) |
| **Thai Text & HUD Overlay** | **DOM / Canvas 2D overlay** composited over PixiJS stage | Prevents broken Thai vowels/tone marks (`สระ/วรรณยุกต์`); **never use Pixi `BitmapText` for Thai** |
| **Video Export (Primary)** | **WebCodecs + `mediabunny`** (`Output`, `Mp4OutputFormat`, `CanvasSource`, `BufferTarget`/`StreamTarget`) | Deterministic frame-by-frame `1080×1920 @ 60fps` MP4 export with zero dropped frames; **do NOT use deprecated `mp4-muxer`** |
| **Video Export (Fallback)** | `MediaRecorder` (`VP9`/`H.264` auto-negotiated + WebM duration header fix) | Triggered automatically when `VideoEncoder.isConfigSupported()` returns false (e.g., Firefox Android / missing H.264 HW/SW encoder) |
| **Audio & A/V Sync** | Web Audio API driven by `SimulationEvent[]` + **monotonic media clock** timestamps during offline export | Keeps Thai SFX, wheel ticks, and `"โป้ง!"` impacts locked to exact video frame indices |
| **Simulation Core** | **Pure deterministic TypeScript** (zero DOM/Canvas/Pixi/React imports) | Headless runnable in Node (Vitest/CLI balance), browser UI, and **Web Workers** (SeedScout & batch balance) — Rust/WASM deferred until profiling proves bottleneck |
| **Fonts** | `@fontsource/kanit` + bold Thai display pairing + UI sans with `tabular-nums` | Self-hosted, guaranteed loaded before first frame of Mediabunny export |
| **Testing** | Vitest 4 + Playwright + Automated Map/Schema/Contrast Validators | Locks determinism, mirror symmetry, map clearance and token contrast; Playwright replays the golden seeds in three engines and drives the static export (`out/`) end to end |

### Pinned Majors & Install Workaround
Two packages are deliberately held below the registry's `latest` (checked Dec 2026). See [package.json](../package.json).

| Package | Pinned | `latest` | Why |
| :--- | :--- | :--- | :--- |
| `typescript` | `~6.0.3` | `7.1.2` | Locked to TS 6; the tilde keeps a routine update from crossing to 7 |
| `vitest` | `^4.1.12` | `5.1.2` | Locked to Vitest 4 |

- **`overrides.vitest` must always equal `devDependencies.vitest`.** Change both in the same edit.
- **Why the override exists:** npm `10.9.8` crashes while resolving peers (`Cannot read properties of null (reading 'edgesOut')`). An optional devtools peer of Vite asks for `vitest@*`, which resolves to 5.x and conflicts with the pinned 4.x.

### Cross-Browser Evidence & Bounded Caveat
- **Verified, seed sync:** `npm run test:determinism:browsers` ([e2e/determinism.spec.ts](../e2e/determinism.spec.ts)) replays the 6 golden digests of engine `1.2.0`, 18 mirror matches and 3 launch-content matches in each engine and compares them with Node. On `a7b8bb1`, GitHub Actions run `#50726860733` passed 9/9 with 0 retries on Chrome for Testing `161.0.8219.4` (V8), Firefox `162.0.1` (SpiderMonkey) and WebKit `27.2` (JSC). Firefox seed sync is now a verified claim.
- **Verified, app flows:** `npm run test:e2e` ([e2e/app.spec.ts](../e2e/app.spec.ts)) serves `out/` with Node's `http` module ([e2e/static-server.ts](../e2e/static-server.ts)) and drives all four routes in Chromium, Firefox and WebKit. Every test fails on a console error, an uncaught exception or a hydration warning. CI runs it after `npm run build` in the `cross-browser` job.
- **Not verified, clip export on real devices:** headless Playwright checks only the capability probe and the fallback UI (WebCodecs, `MediaRecorder`, unsupported). It never encodes a clip. Safari on macOS and iOS, Firefox on desktop and Android, and phones in general still need real-device QA of the exported MP4/WebM (A/V sync, duration header, playback in TikTok) before any claim that export works there.

## Export Pipeline Architecture (Mediabunny + WebCodecs)

```text
User clicks "Export 1080×1920 MP4"
  │
  ▼
1. Capability probe: VideoEncoder.isConfigSupported(avc/h264 @ 1080×1920, 60fps)
   ├── NOT supported → fall back to MediaRecorder live capture (+ WebM duration patch)
   └── SUPPORTED ↓
2. Create offscreen composite canvas (1080×1920):
   - Layer A: PixiJS v8 arena stage render (at exact virtual tick `t = frameIdx / 60`)
   - Layer B: Canvas 2D Thai text, HUD, Arcade Intro, Safe-Zone-compliant captions, Sticker UI overlays
3. Mediabunny Output(Mp4OutputFormat, BufferTarget/StreamTarget)
   - Video: CanvasSource(compositeCanvas, { codec: 'avc', ... }) fed at monotonic timestamp = frameIdx / 60
   - Audio: Offline-rendered PCM buffer (SFX + wheel ticks + KO chime scheduled at exact event ticks)
4. Finalize track → Output.finalize() → downloadable `.mp4` (ASCII slug filename using fighter IDs, never blank Thai slugs)
```

> **Note:** Check `mediabunny` exact constructor/codec API version at install time before coding the exporter (do not hardcode outdated APIs from memory).

## What to Harvest from `animal-ball-fight` (Read-Only Reference)

Reference repo: `../animal-ball-fight` (treat as read-only inspiration — **build TambonFight cleanly from scratch**).

**Harvest these proven patterns:**
- Fixed-timestep 60Hz deterministic architecture & downward-only layer imports (`sim` never imports `presentation`/`react`).
- Seeded PRNG (`xmur3` + `mulberry32`) in `src/features/simulation/random.ts` with independent streams.
- Damage roll pity buffer (last 5 rolls, `+10%` if avg < midpoint) & single damage pipeline.
- Anti-lane wall rule & hunt-instinct steering concept (upgraded for obstacles).
- `PLATFORM_ZONES` TikTok safe-area coordinates (`top: 130`, `bottom: 380`, `railWidth: 150`, `railStart: 0.44` on `1080×1920`).
- `SeedScout` scoring philosophy (`closeness`, `comeback`, `leadChanges`, `length`), upgraded with `highlightScore`.
- `MemeMoments` freeze-frame + camera zoom-cut + clutter-clearing pattern.
- `globals.css` design token contrast test (`WCAG/APCA`).

**Explicitly do NOT carry over:**
- `BySide<FighterState>` (`left`/`right` 1v1 hardcoding) → replaced by `EntityState[]` with `teamId` / `ownerId`.
- `recordingFileName` stripping non-ASCII to `"match"` → always pass ASCII `id` slugs.
- Circular-only character rigs → AI PNG sticker sprites with procedural squash/stretch.
- Monolithic 577-line Studio panel → clean 3-Tab workflow.

## Target Repository Layout

```text
tambonfight/
├── docs/                          # Canonical specs (this folder)
├── public/
│   ├── sprites/fighters/<id>/     # PNG sticker sprites (idle, charge, hit, skill, win, ko), see asset-pipeline.md
│   ├── audio/                     # Optional: v1 ships no files, all 23 SFX cues are synthesized in src/audio/ via BaseAudioContext
│   └── maps/                      # Optional background decals
├── src/
│   ├── app/                       # Next.js 16 static export routes (/, /arena, /studio, /replays)
│   ├── core/                      # ZERO DOM/React/Pixi imports — 100% deterministic & headless
│   │   ├── math/                  # random (seeded PRNG), trig (sine LUT), vec2, geometry (colliders, sweeps), checksum (FNV-1a)
│   │   ├── schema/                # Zod/TS schemas for Roster, GAS, Map, Ruleset, MatchConfig
│   │   ├── map/                   # 4-layer map loader, shrinking ring, automated Map Validator
│   │   ├── gas/                   # Tag matrix, Status 4-policy, CC DR, Summon Governance, Scaling
│   │   └── sim/                   # Impulse Kernel v2, sub-step, swept CCD, LOS raycast, stuck escape
│   ├── data/
│   │   ├── rulesets/              # standard_balanced.json, chaos_tiktok.json
│   │   ├── roster/                # 8 fighter JSON definitions
│   │   ├── maps/                  # 4 launch map JSON definitions (3 duel 12×12 + 1 squad 16×16), plus the practice yard
│   │   ├── *.json                 # abilities, statuses, synergies, zone_effects
│   │   └── index.ts               # loadGameContent(): all of the above, parsed
│   ├── workers/                   # Web Workers for SeedScout & batch Balance Runner
│   ├── render/                    # PixiJS v8 WebGL2 stage, sticker rig, FX, shaders + Canvas2D Thai overlay
│   ├── studio/                    # 90s Arcade Intro, Meme Director, Mediabunny exporter + MediaRecorder fallback
│   ├── audio/                     # Web Audio live player + offline PCM renderer for export
│   └── components/                # React 19 UI (3-Tab Studio, Draft screen, Design system primitives)
├── scripts/                       # CLI balance runner, map and data validators, contrast checker
└── tests/                         # Unit, determinism, mirror-symmetry, map-validator, e2e
```

### `src/core/` Layer DAG (Locked)

```text
math → schema → map → gas → sim
```

- Each layer may import itself and the layers to its left, never one to its right. Enforced by [purity.test.ts](../tests/purity.test.ts).
- **`gas` never imports from `sim`**, and in particular not `Body` or `MatchState` from [sim/types.ts](../src/core/sim/types.ts). Its functions accept only `schema` types or slim interfaces that `gas` declares itself. `sim` calls `gas` and passes in objects that fit them.
