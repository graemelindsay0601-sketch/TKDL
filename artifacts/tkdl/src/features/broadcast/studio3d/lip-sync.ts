// TKDL LIVE — lip movement from the written line. There's no voice track, so each line is turned into syllables and
// played at an unhurried talking pace: the jaw opens once per syllable, not once per letter, and the lips only close
// for the sounds that really close them (p, b, m, f, v). Pure, so it can be tested without a browser.
export type Mouth = "PP" | "FF" | "aa" | "E" | "I" | "O" | "U";
/** One beat of speech: a mouth shape (null = lips at rest) between two times in ms. `stress` marks a word's strong syllable. */
export type Beat = { mouth: Mouth | null; from: number; to: number; stress?: boolean };

const VOWELS: Record<string, Mouth> = { a: "aa", e: "E", i: "I", y: "I", o: "O", u: "U", ee: "I", ea: "I", ie: "I", ei: "E", ai: "E", ay: "E", oo: "U", ou: "O", ow: "O", oa: "O", oi: "O", oy: "O", au: "O", aw: "O", ue: "U", ew: "U" };
const NUMBERS = ["zero ", "one ", "two ", "three ", "four ", "five ", "six ", "seven ", "eight ", "nine "];
const MS = { strong: 250, weak: 170, close: 85, comma: 300, stop: 520 };
type Piece = { mouth: Mouth | null; ms: number; stress?: boolean; weak?: boolean };

function wordPieces(word: string): Piece[] {
  const w = word.length > 3 ? word.replace(/([^aeiouyl])e(s?)$/, "$1$2") : word; // a closing "e" is silent
  const out: Piece[] = []; let strong = false;
  for (const bit of w.match(/[aeiouy]+w?|[^aeiouy]+/g) ?? []) {
    if (/^[aeiouy]/.test(bit)) {
      const first = !strong; strong = true;
      out.push({ mouth: VOWELS[bit] ?? VOWELS[bit.slice(0, 2)] ?? VOWELS[bit[0]], ms: first ? MS.strong : MS.weak, ...(first && word.length > 3 ? { stress: true } : { weak: true }) });
    } else if (/[pbm]/.test(bit)) out.push({ mouth: "PP", ms: MS.close });
    else if (/[fv]|ph/.test(bit)) out.push({ mouth: "FF", ms: MS.close });
  }
  return out;
}

/** The line as mouth shapes, never longer than `maxMs`. A line too long for its time loses small syllables; it is never gabbled. */
export function mouthBeats(text: string, maxMs: number): Beat[] {
  let pieces: Piece[] = [];
  for (const raw of text.toLowerCase().replace(/\d/g, d => NUMBERS[+d]).split(/\s+/)) {
    const word = raw.replace(/[^a-z]/g, ""); if (!word) continue;
    pieces.push(...wordPieces(word));
    if (/[.!?…]["')]?$/.test(raw)) pieces.push({ mouth: null, ms: MS.stop }); else if (/[,;:—–-]$/.test(raw)) pieces.push({ mouth: null, ms: MS.comma });
  }
  const total = () => pieces.reduce((n, p) => n + p.ms, 0);
  if (total() * 0.88 > maxMs) { let n = 0; pieces = pieces.filter(p => !p.weak || n++ % 2 === 0); }
  if (total() * 0.88 > maxMs) pieces = pieces.filter(p => !p.weak);
  const k = Math.min(1, Math.max(0.88, maxMs / Math.max(1, total()))), out: Beat[] = []; let at = 0;
  for (const p of pieces) {
    if (at + p.ms * k > maxMs + 0.01) break;
    out.push({ mouth: p.mouth, from: at, to: at + p.ms * k, ...(p.stress ? { stress: true } : {}) }); at += p.ms * k;
  }
  return out;
}
