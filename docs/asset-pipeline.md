# Asset Pipeline: Fighter Stickers

The contract for every fighter image, placeholder or final. The renderer knows only this page, so an art pack that follows it replaces the placeholders file for file, with no code change.

Why stickers and not balls: [01 — Visual Character Representation](./01-vision-and-roster.md#visual-character-representation-critical).

## 1. Files

```text
public/sprites/fighters/<id>/<state>.png
```

- `<id>` is the roster id in `src/data/roster/*.json`.
- 8 fighters × 6 states = 48 files. A missing file is an error, not a fallback.
- A sticker set stays at these six states. `walk` and `turn` exist only on a fighter with a puppet rig (§9).

| State | When the arena shows it | What the picture has to say |
| :--- | :--- | :--- |
| `idle` | Moving around with nothing going on | Who this is, in a tenth of a second |
| `charge` | An ability's telegraph is showing | Winding up: braced, teeth gritted |
| `hit` | Just took a hit, or is stunned | Ouch: eyes shut, thrown back |
| `skill` | Just cast an ability | The signature move at its peak |
| `win` | Its team has won | Proud and happy |
| `ko` | Knocked out | Flat on its back, crossed eyes |

## 2. Canvas and Framing

| Rule | Value |
| :--- | :--- |
| Format | PNG, 8-bit RGBA, transparent background, sRGB |
| Canvas | `512 × 512` |
| Transparent margin | At least `32px` on all four sides, marks such as stars and sweat included |
| Ground line | `y = 440`. Feet, wheels or landing gear rest on it. In `win` a character may jump off it |
| Pivot | `(256, 440)`: the renderer turns, squashes and places the sticker about this point, and puts the shadow under it |
| Facing | Right. The renderer flips the image for a fighter moving left |
| Outline | One closed contour in `#141418`, `16–20px` thick, all the way around |
| Size | The same scale in all six states. A character must not grow or shrink with its mood |

- **Never crop to a circle,** and do not draw the character inside a ball, badge or frame. The circle is the hitbox and stays invisible.
- **No white die-cut border, shadow or glow in the file.** The renderer adds the team-colored edge, the white hit pop and the ground shadow from the image's own alpha.
- **No lettering.** The image is mirrored half of the time, and Thai text belongs to the DOM and Canvas 2D overlay.
- **No half-transparent areas** beyond the anti-aliased edge: they turn grey when the sticker flashes white.

The renderer scales the whole canvas from the fighter's hitbox radius. A character that fills less of its canvas looks smaller in the arena.

### Sticker Art Direction & Unslop Standard

The direction is authentic **Thai Gag Comic (สาย A)**. Every pose holds these five rules:

1. **Complexity budget and the `166px` squint test.** Shrunk to `166px`, the sticker still reads. At most 2–3 flat tones per material, at least `60%` clean flat planes, fur and scales suggested by a few strokes rather than rendered.
2. **Thai gag shape language.** Bold, expressive, cheeky Thai street and folk comedy energy: pushed poses, rubbery faces, a joke in the situation. Steer away from the generic cute, Shiba or AI-doll look. Each fighter keeps a distinct silhouette when filled in black (§3).
3. **Saturation cap.** Base colours at `S ≈ 45–75%`, at most 4–5 main colours, peak saturation saved for the hero prop.
4. **Line-weight hierarchy `1:2.5`.** Thin, tinted interior lines inside one bold `#141418` outer contour.
5. **Prompt hygiene.** Prompts name concrete Thai props (enamel bowl with a red flower, red cloth chin strap, checked waist cloth) and the pose. They carry no style-soup buzzwords, and no `grain`, `halftone`, `glow` or `drop shadow` inside the sprite: the renderer adds rim, pop and shadow.

Adapted from unslop by Damir Sokolovsky (@heydamir), CC BY 4.0.

## 3. Launch Roster Brief

Each needs its own silhouette. Filled in black, all eight must still be told apart.

| ID | Silhouette | Props |
| :--- | :--- | :--- |
| `temple_dog` | Four legs, curled tail, one ear up and one down | Stray: bare neck, no collar or bell. U-notched enamel bowl as a helmet, red-and-green folk flower decal, red cloth chin strap tied under the chin |
| `bandit_cat` | Slim and upright, tall ears, long S-shaped tail | Bandit mask, checked scarf, stolen mackerel |
| `ufo_master` | Wide saucer, pear-shaped alien head | Gold stage jacket, oversized wooden mallet |
| `bouncy_hippo` | Low loaf of a body, huge snout | Pink plastic water dipper on its head |
| `checkpoint_cop` | Round belly, peaked cap | Traffic baton, rubber cone, dark glasses |
| `village_chief` | Very wide hat brim, gun held across | Checked waist cloth, white moustache, short shotgun |
| `alley_rider` | Two wheels and a big round helmet | Orange vest, small scooter |
| `canal_monitor` | Long low body, raised neck, thick tail | Gold chain, pond weed on its head, forked tongue |

## 4. Summons and Decoys

They have no files of their own. The renderer draws them from their owner's stickers, and tags and data decide how:

| Unit | Recognized by | Look |
| :--- | :--- | :--- |
| Pack clone | Carries its owner's tags | Owner's sticker at its own hitbox size, darkened to a shadow |
| Bodyguard | `trait.protector` | Owner's sticker at its own hitbox size, with a small shield at its feet |
| Decoy | `summon.decoy` | Owner's sticker at full size, pale and see-through, with a dashed ring at its feet |

- A summon is always smaller than its owner. Only a decoy matches it, because it is meant to fool the eye for a moment.
- Every unit keeps its team's edge color.
- A promoted summon shows one pip per rank.

## 5. Safe Parody Check

Go through this list for every image before it is merged. One "no" sends it back. Policy: [01 — Safe Parody](./01-vision-and-roster.md#safe-parody-100-policy).

- [ ] Nobody could name a real person from the face, hair, clothes or pose, and no photo of one was used as a source or a prompt.
- [ ] No animal is a portrait of a famous real one. The hippo is a type, not a celebrity.
- [ ] No real temple, zoo, park or building can be recognized.
- [ ] No logo, brand, plate number, unit badge or rank insignia, real or nearly real. The cop's star and the rider's vest stay blank and generic.
- [ ] No religious figure, statue, amulet, robe or ritual object. `ufo_master` wears a show jacket and flies a saucer, and nothing about it reads as a monk.
- [ ] No flag or national emblem, even by accident: check plain circles and stripes.
- [ ] Nobody is mocked for their body, accent, job or faith. The joke is the situation.
- [ ] The shotgun stays a cartoon prop: no real model, no blood, no aiming at the viewer.

## 6. Check the Files

```bash
npx vitest run tests/stickers.test.ts
```

It opens every file and checks the format, size, margin, ground line, outline and that no two states are the same picture. It cannot judge likeness or taste. Section 5 is for a person.

## 7. Placeholders

The current 48 files are drawn by code in [scripts/stickers/](../scripts/stickers/fighters.ts):

```bash
npm run stickers
```

The script overwrites `public/sprites/fighters/`. Once the art pack has landed, delete the script and its folder so that nobody overwrites the real art.

## 8. Process Raw Art

[scripts/process-stickers.ts](../scripts/process-stickers.ts) turns six raw poses (`--in`) or one 3 × 2 concept sheet (`--sheet`) into contract stickers; its header lists the flags. Dry-run with `--out` outside `public/`, check the telemetry, then run §6.

- Chroma screens (`#FF00FF`, `#00FF00`) also lose enclosed screen-coloured pockets and get despilled. Paper backgrounds lose only background reachable from the edge, so cream art inside the ink stays opaque, and so does any enclosed patch of paper.
- `--min-island-ratio 0.01` drops a sheet's detached motion lines; they would otherwise swell into phantom rims.

## 9. Hybrid Paper-Puppet Rig (Optional)

A fighter may also have a puppet: loose parts on joints that replace its sticker in the live arena and in exported clips. Its six stickers stay required, because the DOM and every Canvas 2D surface draw those. A fighter without a puppet needs nothing here.

| What | Where |
| :--- | :--- |
| Rig: parts, joints, draw order, motion | `src/data/puppets/<id>.json`, listed in [index.ts](../src/data/puppets/index.ts), whose schema explains every field |
| Parts | `public/sprites/puppets/<id>/<part>.png`, trimmed, alpha only 0 or 255, exactly the parts the rig names |

**Behaviors.** The first one that applies is shown:

| `RigBehavior` | When |
| :--- | :--- |
| `ko`, `win`, `skill`, `hit`, `charge` | As in §1. A stun shows `hit` and ranks above `charge` |
| `turn` | For 10 ticks after a wall bounce or a change of facing |
| `walk` | Moving under its own power |
| `idle` | None of the above |

**Adding a puppet:**

1. Draw the parts on a chroma screen, facing right, apart from each other. Round off each limb where it meets the body, so that it can turn without opening a gap. Draw every head expression at the same size.
2. Cut each sheet with [process-puppet.ts](../scripts/process-puppet.ts), naming the parts in reading order. The heads of the Pilot:

   ```bash
   npx tsx scripts/process-puppet.ts --fighter temple_dog --sheet ~/Downloads/tambonfight-raw/temple_dog/parts_heads.jpeg --parts head_idle,head_bark,head_hit,head_ko
   ```

3. Write the rig in the canvas pixels of §2: feet on `y = 440`, and as tall as the fighter's `idle` sticker, so that it keeps its size between the intro and the fight.
4. Run `npm run validate:data` and `npx vitest run tests/stickers.test.ts tests/render.test.ts`, then compare the resting pose with the fighter's hero art in `/arena`.

- **The renderer draws the ink contour and the team edge** around the whole puppet, so parts carry only their own thin line.
- **`front`** draws a region of a part again on top of what covers it: ears through the notches of a helmet, or fur over the top of a leg to hide its joint.
- **Motion** is `base + swing · sin(…)` on the `time` or the `stride` clock. Put a gait on `stride`, so that the feet keep pace with the fighter.
