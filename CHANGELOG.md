# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Dates are ISO 8601.

Release tags version the repository. `ENGINE_VERSION` versions the simulation and changes only when old seeds play out differently.

## [Unreleased]

## [1.0.0] - 2026-12-20

Phase 1 is complete: M4, the clip studio, and a hardening pass over the Security and Reliability findings of SonarCloud. M4-A is the studio's engine room and M4-B the pages on top. `ENGINE_VERSION = "1.2.0"`, unchanged, and so is every golden digest.

### Added

- SeedScout in `src/studio/seed-scout.ts`: plays seeds without drawing them, scores each match from 0 to 100 and filters by five highlights, all read from events and hit points. It runs in a Web Worker with progress and cancelling, or on the main thread where there is no worker.
- Challenge links: a whole match, aims included, as URL-safe text. A link from another engine version or with other balance data is refused with a reason in Thai. Saved replays pass the same check.
- MP4 export at 1080 × 1920 and 60 fps with WebCodecs and Mediabunny. Every frame is drawn and stamped with its own time, and the soundtrack is rendered offline from the same timeline, hitstops included.
- A live `MediaRecorder` fallback for browsers without an H.264 or a sound encoder. Its WebM files are rewritten with a duration and an index, without encoding them again.
- The HUD as a Canvas 2D painter for exports, with a hook headline for the first 3 seconds of the fight and a watermark. The safe-zone guide is never part of a clip.
- Export file names from ids. A Thai seed leaves a checksum in the name, so no two seeds share one.
- Saved replays in IndexedDB (Dexie 4) and the studio's shared state (Zustand 5).
- `launches` in the match setup, for the aim arrows.
- `/studio`, a live 9:16 preview beside three tabs:
  - Match: mode, a sticker draft with team colors, team bonuses read from the synergy data, map, ruleset, seed, an opening aim for each slot and a button that copies a challenge link.
  - Direct: play, pause, single step, speed and replay; switches for the intro, sound, safe-zone guide, HUD, combo text and cut-ins; the hook headline and the watermark.
  - Export: SeedScout with its five highlights, the clip export with progress and cancel, and saving a replay.
- `/studio?c=…` opens a challenge link and `/studio?replay=…` a saved replay. What cannot be played here is refused with a reason in Thai. The address goes back to `/studio` with the first change.
- `/replays`: the matches saved in this browser, whether each still plays out the same, and buttons to open, share or delete it.
- A search ends when the matchup changes, when an export starts and when the page is left. An export holds the preview, which then draws nothing.
- Tests for the studio's helpers and its scouting runs, and a server render of `/`, `/studio` and `/replays` with every browser global set to throw. The content-id scan covers `src/components/studio/`.
- Tests that pin how an emoji seed plays and hashes, and that the validators refuse a directory outside their roots.

### Changed

- `ArenaView` takes `director` and `paused`. It paints the line under the arena, the hook headline and the watermark with the exporter's own painter, so `/arena` now shows that line in bold, as a clip does.
- The home page leads to the studio, with links to the replays and the arena bench.
- `/arena` and the studio share their buttons, switches and choices in `src/components/ui/controls.tsx`.
- The DOM HUD and the painted one share their sizes and the winner's wording in `hud-snapshot.ts`.
- `tsconfig.json` leaves out `out/`, where the bundler puts a copy of the worker's source that does not compile on its own.
- The frame loop of `ArenaView` is split into named steps. It draws the same frames.
- The tab list of the studio can take focus from a script or a click. The Tab key still goes to the open tab alone.

### Fixed

- A live recording that fails without an `Error` of its own now always reports one.

### Security

- `validate:maps` and `validate:data` read only inside the repository and the system's temp folder, and exit 1 for any other directory.
- CI installs with `npm ci --ignore-scripts`, so no dependency runs code while it is installed.

#### Known Limitations

