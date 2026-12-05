// Match of the week: last week's most dramatic singles match, picked from what was recorded.
// Shown only when the match_of_the_week switch is on for this session (admin preview first).
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Award, ChevronRight } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import "./match-of-the-week.css";

type Pick = { matchId: number; at: string; winnerId: number; winnerName: string; loserId: number; loserName: string;
  reasons: string[]; legsW: number | null; legsL: number | null; avgW: number | null; avgL: number | null };
type View = { weekStart: string; weekEnd: string; pick: Pick | null; runnersUp: Pick[] };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" });

export function MatchOfTheWeek() {
  const on = useFeature("match_of_the_week");
  const [view, setView] = useState<View | null>(null);
  useEffect(() => { if (on) fetch("/api/match-of-the-week", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then(setView).catch(() => {}); }, [on]);
  if (!on || !view?.pick) return null;
  const p = view.pick;
  const lastDay = new Date(new Date(view.weekEnd).getTime() - 12 * 3600_000).toISOString();
  return (
    <section className="motw">
      <div className="motw-top">
        <span className="motw-tag"><Award size={12} /> Match of the week</span>
        <span className="motw-dim">{day(view.weekStart)} – {day(lastDay)}</span>
      </div>
      <Link href={`/match-centre/league-${p.matchId}`} className="motw-main">
        <div className="motw-names">
          <b>{p.winnerName}</b>
          <span className="motw-score">{p.legsW != null ? `${p.legsW}–${p.legsL}` : "beat"}</span>
          <b className="motw-loser">{p.loserName}</b>
        </div>
        {p.avgW != null && p.avgL != null && <p className="motw-avg">Averages {p.avgW.toFixed(1)} v {p.avgL.toFixed(1)} · {day(p.at)}</p>}
        <div className="motw-reasons">{p.reasons.slice(0, 4).map(r => <span key={r}>{r}</span>)}</div>
        <span className="motw-go">Open the match <ChevronRight size={13} /></span>
      </Link>
      {view.runnersUp.length > 0 && (
        <div className="motw-also">
          <small>Also worth a look</small>
          {view.runnersUp.map(r => (
            <Link key={r.matchId} href={`/match-centre/league-${r.matchId}`} className="motw-row">
              <span>{r.winnerName} {r.legsW != null ? `${r.legsW}–${r.legsL}` : "beat"} {r.loserName}</span>
              <em>{r.reasons[0]}</em>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
