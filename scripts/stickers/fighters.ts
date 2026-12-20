import {
  at,
  box,
  checked,
  dot,
  eyes,
  GOLD,
  INK,
  limb,
  line,
  mouth,
  oval,
  patch,
  shape,
  star,
  type PerState,
  type State,
  type Sticker,
} from "./parts";

const SKIN = "#E5AE7C";
const WHITE = "#F6F1E6";
const RED = "#E03A32";

const shoe = (x: number, y: number, fill: string) => shape(`M${x - 22} ${y} Q${x - 24} ${y - 26} ${x} ${y - 26} Q${x + 34} ${y - 22} ${x + 34} ${y}Z`, fill);

/** หมาวัด: a scruffy village dog on four legs, with an enamel bowl for a helmet. */
function templeDog(s: State): Sticker {
  const fur = "#CB8F52";
  const dark = "#5A3A2A";
  const tail: PerState<string> = {
    idle: "M124 322 C70 306 66 238 112 232 C142 230 142 262 118 264",
    charge: "M124 322 C62 326 40 270 72 244",
    hit: "M124 330 C92 344 84 372 104 396",
    skill: "M124 316 C74 286 72 232 92 196",
    win: "M124 316 C60 300 50 226 100 212 C136 206 140 244 112 248",
    ko: "M124 330 C92 344 80 366 92 396",
  };
  const step = s === "skill" ? 16 : 0;
  const leg = (x: number, shift: number) => limb(`M${x} 372 L${x + shift} 420`, fur, 30) + oval(x + shift + 6, 428, 22, 12, WHITE);
  return {
    head: { x: 322, y: 190, reach: 104 },
    art:
      limb(tail[s], fur, 22) +
      leg(164, -step) +
      leg(296, step) +
      shape("M126 336 C112 268 186 246 254 254 C330 258 356 302 342 358 C334 396 292 404 236 402 C166 402 136 384 126 336Z", fur) +
      patch("M182 392 C206 366 268 366 300 390 C262 400 218 400 182 392Z", "#EBC48F") +
      patch("M150 290 C172 268 206 266 214 282 C204 304 168 310 150 290Z", dark) +
      leg(200, -step * 0.4) +
      leg(330, step * 1.3) +
      shape("M222 222 C216 150 262 120 320 122 C372 124 400 152 402 192 C440 194 456 216 450 244 C442 280 398 292 350 290 C276 292 228 270 222 222Z", fur) +
      patch("M356 234 C362 204 410 194 440 212 C452 230 442 262 416 272 C380 282 350 264 356 234Z", dark) +
      patch("M346 150 C372 142 398 158 398 190 C380 206 350 200 342 178Z", dark) +
      shape("M248 168 L214 84 L292 128Z", fur) +
      patch("M248 152 L232 106 L274 132Z", "#E9A79B") +
      shape("M374 136 C396 104 434 112 440 162 C418 170 392 162 374 136Z", dark) +
      shape("M252 138 C256 78 300 60 338 64 C376 68 394 98 388 142 C346 124 294 124 252 138Z", "#F4F1EA") +
      line("M252 138 C294 122 346 122 388 142", 15, "#2E6FB5") +
      line("M246 140 C292 116 348 116 394 144", 5) +
      box(288, 46, 66, 18, 7, "#F4F1EA") +
      [[310, 92], [326, 92], [305, 106], [331, 106], [318, 114]].map(([x, y]) => dot(x!, y!, 8, "#F08FA5")).join("") +
      dot(318, 102, 6, GOLD) +
      patch("M338 108 q18 -12 26 0 q-14 10 -26 0Z", "#4F9A5B") +
      eyes(s, { left: [312, 184], right: [374, 178], r: 22 }) +
      oval(440, 208, 17, 13, INK, 2) +
      dot(434, 203, 4, "#FFFFFF") +
      mouth(s, 396, 246, 64) +
      limb("M232 262 C262 296 318 300 350 292", RED, 14) +
      oval(298, 308, 15, 16, GOLD) +
      line("M298 310 V318", 6),
  };
}

