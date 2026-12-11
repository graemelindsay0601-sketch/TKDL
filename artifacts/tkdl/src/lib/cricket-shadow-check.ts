// Testing Grounds: does the Cricket Shadow throw like the player? Plays seeded solo Cricket legs
// (close 20-15 and the bull) with the Cricket Shadow and with the ordinary bot at the player's
// level, and compares marks per dart with the player's own aimed darts. Pure and deterministic.
import { botCricketVisit, shadowCricketVisit, type BotConfig, type CricketProfile } from "./bot-engine.ts";

const NUMS = [20, 19, 18, 17, 16, 15, 25];

/** A small seeded random generator (mulberry32) from a text seed. */
export function seeded(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export type SideResult = { roundsToClose: number; marksPerDartNumbers: number; marksPerDartBull: number };
export type CricketCheck = { games: number; real: { marksPerDartNumbers: number; marksPerDartBull: number | null }; shadow: SideResult; bot: SideResult };

const round2 = (x: number) => Math.round(x * 100) / 100;

/** The player's own marks per dart: at the numbers (a hit on another number counts one mark) and at the bull. */
export function realMarks(p: CricketProfile) {
  const n = p.numbers, b = p.bull;
  return { marksPerDartNumbers: n.n ? round2((3 * n.treble + 2 * n.double + n.single + n.other) / n.n) : 0,
    marksPerDartBull: b.n ? round2((2 * b.inner + b.outer) / b.n) : null };
}

function playLegs(visit: (marks: number[], rand: () => number) => ReturnType<typeof shadowCricketVisit>, games: number, rand: () => number): SideResult {
  let rounds = 0, numDarts = 0, numMarks = 0, bullDarts = 0, bullMarks = 0;
  for (let g = 0; g < games; g++) {
    const marks = NUMS.map(() => 0);
    for (let r = 1; r <= 60; r++) {
      const before = marks.slice();
      const darts = visit(marks.slice(), rand);
      // what each dart was aimed at: the first unclosed number at the time it was thrown
      const m = before.slice();
      for (const d of darts) {
        const open = NUMS.findIndex((_, k) => m[k] < 3);
        if (open < 0) break;
        const aim = NUMS[open];
        const k = NUMS.indexOf(d.segment);
        const got = k >= 0 ? d.multiplier : 0;
        if (aim === 25) { bullDarts++; bullMarks += got; } else { numDarts++; numMarks += got; }
        if (k >= 0) m[k] = Math.min(3, m[k] + d.multiplier);
      }
      for (let k = 0; k < NUMS.length; k++) marks[k] = m[k];
      if (marks.every(x => x >= 3)) { rounds += r; break; }
      if (r === 60) rounds += 60;
    }
  }
  return { roundsToClose: round2(rounds / games), marksPerDartNumbers: numDarts ? round2(numMarks / numDarts) : 0, marksPerDartBull: bullDarts ? round2(bullMarks / bullDarts) : 0 };
}

export function cricketShadowCheck(prof: CricketProfile, levelBot: BotConfig, seed = "tkdl-cricket-shadow-check-v1", games = 200): CricketCheck {
  const none = NUMS.map(() => 3); // solo: nothing to score on, so the Shadow only closes
  const shadow = playLegs((marks, rand) => shadowCricketVisit(marks, none, prof, NUMS, rand), games, seeded(`${seed}:shadow`));
  const generic: BotConfig = { ...levelBot, shadowProfile: undefined };
  const botRand = seeded(`${seed}:bot`);
  const bot = playLegs(marks => withRandom(botRand, () => botCricketVisit(marks, generic, NUMS)), games, botRand);
  return { games, real: realMarks(prof), shadow, bot };
}

/** The ordinary bot uses Math.random; run it on the seeded generator so the check repeats exactly. */
function withRandom<T>(rand: () => number, fn: () => T): T {
  const original = Math.random; Math.random = rand;
  try { return fn(); } finally { Math.random = original; }
}
