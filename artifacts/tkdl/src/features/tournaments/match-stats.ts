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

/** A leg as saved with a tournament night: set and leg number, winner, who threw first, finish, and each visit [player, scored, left, darts]. */
export type SavedLeg = { set?: number; leg: number; w: 0 | 1; s?: 0 | 1; f?: string; v: [0 | 1, number, number, number][] };

/** The scorer's leg log, made compact enough to keep a long sets match (Graeme, 21 Dec 2026). */
export function compactLegs(legLog: unknown): SavedLeg[] | undefined {
  if (!Array.isArray(legLog) || !legLog.length) return undefined;
  return (legLog as { winner: 0 | 1; set?: number; legInSet?: number; starter?: 0 | 1; finish?: string; visits: { p: 0 | 1; score: number; left: number; darts: unknown[]; typed?: boolean }[] }[])
    .map((l, i) => ({
      ...(l.set ? { set: l.set } : {}), leg: l.legInSet ?? i + 1, w: l.winner,
      ...(l.starter !== undefined ? { s: l.starter } : {}), // A checkout typed as a total never said which double it was.
      ...(l.finish && !l.visits?.at(-1)?.typed ? { f: l.finish } : {}),
      v: (l.visits ?? []).map(v => [v.p, v.score, v.left, Array.isArray(v.darts) ? v.darts.length : 3] as [0 | 1, number, number, number]),
    }));
}

/** Legs grouped by set (one group when it wasn't set play), each with the leg score in that set. */
export function groupBySet(legs: SavedLeg[]): { set: number | null; legs: SavedLeg[]; score: [number, number] }[] {
  const out: { set: number | null; legs: SavedLeg[]; score: [number, number] }[] = [];
  for (const l of legs) {
    const key = l.set ?? null;
    let g = out.find(x => x.set === key);
    if (!g) { g = { set: key, legs: [], score: [0, 0] }; out.push(g); }
    g.legs.push(l); g.score[l.w] += 1;
  }
  return out;
}

/** Darts a player threw in a leg, and their 3-dart average for it. */
export function legLine(l: SavedLeg, p: 0 | 1): { darts: number; avg: number } {
  const mine = l.v.filter(v => v[0] === p);
  const darts = mine.reduce((n, v) => n + v[3], 0), scored = mine.reduce((n, v) => n + v[1], 0);
  return { darts, avg: darts ? (scored / darts) * 3 : 0 };
}

/** A player's 3-dart average over a group of legs (a set), or null with no darts. */
export function setAverage(legs: SavedLeg[], p: 0 | 1): number | null {
  let darts = 0, scored = 0;
  for (const l of legs) for (const v of l.v) if (v[0] === p) { darts += v[3]; scored += v[1]; }
  return darts ? (scored / darts) * 3 : null;
}

/** "Set 1 average" rows for the stats card, one per set (only for set play). */
export function setAverageRows(legs: SavedLeg[]): StatRow[] {
  return groupBySet(legs).filter(g => g.set !== null).map(g => {
    const a = setAverage(g.legs, 0), b = setAverage(g.legs, 1);
    return { label: `Set ${g.set} average`, a: a === null ? "–" : a.toFixed(1), b: b === null ? "–" : b.toFixed(1), better: "high" as const };
  });
}