/** แมวเป้า: a lean night cat upright on its hind legs, bandit mask, checked scarf and a stolen mackerel. */
function banditCat(s: State): Sticker {
  const fur = "#4B5063";
  const belly = "#D9DBE2";
  const hand: PerState<[number, number]> = {
    idle: [372, 320],
    charge: [346, 350],
    hit: [352, 372],
    skill: [412, 236],
    win: [372, 214],
    ko: [356, 372],
  };
  const off: PerState<string> = {
    idle: "M220 294 C186 312 178 342 198 360",
    charge: "M220 294 C176 300 162 328 178 346",
    hit: "M220 294 C180 290 160 270 148 252",
    skill: "M220 294 C186 306 162 322 146 344",
    win: "M220 294 C186 280 170 250 172 222",
    ko: "M220 294 C180 290 160 270 148 252",
  };
  const [hx, hy] = hand[s];
  const fishTurn: PerState<number> = { idle: 8, charge: 8, hit: 8, skill: -28, win: -70, ko: 8 };
  const fish = at(
    hx + 6,
    hy,
    fishTurn[s],
    shape("M-66 4 L-92 -20 L-86 4 L-92 28Z", "#6FA3B8") +
      shape("M-72 4 C-46 -28 20 -34 58 0 C24 36 -44 36 -72 4Z", "#8FC0CF") +
      patch("M-58 8 C-30 30 22 28 50 2 C20 12 -30 14 -58 8Z", "#EEF3F2") +
      line("M-50 -4 C-20 -12 10 -12 32 -8", 7, "#E9C94A") +
      dot(40, -5, 5, INK),
  );
  return {
    head: { x: 262, y: 160, reach: 112 },
    art:
      limb(s === "hit" || s === "ko" ? "M216 384 C150 396 112 372 88 330" : "M216 384 C124 398 84 330 122 284 C144 256 118 224 92 238", fur, 22) +
      limb(off[s], fur, 26) +
      limb("M236 372 L228 420", fur, 32) +
      limb("M290 372 L298 420", fur, 32) +
      oval(234, 430, 26, 12, belly) +
      oval(306, 430, 26, 12, belly) +
      shape("M212 262 C196 312 198 366 216 396 C244 408 284 408 310 396 C328 362 326 308 312 262Z", fur) +
      patch("M238 290 C226 332 232 372 246 390 C264 396 280 394 290 388 C300 350 298 316 286 290Z", belly) +
      shape("M170 168 L148 60 L238 108Z", fur) +
      shape("M290 106 L376 62 L354 168Z", fur) +
      patch("M180 138 L166 88 L212 114Z", "#E9A79B") +
      patch("M312 114 L358 90 L346 138Z", "#E9A79B") +
      shape("M158 182 C156 124 206 96 262 96 C318 96 368 124 366 182 C364 238 318 260 262 260 C206 260 160 238 158 182Z", fur) +
      patch("M210 226 C222 200 250 200 268 208 C290 200 320 202 328 226 C318 250 290 256 266 256 C240 256 220 250 210 226Z", belly) +
      patch("M166 158 C196 138 232 144 262 160 C292 144 330 138 358 156 C364 186 344 206 312 202 C290 200 274 192 262 180 C250 192 234 200 212 202 C180 206 160 186 166 158Z", INK) +
      eyes(s, { left: [216, 172], right: [310, 170], r: 23, iris: "#E9C94A", onDark: true }) +
      shape("M254 206 L276 206 L265 218Z", "#E9A79B", 5) +
      mouth(s, 268, 230, 52) +
      line("M184 222 L150 216 M186 234 L154 240 M342 220 L378 212 M342 232 L374 236", 5, belly) +
      checked("scarf", "M198 254 C236 276 292 276 330 252 C338 272 330 292 312 298 C276 308 236 304 214 294 C200 286 194 270 198 254Z", WHITE, RED) +
      checked("knot", "M206 280 C184 286 162 306 152 336 C172 334 190 326 200 314 C204 328 210 336 218 342 C226 322 224 298 206 280Z", WHITE, RED) +
      fish +
      limb(`M306 296 Q${(306 + hx) / 2 + 12} ${(296 + hy) / 2 + 18} ${hx} ${hy}`, fur, 26) +
      oval(hx, hy, 17, 16, belly),
  };
}

