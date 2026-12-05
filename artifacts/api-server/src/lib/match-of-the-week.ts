// Match of the week: pure scoring. Picks last week's most dramatic singles match from what was
// recorded (legs from the scorer, Elo, 180s). No database access here; see match-of-the-week-db.ts.

export type MotwVisit = { by: "W" | "L"; score: number; left: number; n: number };
export type MotwLeg = { winner: "W" | "L"; visits: MotwVisit[] };
export type MotwMatch = {
  matchId: number; at: string;
  winnerId: number; winnerName: string; loserId: number; loserName: string;
  eloChange: number; upset: boolean; w180: number; l180: number;
  legs: MotwLeg[] | null;
};
export type MotwPick = MotwMatch & {
  score: number; reasons: string[];
  legsW: number | null; legsL: number | null;
  avgW: number | null; avgL: number | null; bestCheckout: number | null;
};

const PERFECT: Record<number, number> = { 501: 9, 301: 6 };

const avg = (legs: MotwLeg[], side: "W" | "L") => {
  let pts = 0, darts = 0;
  for (const l of legs) for (const v of l.visits) if (v.by === side) { pts += v.score; darts += v.n; }
  return darts ? Math.round((pts / darts) * 3 * 10) / 10 : null;
};

/** Score one match. Higher means more worth a look. */
export function scoreMatch(m: MotwMatch): MotwPick {
  const reasons: string[] = [];
  let score = 0;
  const legs = m.legs?.length ? m.legs : null;
  let legsW: number | null = null, legsL: number | null = null, deficit = 0, bestCheckout: number | null = null, fastest: { darts: number; extra: number } | null = null;
  if (legs) {
    legsW = 0; legsL = 0;
    for (const l of legs) {
      if (l.winner === "W") legsW++; else legsL++;
      deficit = Math.max(deficit, legsL - legsW);
      const last = l.visits[l.visits.length - 1];
      if (last && last.by === l.winner && last.left === 0 && last.score >= 2 && last.score <= 170)
        bestCheckout = Math.max(bestCheckout ?? 0, last.score);
      const first = l.visits[0], perfect = first ? PERFECT[first.score + first.left] : undefined;
      if (perfect && last?.left === 0) {
        const darts = l.visits.filter(v => v.by === l.winner).reduce((n, v) => n + v.n, 0);
        const extra = darts - perfect;
        if (extra >= 0 && extra < 6 && (fastest == null || extra < fastest.extra)) fastest = { darts, extra };
      }
    }
    if (fastest) { score += 6 - fastest.extra; reasons.push(`A ${fastest.darts}-dart leg`); }
    if (legsW >= 2 && legsL === legsW - 1) { score += 4; reasons.push(`Went to a deciding leg (${legsW}–${legsL})`); }
    if (deficit >= 2) { score += 2 * Math.min(deficit, 3); reasons.push(`${m.winnerName} came back from ${deficit} legs down`); }
    else if (deficit === 1 && !(legsW >= 2 && legsL === legsW - 1)) { score += 1; reasons.push(`${m.winnerName} came from behind`); }
    if (bestCheckout != null && bestCheckout >= 100) { score += bestCheckout >= 150 ? 3 : 2; reasons.push(`${bestCheckout} checkout`); }
  }
  const avgW = legs ? avg(legs, "W") : null, avgL = legs ? avg(legs, "L") : null;
  if (avgW != null && avgL != null && Math.min(avgW, avgL) >= 50) {
    score += 1 + Math.max(0, (Math.min(avgW, avgL) - 50) / 10);
    reasons.push(`Both averaged ${Math.floor(Math.min(avgW, avgL) / 5) * 5}+`);
  }
  if (m.upset) { score += 3 + Math.max(0, m.eloChange) / 8; reasons.push(`Upset: ${m.winnerName} took +${m.eloChange} Elo`); }
  const t180 = m.w180 + m.l180;
  if (t180 > 0) { score += Math.min(t180, 4); reasons.push(t180 === 1 ? "A 180" : `${t180} × 180 between them`); }
  return { ...m, score: Math.round(score * 10) / 10, reasons, legsW, legsL, avgW, avgL, bestCheckout };
}

/** The pick and two runners-up. Ties go to the later match. Null when nothing stood out. */
export function pickMatchOfTheWeek(matches: MotwMatch[]): { pick: MotwPick; runnersUp: MotwPick[] } | null {
  const scored = matches.map(scoreMatch).filter(p => p.score > 0)
    .sort((a, b) => b.score - a.score || b.at.localeCompare(a.at) || b.matchId - a.matchId);
  if (!scored.length) return null;
  return { pick: scored[0], runnersUp: scored.slice(1, 3) };
}
