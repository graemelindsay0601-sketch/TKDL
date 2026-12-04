// Monthly Shadow Report: how your Shadow changed last month, from the darts you actually threw.
// Changes inside ordinary month-to-month wobble show as steady; nothing is estimated.
// Shown only when the shadow_monthly_report switch is on for this session (admin preview first).
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, FileBarChart, ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import "./ghost-run.css";
import "./shadow-report.css";

type Stats = { month: string; darts: number; scoringDarts: number; avg: number | null; treblePct: number | null; missPct: number | null; doubleAttempts: number; doubleHits: number; doublePct: number | null; bestDouble: { seg: number; hits: number } | null };
type Line = { key: string; label: string; before: string; after: string; change: "up" | "down" | "steady"; tone: "good" | "bad" | "neutral"; text: string };
type Report =
  | { status: "QUIET"; month: string; darts: number; needed: number }
  | { status: "FIRST"; month: string; stats: Stats; previousDarts: number }
  | { status: "COMPARED"; month: string; previous: string; stats: Stats; prev: Stats; headline: string; lines: Line[] };
type View = { report: Report; months: string[]; thisMonthSoFar: number };

const name = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const short = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 100)}%`);

export function ShadowReport() {
  const on = useFeature("shadow_monthly_report");
  const [view, setView] = useState<View | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  useEffect(() => {
    if (!on) return;
    fetch(`/api/shadow-monthly-report${month ? `?month=${month}` : ""}`, { credentials: "include", cache: "no-store" })
      .then(r => (r.ok ? r.json() : null)).then(setView).catch(() => {});
  }, [on, month]);
  if (!on || !view) return null;
  const r = view.report, i = view.months.indexOf(r.month);
  const older = view.months[i + 1], newer = i > 0 ? view.months[i - 1] : null;
  return (
    <div className="gr-card sr-card">
      <div className="gr-top"><span className="gr-tag"><FileBarChart size={12} /> Monthly Shadow Report</span>
        <div className="sr-nav">
          <button aria-label="Older month" disabled={!older} onClick={() => older && setMonth(older)}><ChevronLeft size={16} /></button>
          <span>{name(r.month)}</span>
          <button aria-label="Newer month" disabled={!newer} onClick={() => newer && setMonth(newer)}><ChevronRight size={16} /></button>
        </div>
      </div>
      {r.status === "QUIET" ? (
        <p className="gr-sub sr-quiet">Not enough darts in {short(r.month)} to report on: {r.darts} of the {r.needed} needed. Your Shadow only changes when you throw.</p>
      ) : r.status === "FIRST" ? (
        <>
          <h3 className="gr-title">Your Shadow in {short(r.month)}</h3>
          <StatGrid s={r.stats} />
          <p className="sr-foot">Nothing to compare with yet: the month before had {r.previousDarts} darts, and a comparison needs 150 in both.</p>
        </>
      ) : (
        <>
          <h3 className="gr-title">{r.headline}</h3>
          <div className="sr-lines">
            {r.lines.map(l => (
              <div key={l.key} className={`sr-line ${l.tone} ${l.change}`}>
                <span className="sr-icon">{l.change === "up" ? <ArrowUpRight size={16} /> : l.change === "down" ? <ArrowDownRight size={16} /> : <Minus size={16} />}</span>
                <div><b>{l.label}</b><small>{l.text}</small></div>
                <span className="sr-vals"><s>{l.before}</s><strong>{l.after}</strong></span>
              </div>
            ))}
          </div>
          {r.stats.bestDouble && <p className="sr-foot">Best double in {short(r.month)}: D{r.stats.bestDouble.seg === 25 ? "Bull" : r.stats.bestDouble.seg}, hit {r.stats.bestDouble.hits} time{r.stats.bestDouble.hits === 1 ? "" : "s"}.</p>}
          <p className="sr-foot">From {r.stats.darts.toLocaleString()} darts in {short(r.month)} and {r.prev.darts.toLocaleString()} in {short(r.previous)}. Changes smaller than ordinary month-to-month wobble show as steady.</p>
        </>
      )}
      <p className="sr-soon">{short(nextMonth(view.months[0]))} so far: {view.thisMonthSoFar.toLocaleString()} darts</p>
    </div>
  );
}

function nextMonth(ym: string) { const [y, m] = ym.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; }

function StatGrid({ s }: { s: Stats }) {
  return (
    <div className="gr-stats sr-grid">
      <div><small>AVERAGE</small><b>{s.avg?.toFixed(1) ?? "—"}</b></div>
      <div><small>TREBLES</small><b>{pct(s.treblePct)}</b><span>of scoring darts</span></div>
      <div><small>DOUBLES</small><b>{s.doubleAttempts >= 20 ? pct(s.doublePct) : "—"}</b><span>{s.doubleAttempts >= 20 ? `${s.doubleHits}/${s.doubleAttempts}` : `${s.doubleAttempts} tries`}</span></div>
    </div>
  );
}