/** ท่านจานบิน: an alien saucer captain in a gold stage jacket, swinging an oversized wooden mallet. */
function ufoMaster(s: State): Sticker {
  const skin = "#8CCB9B";
  const gold = "#E8B030";
  const turn: PerState<number> = { idle: 26, charge: -52, hit: 44, skill: 70, win: 22, ko: 50 };
  const mallet = at(
    366,
    282,
    turn[s],
    limb("M0 18 L0 -96", "#A86B3C", 13) +
      box(-52, -150, 104, 62, 12, "#C98A4E") +
      patch("M-48 -146 h16 v54 h-16Z M32 -146 h16 v54 h-16Z", "#8C5730") +
      line("M-32 -148 V-90 M32 -148 V-90", 6) +
      star(0, -119, 17),
  );
  const raised = "M196 292 C158 270 142 238 148 206";
  const flung = "M196 292 C160 286 138 262 126 236";
  const lowered = "M196 296 C164 306 150 326 160 346";
  const offArm: PerState<string> = { idle: lowered, charge: lowered, hit: flung, skill: lowered, win: raised, ko: flung };
  const off = offArm[s];
  const lit = s === "skill" || s === "win" || s === "charge";
  return {
    head: { x: 254, y: 172, reach: 104 },
    art:
      // Wound up behind the head, or it would hide the face.
      (s === "charge" ? mallet : "") +
      limb("M170 398 L156 430 M342 398 L356 430 M256 406 V432", "#7C8794", 13) +
      shape("M196 402 C210 428 302 428 316 402Z", "#5E6875") +
      limb(off, gold, 26) +
      shape("M188 366 C184 300 206 258 256 256 C306 258 328 300 324 366Z", gold) +
      patch("M236 262 L256 366 L276 262Z", "#B23A32") +
      shape("M196 280 C180 252 182 224 200 206 C212 238 232 256 256 262 C280 256 300 238 312 206 C330 224 332 252 316 280 C298 266 280 264 256 276 C232 264 214 266 196 280Z", "#F6D36B") +
      oval(256, 316, 18, 18, GOLD) +
      limb("M214 104 C204 88 194 80 184 78", skin, 9) +
      limb("M296 104 C306 88 316 80 328 80", skin, 9) +
      oval(182, 76, 13, 13, lit ? GOLD : "#F0808A", 7) +
      oval(330, 78, 13, 13, lit ? GOLD : "#F0808A", 7) +
      shape("M150 158 C150 112 196 94 256 94 C316 94 362 112 362 158 C362 204 306 250 256 252 C206 250 150 204 150 158Z", skin) +
      patch("M172 142 C188 116 222 108 246 108 C214 118 194 130 184 152Z", "#B9E4C0") +
      eyes(s, { left: [214, 160], right: [304, 158], r: 30 }) +
      mouth(s, 262, 218, 54) +
      shape("M74 366 C96 336 180 330 256 330 C332 330 416 336 438 366 C426 400 340 412 256 412 C172 412 86 400 74 366Z", "#A9B4C0") +
      patch("M84 372 C130 392 200 398 256 398 C312 398 382 392 428 372 C408 400 330 408 256 408 C182 408 104 400 84 372Z", "#7C8794") +
      line("M108 352 C160 342 210 340 256 340 C302 340 352 342 404 352", 6, gold) +
      [130, 193, 256, 319, 382].map((x, i) => oval(x, 372 - Math.abs(2 - i) * 2 + 4, 13, 11, lit ? GOLD : "#F6F1E6", 6)).join("") +
      (s === "charge" ? "" : mallet) +
      limb("M314 296 C336 306 354 300 366 284", gold, 26) +
      oval(366, 284, 18, 17, skin),
  };
}

