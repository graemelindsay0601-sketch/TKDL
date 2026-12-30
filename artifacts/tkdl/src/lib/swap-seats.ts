import type { PracticeStats } from "./stats-types";

/** The same end-of-game numbers with the two players' seats exchanged: p1X <-> p2X, both dart logs, and any [seat 1, seat 2] pair. */
export function swapSeats(s: PracticeStats): PracticeStats {
  const flip = (o: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) {
      const key = k === "dartLog" ? "p2DartLog" : k === "p2DartLog" ? "dartLog"
        : k === "cricketAims" ? "p2CricketAims" : k === "p2CricketAims" ? "cricketAims"
        : /^p1/.test(k) ? k.replace(/^p1/, "p2") : /^p2/.test(k) ? k.replace(/^p2/, "p1") : k;
      out[key] = SEAT_PAIRS.has(k) && Array.isArray(v) && v.length === 2 ? [v[1], v[0]] : v;
    }
    return out;
  };
  const out = flip(s as Record<string, unknown>);
  if (s.sessionData) out.sessionData = flip(s.sessionData as Record<string, unknown>);
  return out as PracticeStats;
}
/** sessionData values that are one entry per seat. */
const SEAT_PAIRS = new Set(["gameStats", "goals", "strokes"]);
