// TKDL LIVE — lip movement from the written line. There's no voice track, so each line is turned into mouth
// shapes letter by letter and played at a natural talking pace. Pure, so it can be tested without a browser.
export type Mouth = "PP" | "FF" | "TH" | "DD" | "KK" | "CH" | "SS" | "nn" | "RR" | "aa" | "E" | "I" | "O" | "U";
export const MOUTHS: readonly Mouth[] = ["PP", "FF", "TH", "DD", "KK", "CH", "SS", "nn", "RR", "aa", "E", "I", "O", "U"];
/** One beat of speech: a mouth shape (null = lips at rest) between two times in ms. `stress` marks the first vowel of a longer word. */
export type Beat = { mouth: Mouth | null; from: number; to: number; stress?: boolean };

const PAIRS: Record<string, Mouth> = { th: "TH", ch: "CH", sh: "CH", ph: "FF", ck: "KK", oo: "U", ee: "I", ea: "I", ou: "O", ow: "O", ai: "E", ay: "E", wh: "U", ng: "nn" };
const ONE: Record<string, Mouth> = { p: "PP", b: "PP", m: "PP", f: "FF", v: "FF", t: "DD", d: "DD", k: "KK", g: "KK", c: "KK", q: "KK", x: "KK", j: "CH", s: "SS", z: "SS", n: "nn", l: "nn", r: "RR", a: "aa", e: "E", i: "I", y: "I", o: "O", u: "U", w: "U" };
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const VOWEL = new Set<Mouth>(["aa", "E", "I", "O", "U"]);

/** The line as mouth shapes. Never longer than `maxMs`: a long line on a short hold is simply said a little faster. */
export function mouthBeats(text: string, maxMs: number): Beat[] {
  const out: Beat[] = []; let at = 0;
  const add = (mouth: Mouth | null, ms: number, stress?: boolean) => { out.push({ mouth, from: at, to: at + ms, ...(stress ? { stress } : {}) }); at += ms; };
  for (const raw of text.toLowerCase().split(/\s+/)) {
    const word = raw.replace(/\d/g, d => NUMBERS[+d]).replace(/[^a-z]/g, "");
    let stressed = word.length < 5;
    for (let i = 0; i < word.length;) {
      const two = PAIRS[word.slice(i, i + 2)], m = two ?? ONE[word[i]];
      // doubled letters are one sound, and a closing "e" is silent
      if (!two && i > 0 && (word[i] === word[i - 1] || (word[i] === "e" && i === word.length - 1 && word.length > 3))) { i++; continue; }
      if (m) { const v = VOWEL.has(m); add(m, v ? 105 : 62, v && !stressed); if (v) stressed = true; }
      i += two ? 2 : 1;
    }
    if (word) add(null, /[.!?]["')]?$/.test(raw) ? 420 : /[,;:—–-]$/.test(raw) ? 230 : 34);
  }
  const k = at > maxMs && at > 0 ? maxMs / at : 1;
  return k === 1 ? out : out.map(b => ({ ...b, from: b.from * k, to: b.to * k }));
}