/** เหมงดู้: a loaf-shaped pygmy hippo, all snout, wearing a pink water dipper. */
function bouncyHippo(s: State): Sticker {
  const hide = "#8D8A9B";
  const pink = "#E6A7AE";
  const gapes: PerState<number> = { idle: 0, charge: 0, hit: 14, skill: 40, win: 22, ko: 0 };
  const gape = gapes[s];
  const grin = "M300 254 C340 284 410 284 446 252";
  const lips: PerState<string> = {
    idle: grin,
    charge: "M300 270 C350 254 410 254 444 264",
    hit: grin,
    skill: grin,
    win: grin,
    ko: "M300 262 q18 -12 36 0 t36 0 t36 0 t30 -2",
  };
  const leg = (x: number) => {
    const sides = `M${x - 30} 380 V426 Q${x - 30} 438 ${x - 18} 438 H${x + 20} Q${x + 32} 438 ${x + 32} 426 V380`;
    return patch(`${sides}Z`, hide) + line(sides) + line(`M${x - 8} 428 V436 M${x + 10} 428 V436`, 5);
  };
  return {
    head: { x: 316, y: 190, reach: 118 },
    art:
      limb("M104 318 C80 312 72 330 82 342", hide, 11) +
      leg(152) +
      leg(316) +
      shape("M100 326 C92 248 168 208 256 212 C338 216 388 262 388 328 C388 388 338 412 246 412 C152 412 108 390 100 326Z", hide) +
      patch("M146 392 C180 364 290 364 336 388 C300 406 184 408 146 392Z", pink) +
      leg(204) +
      leg(362) +
      shape("M240 136 C224 112 232 92 254 96 C272 100 278 122 270 142Z", hide) +
      shape("M378 136 C390 108 412 102 424 120 C430 138 414 154 396 156Z", hide) +
      (gape > 0
        ? shape(`M262 262 C270 ${306 + gape} 330 ${332 + gape} 392 ${318 + gape} C436 ${306 + gape} 446 ${280 + gape} 440 252Z`, "#8E1F2B") +
          patch(`M296 ${290 + gape * 0.6} C330 ${280 + gape * 0.5} 392 ${280 + gape * 0.5} 416 ${288 + gape * 0.6} C396 ${312 + gape} 326 ${314 + gape} 296 ${290 + gape * 0.6}Z`, "#F0808A") +
          box(300, 264, 20, 30, 7, "#FFFFFF", 6) +
          box(386, 262, 20, 30, 7, "#FFFFFF", 6)
        : "") +
      shape("M222 196 C220 138 266 112 322 114 C378 114 408 138 412 178 C452 186 468 212 462 246 C456 284 414 296 356 294 C276 294 224 262 222 196Z", hide) +
      patch("M296 236 C314 206 380 196 432 202 C456 214 458 246 446 264 C424 290 360 290 322 278 C298 268 290 252 296 236Z", pink) +
      oval(396, 222, 8, 11, INK, 2) +
      oval(434, 220, 7, 10, INK, 2) +
      (gape > 0 ? "" : box(320, 270, 18, 24, 6, "#FFFFFF", 6) + box(408, 268, 18, 24, 6, "#FFFFFF", 6) + line(lips[s], 8)) +
      eyes(s, { left: [290, 170], right: [358, 166], r: 23 }) +
      patch("M244 206 C252 196 268 196 274 208 C268 220 250 220 244 206Z", "#F0808A") +
      limb("M252 108 L190 84", "#F2709C", 15) +
      shape("M246 122 C238 70 286 50 328 52 C370 54 396 82 388 126 C344 106 292 106 246 122Z", "#F2709C") +
      patch("M268 92 C280 72 304 64 324 66 C302 74 288 86 282 102Z", "#F9B4CC") +
      line("M246 122 C292 104 344 104 388 126", 11),
  };
}

