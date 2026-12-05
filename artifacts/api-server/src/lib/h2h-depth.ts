// Head-to-head in depth: what the recorded legs say about two players' meetings. Pure; see h2h-depth-db.ts.

export type DepthVisit = { by: "W" | "L"; score: number; left: number; n: number };
export type DepthLeg = { winner: "W" | "L"; starter?: "W" | "L" | null; visits: DepthVisit[] };
export type DepthMatch = { matchId: number; winnerId: number; loserId: number; legs: DepthLeg[] };

export type SideDepth = {
  legsWon: number; average: number | null; holds: number; held: number; breaks: number; broken: number;
  deciders: number; bestCheckout: number | null; fastestLeg: { darts: number; start: number } | null;
  oneEighties: number; tons: number;
};
export type H2HDepth = {
  scoredMatches: number; legsPlayed: number; deciders: number;
  firstLegDecided: { won: number; of: number };
  p1: SideDepth; p2: SideDepth;
};

const blank = (): SideDepth & { _pts: number; _darts: number } => ({ legsWon: 0, average: null, holds: 0, held: 0, breaks: 0, broken: 0, deciders: 0,
  bestCheckout: null, fastestLeg: null, oneEighties: 0, tons: 0, _pts: 0, _darts: 0 });

/** p1/p2 are player ids. A leg's "W"/"L" is relative to that match's winner. */
export function h2hDepth(p1: number, p2: number, matches: DepthMatch[]): H2HDepth {
  const side = { [p1]: blank(), [p2]: blank() } as Record<number, ReturnType<typeof blank>>;
  let legsPlayed = 0, deciders = 0, firstWon = 0, firstOf = 0, scored = 0;
  for (const m of matches) {
    if (!m.legs?.length || !side[m.winnerId] || !side[m.loserId]) continue;
    scored++;
    const who = (x: "W" | "L") => (x === "W" ? m.winnerId : m.loserId);
    let w = 0, l = 0;
    for (const leg of m.legs) {
      legsPlayed++;
      const winner = side[who(leg.winner)];
      winner.legsWon++;
      if (leg.winner === "W") w++; else l++;
      if (leg.starter) {
        const starter = side[who(leg.starter)], other = side[who(leg.starter === "W" ? "L" : "W")];
        starter.held++; other.broken++;
        if (leg.starter === leg.winner) starter.holds++; else other.breaks++;
      }
      for (const v of leg.visits) {
        const s = side[who(v.by)];
        s._pts += v.score; s._darts += v.n;
        if (v.score === 180) s.oneEighties++; else if (v.score >= 100) s.tons++;
      }
      const last = leg.visits[leg.visits.length - 1], first = leg.visits[0];
      if (last && last.by === leg.winner && last.left === 0) {
        if (last.score >= 2 && last.score <= 170) winner.bestCheckout = Math.max(winner.bestCheckout ?? 0, last.score);
        const start = first.score + first.left;
        const darts = leg.visits.filter(v => v.by === leg.winner).reduce((n, v) => n + v.n, 0);
        if (start === 501 || start === 301) {
          const f = winner.fastestLeg;
          if (!f || start > f.start || (start === f.start && darts < f.darts)) winner.fastestLeg = { darts, start };
        }
      }
    }
    const firstLeg = m.legs[0];
    firstOf++; if (firstLeg.winner === "W") firstWon++;
    if (w >= 2 && l === w - 1) {
      deciders++; side[m.winnerId].deciders++;
    }
  }
  const out = (s: ReturnType<typeof blank>): SideDepth => {
    const { _pts, _darts, ...rest } = s;
    return { ...rest, average: _darts ? Math.round((_pts / _darts) * 3 * 10) / 10 : null };
  };
  return { scoredMatches: scored, legsPlayed, deciders, firstLegDecided: { won: firstWon, of: firstOf }, p1: out(side[p1]), p2: out(side[p2]) };
}
