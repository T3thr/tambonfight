# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Dates are ISO 8601.

Release tags version the repository. `ENGINE_VERSION` versions the simulation and changes only when old seeds play out differently.

## [Unreleased]

`ENGINE_VERSION` stays `"1.2.0"`, and every golden digest is the same: the new events are not part of the checksum.

### Added

- Events for the renderer: `PROJECTILE_SPAWN`, `STATUS_EXPIRED`, `FIELD_SPAWN` and `FIELD_EXPIRE`. `DAMAGE` names the ability behind a hit in `abilityId`.
- Sticker contract in `docs/asset-pipeline.md`, 48 placeholder stickers drawn by `npm run stickers`, and a test that holds any replacement art to the contract.
- `src/render/`: PixiJS v8 arena with a sticker rig, map layers, hazard telegraphs, ability effects, camera shake and hitstop. It only reads the match state.
- Thai HUD, combo text, winner banner and a TikTok safe-zone guide, as DOM and Canvas 2D over the stage.
- `/arena`: a test bench for any seeded launch match, with pause, single step and three speeds.

### Changed

- Tests may take 15 seconds each, for slow CI runners.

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