/** ผู้หมวดตั้งด่าน: a checkpoint officer, all belly and moustache, with a traffic baton and a cone. */
function checkpointCop(s: State): Sticker {
  const khaki = "#B08D57";
  const swing: PerState<number> = { idle: 18, charge: 4, hit: 42, skill: 58, win: 34, ko: 60 };
  const baton = at(
    378,
    292,
    swing[s],
    limb("M0 24 L0 0", "#2C2D33", 13) +
      box(-13, -124, 26, 126, 12, WHITE) +
      patch("M-9 -118 h18 v24 h-18Z M-9 -72 h18 v24 h-18Z M-9 -28 h18 v22 h-18Z", RED),
  );
  const shades = s !== "hit" && s !== "ko";
  const brow = s === "idle" ? "M204 152 Q230 144 254 152 M282 152 Q308 144 332 152" : "M204 144 L254 158 M282 158 L332 144";
  const browLine = s === "win" ? "" : line(brow, 11);
  const cone = at(
    132,
    s === "win" ? 246 : 388,
    s === "win" ? -18 : 0,
    shape("M-16 -70 L16 -70 L34 34 L-34 34Z", "#F07A28") + patch("M-22 -30 L22 -30 L27 0 L-27 0Z", WHITE) + shape("M-50 32 H50 V48 H-50Z", "#F07A28"),
  );
  return {
    head: { x: 264, y: 178, reach: 100 },
    art:
      (s === "win" ? "" : cone) +
      limb("M228 388 L222 420", "#4A3B2C", 36) +
      limb("M296 388 L302 420", "#4A3B2C", 36) +
      shoe(216, 438, "#2C2D33") +
      shoe(300, 438, "#2C2D33") +
      limb(s === "win" ? "M200 288 C164 280 144 262 140 238" : "M200 288 C164 302 146 318 140 338", khaki, 30) +
      oval(138, s === "win" ? 236 : 340, 17, 17, SKIN) +
      shape("M190 284 C196 252 232 244 262 244 C294 244 328 252 336 284 C356 330 346 378 322 396 C286 410 238 410 204 396 C178 378 172 330 190 284Z", khaki) +
      line("M264 258 V366", 5) +
      dot(264, 292, 5, INK) +
      dot(264, 322, 5, INK) +
      box(212, 280, 34, 26, 5, "#C29E66", 5) +
      box(284, 280, 34, 26, 5, "#C29E66", 5) +
      patch("M184 362 C224 384 304 384 344 362 L340 386 C300 404 226 404 188 386Z", INK) +
      box(246, 364, 36, 28, 5, GOLD, 6) +
      shape("M184 180 C182 138 216 124 264 124 C312 124 346 138 344 182 C342 230 308 256 264 256 C220 256 186 230 184 180Z", SKIN) +
      shape("M184 186 C166 180 164 208 186 214Z", SKIN, 7) +
      (shades
        ? shape("M202 166 H258 C260 196 246 206 230 206 C212 206 200 192 202 166Z", "#23242B", 7) +
          shape("M278 166 H334 C336 192 324 206 306 206 C290 206 276 196 278 166Z", "#23242B", 7) +
          line("M256 172 H280", 8) +
          line("M214 178 L228 178 M290 178 L304 178", 6, "#8FB4C9") +
          browLine
        : eyes(s, { left: [232, 184], right: [304, 182], r: 22 })) +
      shape("M222 222 C232 208 252 208 268 216 C284 208 304 208 314 222 C302 232 284 230 268 224 C252 230 234 232 222 222Z", "#3A2A20", 6) +
      mouth(s, 270, 238, 40) +
      shape("M172 148 C158 110 200 84 264 82 C330 84 372 110 356 148 C310 128 218 128 172 148Z", khaki) +
      shape("M182 142 C230 124 300 124 346 142 L344 160 C300 142 230 142 184 160Z", "#23242B", 6) +
      shape("M236 152 C280 142 340 148 366 170 C330 170 270 166 236 164Z", "#23242B", 7) +
      star(264, 110, 16) +
      (s === "win" ? cone : "") +
      baton +
      limb("M328 288 C350 300 366 302 378 292", khaki, 30) +
      oval(378, 292, 18, 18, SKIN),
  };
}

