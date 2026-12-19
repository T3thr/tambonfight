# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Dates are ISO 8601.

Release tags version the repository. `ENGINE_VERSION` versions the simulation and changes only when old seeds play out differently.

## [Unreleased]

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
