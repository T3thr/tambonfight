# 01 — Vision, Safe Parody Policy & Launch Roster

## Concept
**TambonFight (ตำบลไฟต์)** is a deterministic, TikTok-first NvN physics auto-battler featuring iconic Thai street archetypes, animals, and meme-inspired parody fighters clashing inside Thai neighborhood arenas.

## Visual Character Representation (CRITICAL)
**Characters are NOT balls.**
- Every fighter is rendered as an **AI-generated or hand-illustrated cartoon PNG sticker sprite** (bold dark ink outline, transparent background, expressive face, distinct silhouette) with procedural animation:
  - Squash & stretch on bounce/impact
  - Velocity-based tilt / lean & facing flip
  - Hit-flash, white outline pop, shadow ellipse grounded beneath the sticker
  - Expressive swap states (`idle`, `charge`, `hit`, `skill`, `win`, `ko`)
- **Circle / Capsule is ONLY the hidden physics hitbox** inside `src/core/sim`. Never force sprite artwork into a circular crop on the canvas (circular portraits are only optional in HUD slots / VS chips).

## Safe Parody 100% Policy
- **Zero** real people's names, real photographs, real temple/organization names, corporate trademarks, or literal religious icons.
- All meme references are transformed into **fictional Thai parody / sci-fi / folk-comic nicknames and archetypes**.
- Display a subtle, non-intrusive disclaimer in the app footer/about modal: *"ตัวละครและสถานที่ทั้งหมดเป็นเรื่องสมมติเพื่อความบันเทิง (Parody)"*.
- Avoid depicting religious figures disrespectfully; frame sensitive parodies clearly as **sci-fi/alien/comedy fiction** (e.g., *ท่านจานบิน* as a golden-robe space alien commanding a flying dome saucer).

## Launch Roster: 8 Fighters (4 Animals : 4 Humans)

Balanced 50/50 split between `species:animal` and `species:human` so species-targeted passives and team drafts stay fair. Exact combat numbers live in `src/data/roster/*.json` and are tuned via headless balance runner (`target: 45%–55%` win rate on `standard_balanced`).