/** กำนันปืนโต: the village elder with a hat as wide as his moustache and a comically short shotgun. */
function villageChief(s: State): Sticker {
  const shirt = "#31507E";
  const aim: PerState<number> = { idle: -14, charge: 6, hit: 40, skill: -4, win: -62, ko: 60 };
  const gun = at(
    296,
    318,
    aim[s],
    shape("M-78 -10 C-92 4 -92 30 -80 40 L-30 18 L-26 -12Z", "#A0683A") +
      box(-34, -18, 54, 34, 6, "#5E6875") +
      box(16, -22, 136, 18, 6, "#8B96A3") +
      box(16, -4, 136, 18, 6, "#8B96A3") +
      box(34, 12, 52, 18, 7, "#A0683A") +
      (s === "skill" ? at(176, -4, 0, shape("M-18 0 L-8 -16 L2 -44 L14 -18 L44 -26 L26 0 L44 26 L14 18 L2 44 L-8 16Z", GOLD) + patch("M-6 0 L4 -14 L22 0 L4 14Z", "#FFFFFF")) : ""),
  );
  return {
    head: { x: 250, y: 176, reach: 116 },
    art:
      limb("M216 384 L208 420", "#2C2D33", 36) +
      limb("M284 384 L292 420", "#2C2D33", 36) +
      shoe(202, 438, "#7A4E2E") +
      shoe(290, 438, "#7A4E2E") +
      shape("M176 286 C184 256 218 246 250 246 C284 246 318 256 326 286 C342 328 334 372 316 394 C280 406 222 406 184 394 C166 372 160 328 176 286Z", shirt) +
      line("M250 262 V350", 5) +
      line("M238 280 H262 M238 304 H262 M238 328 H262", 6, WHITE) +
      checked("sash", "M168 344 C214 362 288 362 332 344 C336 360 334 374 328 384 C282 400 218 400 174 384 C168 374 166 360 168 344Z", WHITE, RED, 18) +
      checked("sash_end", "M190 382 L176 426 C188 432 204 432 214 426 L218 388Z", WHITE, RED, 18) +
      shape("M176 178 C176 144 206 130 250 130 C294 130 326 144 326 178 C326 228 294 254 250 254 C206 254 176 228 176 178Z", SKIN) +
      shape("M178 186 C160 180 158 208 180 214Z", SKIN, 7) +
      eyes(s, { left: [224, 178], right: [290, 176], r: 20 }) +
      oval(262, 200, 15, 12, "#D9935E", 6) +
      mouth(s, 262, 236, 46) +
      shape("M188 214 C206 198 238 202 260 212 C282 202 314 198 332 212 C326 234 296 236 262 222 C228 238 196 236 188 214Z", "#DAD8D2", 7) +
      shape("M84 150 C126 120 180 126 250 126 C322 126 378 118 420 146 C380 172 320 160 250 160 C182 160 124 176 84 150Z", "#D8B36A") +
      shape("M178 132 C176 76 208 60 250 62 C294 60 326 76 324 132 C286 122 218 122 178 132Z", "#D8B36A") +
      patch("M182 112 C220 102 282 102 320 112 L320 130 C280 120 222 120 182 130Z", "#8E1F2B") +
      gun +
      limb("M190 292 C196 322 224 334 254 326", shirt, 30) +
      oval(258, 326, 17, 16, SKIN) +
      limb("M312 292 C338 304 348 310 352 316", shirt, 28) +
      oval(354, s === "skill" ? 318 : 320, 17, 16, SKIN),
  };
}