- Engine `1.2.0` is verified in V8 only. The JavaScriptCore comparison covered `1.0.0`, and Firefox (SpiderMonkey) has never been run, so cross-browser seed sync is not claimed. See [docs/02](docs/02-tech-stack-and-architecture.md#bounded-caveat-firefox-spidermonkey-not-yet-verified).
- Clip export is not verified in Safari, in Firefox or on phones. That, and end-to-end tests with Playwright, are deferred to Phase 2.

## [0.3.0-m3] - 2026-12-20

`ENGINE_VERSION = "1.2.0"`, unchanged. Old seeds play out the same, and every golden digest is the same: the new events are not part of the checksum.

### Added

- Events for the renderer: `PROJECTILE_SPAWN`, `STATUS_EXPIRED`, `FIELD_SPAWN` and `FIELD_EXPIRE`. `DAMAGE` names the ability behind a hit in `abilityId`.
- Sticker contract in `docs/asset-pipeline.md`, 48 placeholder stickers drawn by `npm run stickers`, and a test that holds any replacement art to the contract.
- `src/render/`: PixiJS v8 arena with a sticker rig, map layers, hazard telegraphs, ability effects, camera shake and hitstop. It only reads the match state.
- Thai HUD, combo text, winner banner and a TikTok safe-zone guide, as DOM and Canvas 2D over the stage.
- `/arena`: a test bench for any seeded launch match, with pause, single step and three speeds.
- The 90s arcade intro in `src/studio/`, 1.8 s before every match: a light runs round all eight portraits like a fruit machine and slows into the picks, then a diagonal VS card slams down with stickers, nicknames and three badges each. The seed decides the run, every move lands on a whole frame, and the painter draws any moment from its time alone, ready for the M4 exporter.
- Badges read from the data: species, home turf, and what each fighter does to the other side.
- Meme cut-ins: a comic strip with the move's Thai name for a cinematic telegraph, such as the Golden Dome UFO, and `ล้างบัฟ!` for a purge. Other arena text makes way while one shows.
- `src/audio/`: every sound built from tones and noise, with no audio files. Each takes a `BaseAudioContext` and a start time, so the M4 exporter can render the soundtrack offline from the same calls. A tick plays each sound once at most, and a limiter keeps an eight-fighter brawl from clipping.
- A hazard's warning stage sounds a horn, as docs/05 §1 asks.
- `/arena` switches for the intro and for sound. Reduced motion lights the picks at once and drops the shake and the wipes.
- Tests for the intro, the cut-ins and the sounds, a WCAG 2.1 contrast check of every color pair, and a server render of `/arena`.

### Changed

- Tests may take 15 seconds each, for slow CI runners.
- HP, charge and stack meters sit on an ink track, and the clock turns hazard yellow when the ring closes. The putty track and the white-on-vermilion clock were below WCAG contrast.
- The focus ring adds an ink ring inside the marigold one, which alone was too faint on paper.
- `<html>` and `<body>` ignore attributes that browser extensions add before hydration. Nothing else does.

## [0.2.0-m2] - 2026-12-20

`ENGINE_VERSION = "1.2.0"`. Seeds from `1.0.0` play out differently, and all golden digests are new.

### Added

- Ability engine in `src/core/gas/`: tag matching, stat and damage pipeline, 4 stacking policies, crowd-control limits, summon caps, target priority and team synergies.
- Abilities in the simulation: telegraphed casts, event reactions, deployed zones, trails, dashes, volleys, guards, blinks with decoys, and summons.
- Schemas for `grant_guard`, `blink_decoy`, `trail`, `hp_threshold`, `on_wall_bounce`, taunts, aim deflection and synergies.
- `createMatch` accepts `abilities`, `statuses`, `synergies` and `zoneEffects`, and rejects data with broken references.
- Zone effects: terrain rules for everyone in a zone, and `excludeTags` on any modifier. `zone.water` slows whoever does not belong in water.
- Launch content in `src/data/`: 8 fighters with their abilities and statuses, 4 synergies and 4 maps, loaded by `loadGameContent()`.
- `npm run validate:data`, which also runs in CI and before every build.
- `npm run balance`, which plays every pair of fighters on every duel map and fails if a win rate leaves 45–55%.

### Changed

- Bounces outside the ring bend 45% toward the arena center.
- Damage rolls get a small boost after five unlucky ones.
- `RosterEntry` lists `abilities` and a `primaryActiveId` in place of one active and one passive id.
- Hazard immunity covers nested tags.

### Fixed

- `checksum()` includes field names. Two definitions that set different optional fields could hash the same.
- A cast whose effects all need tags its target lacks no longer uses up that target's guard or sets off `on_dodge`.

### Known Limitations

- Engine `1.2.0` is verified in V8 only. The JavaScriptCore comparison covered `1.0.0`, and Firefox (SpiderMonkey) has never been run, so cross-browser seed sync is not claimed. See [docs/02](docs/02-tech-stack-and-architecture.md#bounded-caveat-firefox-spidermonkey-not-yet-verified).

## [0.1.0-m1] - 2026-12-20

`ENGINE_VERSION = "1.0.0"`

### Pre-M2 Governance & SSOT Hygiene

No change to the simulation: every M1 golden digest is the same.

#### Added

- CI workflow: typecheck, tests, map validation and build.
- `README.md`, `AGENTS.md`, `CLAUDE.md`, `CHANGELOG.md`, `LICENSE`, `.nvmrc`, `.editorconfig`.
- M2 rulings locked in the specs: `src/core/` layer order, dot-boundary tag matching, `RosterEntry` ability list, taunt limits, decoy exemption from summon caps, ring bounce blend, and the four launch map files.

#### Changed

- The M1 delegation prompt moved to `docs/prompts/` as an archive.
- Specs now agree with the code and each other on collision sweeps, math modules, summon cap names and the launch map count.

#### Fixed

- `checksum()` throws a `TypeError` on a `Map`, `Set`, `Date` or class instance. It used to hash a `Map` or `Set` as if it were empty.

### M1 Kernel (`05d7227`) and Spec Sync (`4782c64`)

#### Added

- Deterministic NvN physics kernel: seeded random streams, swept collisions, wall-slam, pinball chains, shrinking ring and state checksums.
- Schemas for roster, abilities, statuses, maps, rulesets and matches, plus the `standard_balanced` and `chaos_tiktok` rulesets.
- 4-layer map loader and validator (`npm run validate:maps`).
- Tests for determinism, mirror symmetry, tunneling and core purity.

#### Changed

- Specs updated with the M1 audit results, baseline constants and first M2 rulings.

#### Known Limitations

- Identical checksums are verified in V8 and JavaScriptCore only. Firefox (SpiderMonkey) is expected to match but has never been run, so Firefox seed sync is not claimed. See [docs/02](docs/02-tech-stack-and-architecture.md#bounded-caveat-firefox-spidermonkey-not-yet-verified).
