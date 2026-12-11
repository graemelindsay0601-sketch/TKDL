// The Cricket Shadow: how a player's Cricket darts land against the number they were aimed at,
// from Practice aim recording (session_data.cricketAims: [aimed, segment hit (0 = miss), mult, picked]).
// Pure. A Shadow plays Cricket from this once there are enough aimed darts; before that it plays as
// the ordinary bot. Behind the shadow_cricket switch (admin preview first).

export type CricketAim = [number, number, number, number?];
/** Counts for darts aimed at the numbers (15-20 etc.) and at the bull. */
export type CricketProfile = {
  darts: number;
  numbers: { n: number; treble: number; double: number; single: number; other: number; miss: number };
  bull: { n: number; inner: number; outer: number; other: number; miss: number };
  /** How often the player picked their own aim rather than the automatic one. */
  pickedPct: number;
  /** Enough aimed darts at the numbers to play from. */
  ready: boolean;
};

export const CRICKET_READY_DARTS = 60;

export function cricketProfile(entries: readonly CricketAim[]): CricketProfile {
  const numbers = { n: 0, treble: 0, double: 0, single: 0, other: 0, miss: 0 };
  const bull = { n: 0, inner: 0, outer: 0, other: 0, miss: 0 };
  let picked = 0, darts = 0;
  for (const e of entries) {
    if (!Array.isArray(e) || e.length < 3) continue;
    const [aim, seg, mult] = e.map(Number);
    if (!Number.isInteger(aim) || !(aim === 25 || (aim >= 1 && aim <= 20)) || !(seg === 0 || seg === 25 || (seg >= 1 && seg <= 20))) continue;
    darts++; if (Number(e[3]) === 1) picked++;
    if (aim === 25) {
      bull.n++;
      if (seg === 25) { if (mult === 2) bull.inner++; else bull.outer++; } else if (seg === 0) bull.miss++; else bull.other++;
    } else {
      numbers.n++;
      if (seg === aim) { if (mult === 3) numbers.treble++; else if (mult === 2) numbers.double++; else numbers.single++; }
      else if (seg === 0) numbers.miss++; else numbers.other++;
    }
  }
  return { darts, numbers, bull, pickedPct: darts ? Math.round((picked / darts) * 100) : 0, ready: numbers.n >= CRICKET_READY_DARTS };
}
