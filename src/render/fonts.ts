/** Canvas text falls back to a system font without a word if Kanit is not there yet. */
export const loadFonts = () => Promise.all([700, 900].map((weight) => document.fonts.load(`${weight} 40px Kanit`, "โป้ง! x2 0")));
