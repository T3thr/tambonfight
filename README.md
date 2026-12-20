# TambonFight (ตำบลไฟต์)

A physics auto-battler where Thai street archetypes and animals clash in neighborhood arenas, built for vertical clips. Matches are fully deterministic: the same seed always plays out the same way.

## Status

**Phase 1 (M1–M4) is complete: `v1.0.0`.**

| Milestone | Scope | State |
| :--- | :--- | :--- |
| **M1** | Deterministic physics kernel, map validator | Done (`v0.1.0-m1`) |
| **M2** | Battle system, 8 fighters, 4 launch maps, balance runner | Done (`v0.2.0-m2`) |
| **M3** | PixiJS arena, sticker fighters, arcade intro, sound | Done (`v0.3.0-m3`) |
| **M4-A** | Seed scout, challenge links, MP4 export, replay storage | Done (`v1.0.0`) |
| **M4-B** | The 3-tab clip studio and the saved replays page | Done (`v1.0.0`) |
| **Phase 2** | Online rooms, AI art pack in place of the placeholder stickers, cross-browser CI | Next |

| Page | What it does |
| :--- | :--- |
| `/studio` | Draft a match, direct the clip, scout seeds for highlights and export 1080 × 1920 video |
| `/replays` | Matches saved in this browser, to open again, share or delete |
| `/arena` | Test bench: one match, with play, pause and single step |

Sound starts after the first click or key press. The fighter art is a placeholder.

Export writes MP4 through WebCodecs. Where the browser cannot, it records the clip live instead, and the tab has to stay in front.

## Quickstart

Needs Node 22.12 or newer (`nvm use` picks it up from `.nvmrc`).

```bash
npm ci
npm run dev
```

Then open `http://localhost:3000/studio`.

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
