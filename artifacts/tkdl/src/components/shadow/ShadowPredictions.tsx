// Shadow Predictions: each week the Shadows play out the pairings that keep happening for real, then
// each forecast is scored against the first real match between the two that week.
// Shown only when the shadow_predictions switch is on for this session (admin preview first).
import { useEffect, useState } from "react";
import { Sparkles, Check, X as Cross, Clock } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import { Link } from "wouter";
import { MatchLink } from "@/components/MatchLink";
import "./ghost-run.css";
import "./predictions.css";

type Row = { a: { id: number; name: string }; b: { id: number; name: string }; pickId: number; pickName: string; confidence: number; likely: string; meetings: number;
  result: null | "RIGHT" | "WRONG" | "NOT_PLAYED"; matchId: number | null; realWinner: string | null };
type View = { week: string; current: Row[]; last: Row[]; record: { right: number; scored: number } };

export function ShadowPredictions() {
  const on = useFeature("shadow_predictions");
  const [view, setView] = useState<View | null>(null);
  const [showLast, setShowLast] = useState(false);
  useEffect(() => { if (on) fetch("/api/shadow-predictions", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then(setView).catch(() => {}); }, [on]);
  if (!on || !view || (!view.current.length && !view.last.length)) return null;
  const lastRight = view.last.filter(r => r.result === "RIGHT").length, lastScored = view.last.filter(r => r.result === "RIGHT" || r.result === "WRONG").length;
  return (
    <div className="gr-card sp-card">
      <div className="gr-top"><span className="gr-tag"><Sparkles size={12} /> Shadow Predictions</span>
        {view.record.scored > 0 && <span className="gr-dim">{view.record.right} of {view.record.scored} right so far</span>}</div>
      <h3 className="gr-title">The Shadows call this week's games.</h3>
      <p className="gr-sub">The pairings that keep happening, played out 200 times by both Shadows. When the real match is played, the call is marked right or wrong.</p>
      <div className="sp-list">{view.current.map(r => <PredRow key={`${r.a.id}-${r.b.id}`} r={r} />)}</div>
      {view.last.length > 0 && (
        <>
          <button className="sp-toggle" onClick={() => setShowLast(s => !s)}>Last week: {lastScored ? `${lastRight} of ${lastScored} right` : "none played"} {showLast ? "▴" : "▾"}</button>
          {showLast && <div className="sp-list">{view.last.map(r => <PredRow key={`l-${r.a.id}-${r.b.id}`} r={r} />)}</div>}
        </>
      )}
    </div>
  );
}

function PredRow({ r }: { r: Row }) {
  const pickA = r.pickId === r.a.id;
  return (
    <div className={`sp-row ${r.result ? r.result.toLowerCase() : "open"}`}>
      <div className="sp-names">
        <b className={pickA ? "pick" : ""}>{r.a.name}</b><span>v</span><b className={!pickA ? "pick" : ""}>{r.b.name}</b>
        <small>{r.meetings} meeting{r.meetings === 1 ? "" : "s"} lately</small>
      </div>
      <div className="sp-bar" aria-hidden="true">
        <i className={pickA ? "pick" : ""} style={{ width: `${pickA ? r.confidence : 100 - r.confidence}%` }} />
        <i className={!pickA ? "pick" : ""} style={{ width: `${pickA ? 100 - r.confidence : r.confidence}%` }} />
      </div>
      <div className="sp-call">
        <span>Shadows pick <b>{r.pickName}</b> · {r.confidence}% · likely {r.likely}</span>
        {r.result === "RIGHT" ? <em className="ok"><Check size={13} /> Called it</em>
          : r.result === "WRONG" ? <em className="no"><Cross size={13} /> {r.realWinner} won</em>
          : r.result === "NOT_PLAYED" ? <em>Didn't play</em>
          : <em><Clock size={12} /> To be played</em>}
        {r.matchId && <MatchLink id={r.matchId} />}
      </div>
    </div>
  );
}

/** The Hub's short version: three of this week's calls and a way in. Same switch as the full card. */
export function HubShadowCalls() {
  const on = useFeature("shadow_predictions");
  const [view, setView] = useState<View | null>(null);
  useEffect(() => { if (on) fetch("/api/shadow-predictions", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then(setView).catch(() => {}); }, [on]);
  if (!on || !view || !view.current.length) return null;
  const rows = [...view.current].sort((a, b) => Number(!!b.result) - Number(!!a.result)).slice(0, 3);
  return (
    <div className="gr-card sp-card sp-hub">
      <div className="gr-top"><span className="gr-tag"><Sparkles size={12} /> The Shadows' calls</span>
        {view.record.scored > 0 && <span className="gr-dim">{view.record.right} of {view.record.scored} right</span>}</div>
      <div className="sp-list">
        {rows.map(r => (
          <div key={`${r.a.id}-${r.b.id}`} className={`sp-row ${r.result ? r.result.toLowerCase() : "open"}`}>
            <div className="sp-call">
              <span><b>{r.a.name}</b> v <b>{r.b.name}</b> · Shadows pick <b>{r.pickName}</b> {r.confidence}%</span>
              {r.result === "RIGHT" ? <em className="ok"><Check size={13} /> Called it</em> : r.result === "WRONG" ? <em className="no"><Cross size={13} /> {r.realWinner} won</em> : <em><Clock size={12} /> To play</em>}
            </div>
          </div>
        ))}
      </div>
      <Link href="/shadow-bot" className="sp-more">All this week's calls →</Link>
    </div>
  );
}