| # | ID | Thai Display Name | Species | Tags | Role | Active Skill | Passive Skill | Counter / Synergy |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `temple_dog` | **หมาวัด** | `animal` | `temple`, `street`, `pack` | Bruiser / Summoner | **เห่าเรียกพวก (Shadow Pack):** Summons 2–3 fragile fast pack clones that swarm the target (subject to Summon Governance cap & merge/refresh) | **รู้คุณข้าวก้นบาตร:** `temple_dog`'s own attacks deal `-25%` damage to targets with tag `temple` (pack clones are exempt); minor regen inside `zone:temple` | Strong vs isolated single-target foes; weak vs AoE clear (`village_chief`, `ufo_master`) |
| 2 | `bandit_cat` | **แมวเป้า** | `animal` | `street`, `night`, `trickster` | Evasive Skirmisher | **เก้าชีวิตทรงโจร:** Arms evade for next incoming hit → speed burst → empowered counter on next contact | **สวบมือทาส:** `+20%` damage vs `species:human` (stacks multiplicatively on revenge counter window) | Assassin vs humans & big slow ultimates |
| 3 | `ufo_master` | **ท่านจานบิน** | `human` *(alien-disguised)* | `temple`, `scifi`, `wealth` | Stack-to-Ultimate / Artillery | **ค้อนชิตัง เม ...โป้ง!:** Heavy hammer swing; each hit grants `+1 stack:merit`. At `4 stacks` (overflow trigger), summons a **Golden Dome UFO** firing telegraphed beam volleys across the arena | **หนีหายไร้ร่องรอย:** Once per match at `HP ≤ 35%`, drops smoke decoy and blinks to a safe symmetric position | Late-game bomb; weak vs rush/CC before reaching 4 stacks; synergizes with protector tanks (`bouncy_hippo`) |
| 4 | `bouncy_hippo` | **เหมงดู้** | `animal` | `zoo`, `star`, `water` | Protector / Counter-Tank | **พี่สาวชาวเน็ตช่วยด้วย!:** Calls 2 fan/keeper bodyguards (capped) that intercept enemy projectiles and bump aggressors away | **ขี้เหวี่ยงแต่ขี้อ้อน:** Builds `rage` on consecutive hits to increase bounce impulse; briefly taunts nearby `zoo`/`human` foes onto itself, while its guards draw everyone else as protectors | Protects `ufo_master`; counters ranged/projectile spam |
| 5 | `checkpoint_cop` | **ผู้หมวดตั้งด่าน** | `human` | `law`, `street`, `checkpoint` | Area Control / Dispel | **ตั้งด่านกวดขัน:** Deploys wide rubber cones & steel barricade zone; crossing enemies suffer **Root (2.0s)**. Enemies carrying `status:intoxicated` are **Purged of ALL `tag:buff` statuses** + bonus damage | **ใบสั่งติดมือ:** Enemies under `hard_cc` gain `-30%` skill charge; barricade radius expands inside `zone:road` | Hard-counters `alley_rider` & buff stacks; **signature combo with `canal_monitor`** |
| 6 | `village_chief` | **กำนันปืนโต** | `human` | `village`, `weapon`, `shotgun` | Knockback / Wall-Slam Breaker | **ลูกซองสั้นสั่งสอน:** Fires 5-pellet cone blast with high impulse knockback + **Stun (1.0s)**; bonus **Wall-Slam** damage if target slams an obstacle/wall | **หวงพื้นที่:** Gains `+20%` damage while a nearby ally has `HP < 40%` (works with summons/teammates) | Clears `temple_dog` pack & `bouncy_hippo` guards; lethal in narrow alleys |
| 7 | `alley_rider` | **พี่วินปากซอย** | `human` | `street`, `vehicle`, `fast` | Flanker / Team Speed Buffer | **ซอกแซกปาดหน้า:** High-speed curved/ricochet dash (uses swept CCD) leaving a **Slipstream** trail giving allies `+25%` speed | **เจ้าถิ่นรู้ทาง:** Bonus speed in `zone:alley`; extra skill charge per wall ricochet | Enables fast dive comps (`alley_rider` + `temple_dog`); hard-countered by `checkpoint_cop` |
| 8 | `canal_monitor` | **น้องทอง (เจ้าสระ)** | `animal` | `park`, `amphibian`, `toxin` | Debuff / Terrain Bruiser | **ฟาดหางน้ำครำ:** Creates a toxic canal puddle applying `slow` and `status:intoxicated` (deflects enemy aim/bounce vector by `±25°` deterministically via seeded roll) | **หนังเหนียวเดินอืด:** `-40%` duration/strength of `root`/`slow` + minor regen inside `zone:water` | **Combo partner for `checkpoint_cop`** (applies `intoxicated` → cop purges all buffs!) |

## Cultural Grounding Notes
- **หมาวัด:** Rooted in the Thai idiom *"ดอกฟ้ากับหมาวัด"* and real cultural view of humble temple dogs that tolerate templegoers peacefully.
- **แมวเป้า:** Combines Isan folklore (wild/fiery spirit cat) with modern Thai TikTok meme usage (mischievous/bossy "gangster" house cats biting their owners).
- **เหมงดู้:** Fictionalized parody of Thailand's viral energetic pygmy hippo archetype (bouncy, feisty, playful leg-nipping, adoring fans).
- **กำนันปืนโต:** Classic Thai cinema/TV comedy archetype of the overprotective shotgun-wielding village elder/father-in-law.
- **ท่านจานบิน:** Sci-fi parody of viral "โป้ง รวย" chant memes (Pali origin *ชิตัง เม* = "I have conquered [greed/desire]"), strictly rendered as a cartoon alien saucer captain.
- **น้องทอง (เจ้าสระ):** Iconic urban-park-style water monitor lizard — tough, amphibious, unapologetically territorial.
- **พี่วินปากซอย & ผู้หมวดตั้งด่าน:** Everyday Thai street legends whose collision ("วินเจอตั้งด่าน") creates instant comedy gold for TikTok viewers.

## Season 2 Expansion Ideas (Deferred)
`somtam_chef` (`food`/`market`, spicy team buff), `delivery_rider` (`vehicle`, healing drop), `fortune_teller` (`mystic`, random seeded global omen), `security_guard` (`village`, barrier-arm projectile reflect).
