import { useState } from "react";
import { CheckCircle2, CircleDashed, ClipboardCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LiveSwitch, SwitchOnButton } from "./shadow-live-switch";

type Gate = { key: string; label: string; status: "PASS" | "FAIL" | "NOT_RUN" | "MANUAL"; detail: string };
type Row = { tier: string; matches: number; baseline: { winRate: number; threeDartAverage: number; dartsPerLeg: number }; experimental: { winRate: number; threeDartAverage: number; dartsPerLeg: number } };
type Readiness = { evidence: "live" | "combined"; corpusVersion: string; overall: "READY_FOR_REVIEW" | "NOT_READY"; gates: Gate[]; corpus: Row[];
  profile: { dartCount: number; activityCount: number; replayDarts: number; replayActivities: number } };

const panel = { background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" };
const TONE = { PASS: "#4ade80", FAIL: "#f87171", NOT_RUN: "#94a3b8", MANUAL: "#fbbf24" } as const;
const Icon = ({ s }: { s: Gate["status"] }) => s === "PASS" ? <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: TONE.PASS }} />
  : s === "FAIL" ? <XCircle className="w-4 h-4 shrink-0" style={{ color: TONE.FAIL }} /> : <CircleDashed className="w-4 h-4 shrink-0" style={{ color: s === "NOT_RUN" ? TONE.NOT_RUN : TONE.MANUAL }} />;

/**
 * Path to live, stage 2: every validation gate for one player, checked automatically against their own
 * evidence, plus the fixed test corpus compared with today's Shadow. Read-only; nothing goes live from here.
 */
export function PromotionReadiness({ playerId }: { playerId: string }) {
  const [evidence, setEvidence] = useState<"live" | "combined">("combined");
  const [data, setData] = useState<Readiness | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const run = async () => {
    if (!playerId) return;
    setBusy(true); setError(null);
    try {
      const r = await fetch(`/api/admin/shadow-testing-grounds/players/${playerId}/readiness?evidence=${evidence}`, { credentials: "include", cache: "no-store" });
      const body = await r.json().catch(() => null);
      if (!r.ok) throw new Error(body?.error ?? "Could not check readiness");
      setData(body as Readiness);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not check readiness"); }
    finally { setBusy(false); }
  };
  const ready = data?.overall === "READY_FOR_REVIEW";
  return (
    <div className="rounded-xl p-3 space-y-3" style={panel}>
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <div className="text-sm font-bold text-white/85 flex items-center gap-2"><ClipboardCheck className="w-4 h-4" style={{ color: "#22d3ee" }} />Promotion readiness</div>
          <p className="text-[11px] text-white/40 mt-0.5">Every validation gate checked automatically against this player's own evidence. Read-only: nothing goes live from here.</p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <select value={evidence} onChange={e => { setEvidence(e.target.value as "live" | "combined"); setData(null); }}
            className="text-xs rounded-lg px-2 py-1.5 flex-1 min-w-0" style={{ background: "#0b0c10", border: "1px solid rgba(255,255,255,0.12)", color: "#e5e7eb" }}>
            <option value="combined">Live + confirmed Practice</option>
            <option value="live">Live evidence only</option>
          </select>
          <Button onClick={run} disabled={!playerId || busy} className="gap-2 shrink-0" style={{ background: "#0e7490" }}>{busy ? "Checking…" : "Check"}</Button>
        </div>
      </div>
      {error && <p className="text-xs" style={{ color: TONE.FAIL }}>{error}</p>}
      {data && (
        <>
          <div className="rounded-lg px-3 py-2 flex items-center justify-between gap-2" style={{ background: ready ? "rgba(74,222,128,0.08)" : "rgba(248,113,113,0.08)", border: `1px solid ${ready ? "rgba(74,222,128,0.3)" : "rgba(248,113,113,0.3)"}` }}>
            <span className="text-sm font-bold" style={{ color: ready ? TONE.PASS : TONE.FAIL }}>{ready ? "Ready for your review" : "Not ready"}</span>
            <span className="text-[11px] text-white/45">{data.profile.dartCount.toLocaleString()} eligible darts · {data.profile.activityCount} games · corpus {data.corpusVersion}</span>
          </div>
          {ready && <SwitchOnButton playerId={playerId} evidence={data.evidence} onDone={() => setRefresh(n => n + 1)} />}
          <div className="space-y-1.5">
            {data.gates.map(g => (
              <div key={g.key} className="flex gap-2 rounded-lg p-2" style={{ background: "rgba(0,0,0,0.18)" }}>
                <Icon s={g.status} />
                <div className="min-w-0"><div className="text-xs font-semibold text-white/80">{g.label} <span className="text-[10px] font-normal" style={{ color: TONE[g.status] }}>{g.status === "MANUAL" ? "manual" : g.status === "NOT_RUN" ? "not run" : g.status.toLowerCase()}</span></div>
                  <div className="text-[11px] text-white/45">{g.detail}</div></div>
              </div>
            ))}
          </div>
          {data.corpus.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-white/75">Fixed corpus: today's Shadow → experimental</div>
              {data.corpus.map(r => (
                <div key={r.tier} className="rounded-lg p-2 text-[11px] tabular-nums" style={{ background: "rgba(0,0,0,0.18)" }}>
                  <div className="text-white/80 font-semibold">Against {r.tier} bots <span className="text-white/30 font-normal">· {r.matches} matches</span></div>
                  <div className="grid grid-cols-3 gap-2 mt-1 text-white/60">
                    <div><div className="text-white/35 text-[10px]">Wins</div>{r.baseline.winRate}% → {r.experimental.winRate}%</div>
                    <div><div className="text-white/35 text-[10px]">3-dart avg</div>{r.baseline.threeDartAverage} → {r.experimental.threeDartAverage}</div>
                    <div><div className="text-white/35 text-[10px]">Darts per leg</div>{r.baseline.dartsPerLeg} → {r.experimental.dartsPerLeg}</div>
                  </div>
                </div>
              ))}
              <p className="text-[10px] text-white/40">Seeded simulations against bot opponents, not observed results. "Experimental" is the Shadow exactly as it would go live: scoring from the measured darts above, finishing from the player's own existing Shadow.</p>
            </div>
          )}
        </>
      )}
      <LiveSwitch refreshKey={refresh} />
    </div>
  );
}
