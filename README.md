# TambonFight (ตำบลไฟต์)

A physics auto-battler where Thai street archetypes and animals clash in neighborhood arenas, built for vertical clips. Matches are fully deterministic: the same seed always plays out the same way.

## Status

| Milestone | Scope | State |
| :--- | :--- | :--- |
| **M1** | Deterministic physics kernel, map validator | Done (`v0.1.0-m1`) |
| **M2** | Battle system, 8 fighters, 4 launch maps, balance runner | Battle system built, content next |
| **M3** | PixiJS arena, sticker fighters, arcade intro | Planned |
| **M4** | Clip studio and MP4 export | Planned |

There is no playable screen yet, only the headless engine and its tests.

## Quickstart

Needs Node 22.12 or newer (`nvm use` picks it up from `.nvmrc`).

```bash
npm ci
npm run dev
```

## Verify

```bash
npm run typecheck
npm test
npm run validate:maps
npm run build
```

CI runs the same four on every pull request and every push to `main`.

## Documentation

- [docs/README.md](docs/README.md): specs, locked decisions and milestones. Start here.
- [AGENTS.md](AGENTS.md): rules for coding agents
- [CHANGELOG.md](CHANGELOG.md): release history

## Parody Disclaimer

ตัวละครและสถานที่ทั้งหมดเป็นเรื่องสมมติเพื่อความบันเทิง (Parody)

All characters and places are fictional and made for entertainment.

## License

Copyright (c) 2026 T3thr. All Rights Reserved. Private and proprietary; see [LICENSE](LICENSE).
