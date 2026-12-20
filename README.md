# TambonFight (ตำบลไฟต์)

A physics auto-battler where Thai street archetypes and animals clash in neighborhood arenas, built for vertical clips. Matches are fully deterministic: the same seed always plays out the same way.

## Status

| Milestone | Scope | State |
| :--- | :--- | :--- |
| **M1** | Deterministic physics kernel, map validator | Done (`v0.1.0-m1`) |
| **M2** | Battle system, 8 fighters, 4 launch maps, balance runner | Done (`v0.2.0-m2`) |
| **M3** | PixiJS arena, sticker fighters, arcade intro, sound | Done (`v0.3.0-m3`) |
| **M4-A** | Seed scout, challenge links, MP4 export, saved replays (no page yet) | Built, not released |
| **M4-B** | The 3-tab clip studio | Next |

`/arena` is a test bench: pick a mode, map, ruleset, seed and fighters, then play, pause or step through the match. It opens with the 1.8 s arcade intro, and sound starts after the first click or key press. Both have switches. The fighter art is a placeholder.

## Quickstart

Needs Node 22.12 or newer (`nvm use` picks it up from `.nvmrc`).

```bash
npm ci
npm run dev
```

Then open `http://localhost:3000/arena`.

## Verify

```bash
npm run typecheck
npm test
npm run validate:maps
npm run validate:data
npm run build
```

CI runs the same five on every pull request and every push to `main`.

`npm run balance` plays about 5,000 duels and fails if a fighter's win rate leaves 45–55%. It takes a minute or two, so CI does not run it.

## Documentation

- [docs/README.md](docs/README.md): specs, locked decisions and milestones. Start here.
- [AGENTS.md](AGENTS.md): rules for coding agents
- [CHANGELOG.md](CHANGELOG.md): release history

## Parody Disclaimer

ตัวละครและสถานที่ทั้งหมดเป็นเรื่องสมมติเพื่อความบันเทิง (Parody)

All characters and places are fictional and made for entertainment.

## License

Copyright (c) 2026 T3thr. All Rights Reserved. Private and proprietary; see [LICENSE](LICENSE).
