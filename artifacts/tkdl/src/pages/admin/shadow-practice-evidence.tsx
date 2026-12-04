import { useEffect, useState } from "react";
import { Layers, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

type Summary = {
  activities: number; darts: number; confidence: string;
  replaySafeDarts: number; replayActivities: number;
  missRate: number | null; threeDartScoringAverage: number | null; trebleTwentyRate: number | null;
  top: { label: string; share: number }[];
};
type Session = {
  sessionId: number; playedAt: string; opponent: string; level: string; included: boolean;
  reason: null | "PAUSED" | "EXCLUDED" | "DISPUTED" | "NOT_CONFIRMED_BY_YOU" | "NOT_REPLAY_VALID" | "CHANGED_SINCE_VALIDATION"; darts: number;
};
type Coach = { insights: { id: string; title: string; detail: string; confidence: string }[]; withheld: { id: string; title: string; reason: string; have?: { darts: number; activities: number }; need?: { darts: number; activities: number } }[] };
type Comparison = { summary: { live: Summary; practice: Summary; combined: Summary }; coach: { live: Coach; practice: Coach; combined: Coach };
  sessions: Session[]; paused: boolean; persistence: "NONE";
  cricket?: { summary: { activities: number; darts: number; confidence: string; marksPerRound: number | null; trebleRate: number | null; offNumbersRate: number | null; top: { label: string; share: number }[] };
    coach: Coach; sessions: Session[]; totalSessions: number } };

const REASON: Record<NonNullable<Session["reason"]>, string> = {
  PAUSED: "Player paused",
  EXCLUDED: "Excluded by admin",
  DISPUTED: "Disputed",
  NOT_CONFIRMED_BY_YOU: "Not confirmed",
  NOT_REPLAY_VALID: "Failed replay check",
  CHANGED_SINCE_VALIDATION: "Changed since validation",
};
const pct = (v: number | null) => v == null ? "—" : `${(v * 100).toFixed(1)}%`;
const COLS = [
  ["live", "Live", "what Shadow reads today"],
  ["practice", "Practice", "confirmed Practice X01 only"],
  ["combined", "Combined", "both, if this were ever accepted"],
] as const;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/**
 * Testing Grounds only: the canonical (live) X01 profile next to one built from this player's
 * confirmed Practice X01 games, and both together. Nothing is saved; the live Shadow is unchanged.
 */
export function PracticeEvidenceComparison({ playerId }: { playerId: string }) {
  const [data, setData] = useState<Comparison | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [coachOf, setCoachOf] = useState<"live" | "practice" | "combined">("combined");

  useEffect(() => { setData(null); setError(null); }, [playerId]);

  const load = async () => {
    if (!playerId) return;
    setLoading(true); setError(null);
    try {
      const r = await fetch(`/api/admin/shadow-testing-grounds/players/${playerId}/practice-evidence`, { credentials: "include", cache: "no-store" });
      const body = await r.json().catch(() => null);
      if (!r.ok) throw new Error(body?.error ?? "Could not compare evidence");
      setData(body as Comparison);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not compare evidence"); }
    finally { setLoading(false); }
  };

  const rows: [string, (s: Summary) => string][] = [
    ["Activities", s => String(s.activities)],
    ["Eligible darts", s => s.darts.toLocaleString()],
    ["Confidence", s => s.confidence],
    ["Replay-safe darts", s => s.replaySafeDarts.toLocaleString()],
    ["3-dart scoring avg", s => s.threeDartScoringAverage == null ? "—" : String(s.threeDartScoringAverage)],
    ["T20 rate", s => pct(s.trebleTwentyRate)],
    ["Miss rate", s => pct(s.missRate)],
    ["Top hits", s => s.top.slice(0, 3).map(t => `${t.label} ${Math.round(t.share * 100)}%`).join(", ") || "—"],
  ];
  const included = data?.sessions.filter(s => s.included).length ?? 0;

  return (
    <div className="rounded-xl p-3 space-y-3" style={{ background: "rgba(74,222,128,0.03)", border: "1px solid rgba(74,222,128,0.14)" }}>
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-white/80 flex items-center gap-2"><Layers className="w-3.5 h-3.5" style={{ color: "#4ade80" }} />Confirmed Practice evidence</div>
          <p className="text-[10px] mt-1 text-white/40">Practice X01 games this player confirmed from their own account, re-checked now and built into a profile in memory. Only their own darts count; bull-up darts are left out. Nothing is saved and the live Shadow is unchanged.</p>
        </div>
        <Button onClick={load} disabled={!playerId || loading} variant="outline" className="gap-2 shrink-0"><RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />{data ? "Refresh" : "Compare"}</Button>
      </div>
      {error && <p role="alert" className="text-xs" style={{ color: "#ff9b9b" }}>{error}</p>}
      {data && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] table-fixed">
              <thead>
                <tr>
                  <th className="text-left font-normal text-white/35 pb-1.5 w-[34%]" />
                  {COLS.map(([k, label]) => <th key={k} className="text-left pb-1.5 pr-1.5 text-white/80 font-bold">{label}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map(([label, get]) => (
                  <tr key={label} style={{ borderTop: "1px solid rgba(255,255,255,0.05)" }}>
                    <td className="py-1.5 pr-1.5 text-white/40">{label}</td>
                    {COLS.map(([k]) => <td key={k} className="py-1.5 pr-1.5 text-white/80 tabular-nums break-words">{get(data.summary[k])}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[10px] text-white/35">{COLS.map(([, label, hint]) => `${label}: ${hint}`).join(" · ")}</p>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] uppercase tracking-wider text-white/40">Coach insights</div>
              <div className="flex gap-1">{COLS.map(([k, label]) => <button key={k} onClick={() => setCoachOf(k)} className="text-[10px] px-2 py-0.5 rounded-full" style={{ color: coachOf === k ? "#0b0a12" : "rgba(255,255,255,0.55)", background: coachOf === k ? "#4ade80" : "rgba(255,255,255,0.06)" }}>{label}</button>)}</div>
            </div>
            {data.coach[coachOf].insights.length ? data.coach[coachOf].insights.map(i => (
              <div key={i.id} className="rounded-md px-2 py-1.5 text-[11px]" style={{ background: "rgba(0,0,0,0.18)" }}>
                <div className="flex justify-between gap-2"><span className="text-white/85 font-bold">{i.title}</span><span className="text-white/35">{i.confidence.toLowerCase()}</span></div>
                <div className="text-white/55 mt-0.5">{i.detail}</div>
              </div>
            )) : <p className="text-[11px] text-white/35">No findings meet the evidence thresholds yet.</p>}
            <p className="text-[10px] text-white/35">Withheld: {data.coach[coachOf].withheld.map(w => w.need && w.have ? `${w.title} (${w.have.darts}/${w.need.darts} darts, ${w.have.activities}/${w.need.activities} games)` : w.title).join(" · ")}</p>
          </div>
          {data.cricket && (
            <div className="space-y-1.5 rounded-lg p-2.5" style={{ background: "rgba(0,0,0,0.16)", border: "1px solid rgba(255,255,255,0.06)" }}>
              <div className="text-[10px] uppercase tracking-wider text-white/40">Cricket · confirmed Practice only</div>
              <p className="text-[10px] text-white/35">There's no live Cricket evidence yet, so this is the only Cricket source. Standard Cricket only (one leg, 15–20 and bull, not cut-throat).</p>
              <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                {([
                  ["Games", String(data.cricket.summary.activities)],
                  ["Darts", data.cricket.summary.darts.toLocaleString()],
                  ["Confidence", data.cricket.summary.confidence],
                  ["MPR", data.cricket.summary.marksPerRound == null ? "—" : data.cricket.summary.marksPerRound.toFixed(2)],
                  ["Treble rate", pct(data.cricket.summary.trebleRate)],
                  ["Off numbers", pct(data.cricket.summary.offNumbersRate)],
                ] as const).map(([k, v]) => <div key={k} className="rounded-md px-2 py-1" style={{ background: "rgba(255,255,255,0.03)" }}><div className="text-white/40 text-[10px]">{k}</div><div className="text-white/85 tabular-nums">{v}</div></div>)}
              </div>
              {data.cricket.coach.insights.map(i => (
                <div key={i.id} className="rounded-md px-2 py-1.5 text-[11px]" style={{ background: "rgba(0,0,0,0.18)" }}>
                  <div className="flex justify-between gap-2"><span className="text-white/85 font-bold">{i.title}</span><span className="text-white/35">{i.confidence.toLowerCase()}</span></div>
                  <div className="text-white/55 mt-0.5">{i.detail}</div>
                </div>
              ))}
              <p className="text-[10px] text-white/35">Withheld: {data.cricket.coach.withheld.map(w => w.need && w.have ? `${w.title} (${w.have.darts}/${w.need.darts} darts, ${w.have.activities}/${w.need.activities} games)` : w.title).join(" · ")}</p>
              {data.cricket.sessions.length > 0 && <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
                {data.cricket.sessions.map(s => (
                  <div key={s.sessionId} className="flex items-center justify-between gap-2 text-[11px] rounded-md px-2 py-1.5" style={{ background: "rgba(0,0,0,0.18)" }}>
                    <span className="text-white/65 min-w-0 truncate">#{s.sessionId} · v {s.opponent} · {day(s.playedAt)}</span>
                    <span className="shrink-0" style={{ color: s.included ? "#4ade80" : "rgba(255,255,255,0.4)" }}>{s.included ? `Used · ${s.darts} darts` : REASON[s.reason!]}</span>
                  </div>
                ))}
              </div>}
            </div>
          )}
          {data.paused && <p className="text-[11px]" style={{ color: "#fbbf24" }}>This player has paused use of their Practice games.</p>}
          <div>
            <div className="text-[10px] uppercase tracking-wider text-white/40 mb-1.5">Practice sessions considered · {included} of {data.sessions.length} used</div>
            {data.sessions.length ? (
              <div className="space-y-1 max-h-56 overflow-y-auto pr-1">
                {data.sessions.map(s => (
                  <div key={s.sessionId} className="flex items-center justify-between gap-2 text-[11px] rounded-md px-2 py-1.5" style={{ background: "rgba(0,0,0,0.18)" }}>
                    <span className="text-white/65 min-w-0 truncate">#{s.sessionId} · v {s.opponent} · {day(s.playedAt)}</span>
                    <span className="shrink-0" style={{ color: s.included ? "#4ade80" : "rgba(255,255,255,0.4)" }}>{s.included ? `Used · ${s.darts} darts` : REASON[s.reason!]}</span>
                  </div>
                ))}
              </div>
            ) : <p className="text-xs text-white/35">No quarantined Practice X01 games for this player yet.</p>}
          </div>
        </>
      )}
    </div>
  );
}
