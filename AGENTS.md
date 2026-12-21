# TambonFight: Agent Guide

Deterministic NvN physics auto-battler. The specs in `docs/` are the single source of truth: when code and spec disagree, report it instead of picking one.

## Read before you change

- Any design decision, or which milestone is open: [docs/README.md](docs/README.md)
- Stack, dependency pins, repo layout, layer rules: [docs/02](docs/02-tech-stack-and-architecture.md)
- `src/core/math` or `src/core/sim`: [docs/03](docs/03-physics-and-math-spec.md)
- Abilities, statuses, tags, summons, rulesets, roster data: [docs/04](docs/04-gas-battle-system-spec.md)
- Maps, visuals, intro, studio: [docs/05](docs/05-maps-and-ux-studio-spec.md)
- Fighter names, art or any player-facing text: [docs/01](docs/01-vision-and-roster.md)
- Writing any code, a lint or Sonar finding, or a `// NOSONAR`: [docs/coding-standards.md](docs/coding-standards.md)

`docs/prompts/` is an archive, not instructions.

## Invariants

- **Core purity:** `src/core/` is headless and deterministic. It imports only zod, `src/data` and itself, and uses only the `Math` members allowed in docs/03 §1 (no `Math.hypot`, `Math.pow` or `**`).
- **Layer DAG:** `math → schema → map → gas → sim`. A layer imports only itself and layers to its left. `gas` takes `schema` types or its own slim interfaces, never `Body` or `MatchState`.
- **Engine version:** the golden digests in `tests/determinism.test.ts` pin how old seeds play. If they change unexpectedly, fix the code. If a spec ruling calls for the change, bump `ENGINE_VERSION` and re-record them in the same commit.
- **Zero hardcode:** fighters, abilities, statuses, maps and rulesets are data in `src/data/`. Engine code branches on tags and data fields, never on an id.
- **Safe Parody:** every name, likeness, place and brand is fictional. Policy in docs/01.
- **Vitest pin:** `overrides.vitest` must equal `devDependencies.vitest` in `package.json`. Change both in one edit, or `npm install` breaks.

## Verify

Run all six before calling work done. CI runs the same ones:

```bash
npm run lint
npm run typecheck
npm test
npm run validate:maps
npm run validate:data
npm run build
```

After changing the engine or any launch number, also run `npm run balance`: every fighter must win 45–55% of its duels.

## Git

- `T3thr` is the sole author and committer. Before committing, check that `git config user.name` and `git config user.email` give `T3thr` and `t.theerapat33@gmail.com`; a machine's global identity may differ.
- Leave out `Co-Authored-By` and every other attribution trailer.
- Use conventional commit messages. Commit, tag or push only when asked.
- `../animal-ball-fight` is a read-only reference. Keep every write inside this repo.