/** พี่วินปากซอย: an orange-vested motorcycle taxi rider glued to a small scooter. */
function alleyRider(s: State): Sticker {
  const vest = "#F07A28";
  const tilts: PerState<number> = { idle: 0, charge: -4, hit: 0, skill: -10, win: -16, ko: 0 };
  const tilt = tilts[s];
  const wheel = (x: number) => oval(x, 404, 36, 36, "#2C2D33") + dot(x, 404, 17, "#A9B4C0") + dot(x, 404, 6, INK);
  const free: PerState<string | null> = {
    idle: null,
    charge: null,
    hit: "M262 246 C300 224 320 198 326 172",
    skill: null,
    win: "M262 246 C306 222 330 178 334 138",
    ko: "M262 246 C300 224 320 198 326 172",
  };
  const loose = free[s];
  const fist = s === "win" ? oval(336, 130, 18, 18, SKIN) : oval(328, 164, 17, 17, SKIN);
  const puff = (x: number, y: number, r: number) => oval(x, y, r, r * 0.86, "#E4E1DA", 6);
  const bike =
    (s === "skill" || s === "charge" ? puff(58, 372, 17) + puff(86, 386, 12) : "") +
    limb("M116 384 H84", "#7C8794", 11) +
    wheel(150) +
    wheel(376) +
    limb("M376 404 L340 270", "#7C8794", 13) +
    shape("M108 344 C112 318 150 310 204 314 L236 360 H300 C308 320 318 280 338 262 L366 276 C366 320 356 368 334 394 H232 C214 372 188 364 160 366 C130 368 106 366 108 344Z", "#23897E") +
    shape("M112 322 C124 298 196 294 226 308 C228 322 216 328 200 328 H128 C118 328 110 328 112 322Z", "#2C2D33") +
    oval(360, 296, 15, 15, "#FFE9A8") +
    limb("M338 262 L318 242", "#7C8794", 11);
  const rider =
    limb("M196 306 C236 300 262 312 268 338 L270 372", "#3B4A63", 36) +
    shoe(270, 390, "#2C2D33") +
    shape("M146 306 C142 254 158 226 202 222 C246 222 258 254 250 306 C218 318 176 318 146 306Z", vest) +
    patch("M172 228 L186 312 H202 L186 226Z M222 226 L226 310 H240 L236 232Z", "#FFD9A0") +
    shape("M124 160 C118 98 158 66 212 66 C268 66 304 98 302 156 C302 206 268 230 212 230 C158 230 128 208 124 160Z", "#C8322B") +
    shape("M188 152 C192 130 244 124 292 134 C306 176 292 216 246 222 C206 222 184 194 188 152Z", SKIN) +
    eyes(s, { left: [224, 166], right: [276, 164], r: 17 }) +
    mouth(s, 254, 200, 40) +
    shape("M176 138 C190 94 260 84 312 112 C318 122 314 130 304 130 C258 122 212 126 186 148Z", "#9CC3D6") +
    patch("M200 122 C222 104 252 102 274 108 C246 108 222 116 208 130Z", "#DDEEF3") +
    line("M140 120 C152 96 176 84 200 82", 9, "#F0808A") +
    (loose
      ? limb(loose, vest, 28) + fist
      : limb("M216 252 C252 278 288 268 316 246", vest, 28) + oval(320, 244, 17, 16, SKIN));
  return {
    head: { x: 212, y: 146, reach: 118 },
    art: at(150, 404, tilt, `<g transform="translate(-150 -404)">${bike}${rider}</g>`),
  };
}

