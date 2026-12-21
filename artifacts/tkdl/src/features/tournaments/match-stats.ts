import type { PracticeStats } from "@/lib/stats-types";

/** One row of the after-match stats card: a label and each side's value. */
export type StatRow = { label: string; a: string; b: string; better?: "high" | "low" };
export type MatchSummary = { kind: "x01" | "cricket"; rows: StatRow[] };

const avg3 = (score?: number, darts?: number) => (darts ? ((score ?? 0) / darts) * 3 : 0);
const pct = (hits?: number, att?: number) => (att ? `${hits ?? 0}/${att} · ${Math.round(((hits ?? 0) / att) * 100)}%` : "–");

/**
 * The scorer's end-of-match numbers for both players, as rows for the stats card (Graeme, 21 Dec 2026).
 * X01 and Cricket keep their seats through the bull-up, so p1 is always side A. Anything else: null.
 */
export function summariseMatch(s: PracticeStats | null | undefined): MatchSummary | null {
  if (!s) return null;
  if (s.p1Darts && s.p2Darts !== undefined) {
    return {
      kind: "x01",
      rows: [
        { label: "3-dart average", a: avg3(s.p1Score, s.p1Darts).toFixed(1), b: avg3(s.p2Score, s.p2Darts).toFixed(1), better: "high" },
        { label: "Darts thrown", a: String(s.p1Darts ?? 0), b: String(s.p2Darts ?? 0) },
        { label: "100+", a: String(s.p1_100s ?? 0), b: String(s.p2_100s ?? 0), better: "high" },
        { label: "140+", a: String(s.p1_140s ?? 0), b: String(s.p2_140s ?? 0), better: "high" },
        { label: "180s", a: String(s.p1_180s ?? 0), b: String(s.p2_180s ?? 0), better: "high" },
        { label: "Checkouts", a: pct(s.p1CheckoutHits, s.p1CheckoutAttempts), b: pct(s.p2CheckoutHits, s.p2CheckoutAttempts) },
      ],
    };
  }
  const gs = (s.sessionData as { gameStats?: { game?: string; darts: number; marks: number; bestVisit: number; nineMarkVisits: number }[] } | undefined)?.gameStats;
  if (gs && gs.length === 2 && gs[0]?.game === "cricket") {
    const mpr = (g: { darts: number; marks: number }) => (g.darts ? (g.marks / g.darts) * 3 : 0).toFixed(2);
    return {
      kind: "cricket",
      rows: [
        { label: "Marks per round", a: mpr(gs[0]), b: mpr(gs[1]), better: "high" },
        { label: "Darts thrown", a: String(gs[0].darts), b: String(gs[1].darts) },
        { label: "Marks", a: String(gs[0].marks), b: String(gs[1].marks), better: "high" },
        { label: "Best visit", a: `${gs[0].bestVisit} marks`, b: `${gs[1].bestVisit} marks`, better: "high" },
        { label: "9-mark visits", a: String(gs[0].nineMarkVisits), b: String(gs[1].nineMarkVisits), better: "high" },
      ],
    };
  }
  return null;
}

/** Which side leads a row ("a", "b" or none), for highlighting. */
export function leader(r: StatRow): "a" | "b" | null {
  if (!r.better) return null;
  const a = parseFloat(r.a), b = parseFloat(r.b);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return null;
  return (r.better === "high" ? a > b : a < b) ? "a" : "b";
}
