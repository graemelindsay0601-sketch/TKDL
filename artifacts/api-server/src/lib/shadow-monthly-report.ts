/**
 * Monthly Shadow Report (pure, unit-tested): how your Shadow changed last month, from measured darts only.
 *
 * Each month's numbers come straight from the darts logged that month (practice and live-scored league
 * darts, the same darts your Shadow is built from). A change is reported only when both months have
 * enough darts and the change is bigger than ordinary month-to-month wobble; otherwise it's "steady".
 * Nothing is estimated or filled in.
 */
import type { LoggedDart } from "./shadow-profile.ts";

export const MIN_MONTH_DARTS = 150;
export const MIN_DOUBLE_ATTEMPTS = 20;
/** Smallest change worth reporting, per measure. */
export const THRESHOLD = { avg: 2, treble: 0.03, miss: 0.03, double: 0.05 } as const;

export type MonthStats = {
  month: string; darts: number; scoringDarts: number;
  avg: number | null; treblePct: number | null; missPct: number | null;
  doubleAttempts: number; doubleHits: number; doublePct: number | null; bestDouble: { seg: number; hits: number } | null;
};

const r1 = (x: number) => Math.round(x * 10) / 10;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** "2026-11" → "2026-10". */
export function prevMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}
export const monthName = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleString("en-GB", { month: "long", timeZone: "UTC" });

/** One month's measured numbers. Rates are null when there's nothing to measure. */
export function monthStats(all: LoggedDart[], ym: string): MonthStats {
  const darts = all.filter(d => d.at.slice(0, 7) === ym);
  const scoring = darts.filter(d => d.phase === "scoring");
  const attempts = darts.filter(d => d.phase === "checkout" && d.seg > 0 && d.mult !== 3);
  const hitsBySeg = new Map<number, number>();
  for (const d of attempts) if (d.mult === 2) hitsBySeg.set(d.seg, (hitsBySeg.get(d.seg) ?? 0) + 1);
  const hits = [...hitsBySeg.values()].reduce((a, b) => a + b, 0);
  const best = [...hitsBySeg.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  return {
    month: ym, darts: darts.length, scoringDarts: scoring.length,
    avg: darts.length ? r1((darts.reduce((s, d) => s + d.val, 0) / darts.length) * 3) : null,
    treblePct: scoring.length ? r3(scoring.filter(d => d.mult === 3 && d.val > 0).length / scoring.length) : null,
    missPct: scoring.length ? r3(scoring.filter(d => d.val === 0).length / scoring.length) : null,
    doubleAttempts: attempts.length, doubleHits: hits, doublePct: attempts.length ? r3(hits / attempts.length) : null,
    bestDouble: best ? { seg: best[0], hits: best[1] } : null,
  };
}

export type ReportLine = { key: "avg" | "treble" | "miss" | "double"; label: string; before: string; after: string; change: "up" | "down" | "steady"; tone: "good" | "bad" | "neutral"; text: string };
export type MonthlyReport =
  | { status: "QUIET"; month: string; darts: number; needed: number }
  | { status: "FIRST"; month: string; stats: MonthStats; previousDarts: number }
  | { status: "COMPARED"; month: string; previous: string; stats: MonthStats; prev: MonthStats; headline: string; lines: ReportLine[] };

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Last month against the month before. `ym` is the month being reported. */
export function monthlyReport(all: LoggedDart[], ym: string): MonthlyReport {
  const cur = monthStats(all, ym);
  if (cur.darts < MIN_MONTH_DARTS) return { status: "QUIET", month: ym, darts: cur.darts, needed: MIN_MONTH_DARTS };
  const prev = monthStats(all, prevMonth(ym));
  if (prev.darts < MIN_MONTH_DARTS) return { status: "FIRST", month: ym, stats: cur, previousDarts: prev.darts };

  const lines: ReportLine[] = [];
  const add = (key: ReportLine["key"], label: string, a: number, b: number, fmt: (x: number) => string, threshold: number, higherIsBetter: boolean, upText: string, downText: string, steadyText: string) => {
    const d = b - a;
    const change = Math.abs(d) >= threshold - 1e-9 ? (d > 0 ? "up" : "down") : "steady";
    const good = change === "steady" ? null : (change === "up") === higherIsBetter;
    lines.push({ key, label, before: fmt(a), after: fmt(b), change, tone: good === null ? "neutral" : good ? "good" : "bad",
      text: change === "steady" ? steadyText : change === "up" ? upText : downText });
  };
  add("avg", "3-dart average", prev.avg!, cur.avg!, x => x.toFixed(1), THRESHOLD.avg, true,
    "Your Shadow scores more per visit.", "Your Shadow scores less per visit.", "Scoring held steady.");
  if (cur.scoringDarts >= MIN_MONTH_DARTS && prev.scoringDarts >= MIN_MONTH_DARTS) {
    add("treble", "Scoring darts in a treble", prev.treblePct!, cur.treblePct!, pct, THRESHOLD.treble, true,
      "Sharper on the trebles.", "Fewer trebles than the month before.", "Treble hitting held steady.");
    add("miss", "Scoring darts that scored nothing", prev.missPct!, cur.missPct!, pct, THRESHOLD.miss, false,
      "More scoring darts went begging.", "Tighter: fewer wasted scoring darts.", "Wasted darts held steady.");
  }
  if (cur.doubleAttempts >= MIN_DOUBLE_ATTEMPTS && prev.doubleAttempts >= MIN_DOUBLE_ATTEMPTS) {
    add("double", "Darts at a double that hit", prev.doublePct!, cur.doublePct!, pct, THRESHOLD.double, true,
      "Deadlier on the doubles.", "Doubles were harder to come by.", "Finishing held steady.");
  }

  // Headline: the biggest reported change, measured against its own threshold.
  const size = (l: ReportLine) => {
    const t = THRESHOLD[l.key], a = parseFloat(l.before), b = parseFloat(l.after);
    return Math.abs(b - a) / (l.key === "avg" ? t : t * 100);
  };
  const moved = lines.filter(l => l.change !== "steady").sort((a, b) => size(b) - size(a));
  const headline = moved.length
    ? `${moved[0].text.replace(/\.$/, "")} in ${monthName(ym)}`
    : `Your Shadow held steady through ${monthName(ym)}`;
  return { status: "COMPARED", month: ym, previous: prev.month, stats: cur, prev, headline, lines };
}