/** น้องทอง (เจ้าสระ): a park water monitor, long tail and longer neck, with a gold chain and pond weed. */
function canalMonitor(s: State): Sticker {
  const hide = "#66713F";
  const belly = "#E3D9A4";
  const spot = "#E3C04B";
  const tail: PerState<string> = {
    idle: "M150 372 C84 386 52 330 84 282 C104 252 92 222 70 216",
    charge: "M150 372 C78 384 44 340 66 300 C78 276 110 280 108 302",
    hit: "M150 372 C104 396 78 396 62 378",
    skill: "M150 372 C100 340 92 262 124 210 C142 178 180 168 204 178",
    win: "M150 372 C78 372 62 300 102 262 C130 238 118 204 92 206",
    ko: "M150 372 C104 396 78 396 62 378",
  };
  const leg = (x: number, foot: number) => limb(`M${x} 372 C${x + foot * 0.2} 396 ${x + foot * 0.6} 408 ${x + foot} 418`, hide, 28) + line(`M${x + foot - 12} 430 h-10 M${x + foot + 2} 434 v4 M${x + foot + 14} 430 h12`, 9);
  const taper = (d: string) => limb(d, hide, 30);
  const jaw = () => {
    if (s === "skill" || s === "win") {
      return shape("M330 190 C350 236 410 246 448 226 L452 192Z", "#8E1F2B") + patch("M352 206 C376 222 414 226 438 216 L440 206Z", "#F0808A");
    }
    return s === "hit" ? shape("M340 192 C356 218 404 226 440 212 L446 190Z", "#8E1F2B") : "";
  };
  const lip = () => {
    if (s === "ko") return line("M360 194 q12 -10 24 0 t24 0 t24 0", 7) + shape("M396 196 q-2 24 12 24 q14 0 11 -25Z", "#F0808A", 6);
    return s === "idle" || s === "charge" ? line("M348 188 C380 198 420 196 454 184", 7) : "";
  };
  return {
    head: { x: 348, y: 172, reach: 88 },
    art:
      taper(tail[s]) +
      line(tail[s], 9, spot).replace("/>", ' stroke-dasharray="2 34"/>') +
      leg(178, -22) +
      leg(326, 34) +
      shape("M128 356 C130 300 190 284 246 290 C276 292 284 262 284 222 C284 176 306 140 344 140 C372 140 388 164 388 206 C388 262 396 300 380 348 C366 390 310 402 244 402 C174 402 128 394 128 356Z", hide) +
      patch("M300 270 C304 320 292 366 240 394 C310 398 362 384 374 346 C386 306 380 262 378 226 C352 232 320 240 300 270Z", belly) +
      [[178, 328], [222, 320], [202, 360], [250, 344], [158, 358], [300, 246], [298, 206]].map(([x, y]) => oval(x!, y!, 12, 9, spot, 5)).join("") +
      leg(218, -20) +
      leg(362, 26) +
      (s === "win" || s === "hit" || s === "ko" ? "" : line("M444 196 C466 200 474 206 484 198 M466 202 C474 210 480 214 486 214", 7, RED)) +
      jaw() +
      shape("M280 166 C280 126 312 102 352 104 C388 106 404 124 416 142 C446 146 464 162 462 182 C458 202 420 206 372 206 C318 208 282 200 280 166Z", hide) +
      oval(444, 162, 5, 5, INK, 2) +
      lip() +
      [[300, 150], [306, 182], [330, 194]].map(([x, y]) => dot(x!, y!, 6, spot)).join("") +
      eyes(s, { left: [336, 142], right: [388, 140], r: 19, iris: "#B23A32" }) +
      shape("M304 108 C290 84 306 66 330 72 C338 56 362 58 366 78 C386 76 394 96 380 110 C356 100 328 100 304 108Z", "#5FA85A") +
      line("M330 76 C334 86 336 92 336 100 M364 82 C360 90 358 94 356 102", 5) +
      oval(344, 72, 12, 11, "#F2B8CB", 6) +
      limb("M290 240 C308 272 354 280 388 254", GOLD, 12) +
      oval(340, 284, 18, 17, GOLD) +
      line("M332 284 h16", 6),
  };
}

/** Keyed by roster id. The order is that of docs/01. */
export const STICKERS: Record<string, (state: State) => Sticker> = {
  temple_dog: templeDog,
  bandit_cat: banditCat,
  ufo_master: ufoMaster,
  bouncy_hippo: bouncyHippo,
  checkpoint_cop: checkpointCop,
  village_chief: villageChief,
  alley_rider: alleyRider,
  canal_monitor: canalMonitor,
};
