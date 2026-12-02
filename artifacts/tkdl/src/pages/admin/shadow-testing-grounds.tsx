import { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, Database, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

type PlayerOption = { id: number; name: string };
type ProfileResponse = {
  player: PlayerOption;
  profile: {
    model: string;
    generatedAt: string;
    evidence: {
      activityCount: number;
      dartCount: number;
      confidence: string;
      sourceCoverage: { namespace: string; activities: number; darts: number }[];
      qualityCounts: Record<string, number>;
    };
    scoring: {
      distribution: { segment: number; multiplier: number; count: number }[];
      replayDistribution: {
        status: string;
        value?: { segment: number; multiplier: number; count: number }[];
        sampleSize: number;
        confidence?: string;
      };
      missRate: { status: string; value?: number; reason?: string; sampleSize: number; confidence?: string };
    };
    finishing: Record<string, { status: string; reason?: string; sampleSize: number }>;
    consistency: { status: string; reason?: string; sampleSize: number };
    pressure: { status: string; reason?: string; sampleSize: number };
    targetPreference: { status: string; reason?: string; sampleSize: number };
  };
};

function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-xl p-3 min-w-0" style={{ background: "rgba(255,255,255,0.035)", border: "1px solid rgba(255,255,255,0.07)" }}>
      <div className="text-[10px] uppercase tracking-wider text-white/40">{label}</div>
      <div className="text-xl font-bold mt-1 text-white/90 break-words">{value}</div>
      {detail && <div className="text-[10px] mt-1 text-white/35">{detail}</div>}
    </div>
  );
}

export function ShadowTestingGrounds() {
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [players, setPlayers] = useState<PlayerOption[]>([]);
  const [playerId, setPlayerId] = useState("");
  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Safe and repeatable: inserts only missing flags and never overwrites an admin's settings.
      const init = await fetch("/api/admin/feature-flags/initialize", { method: "POST", credentials: "include" });
      if (!init.ok) throw new Error("Could not initialise the Testing Grounds feature flag");
      const flagsResponse = await fetch("/api/admin/feature-flags", { credentials: "include", cache: "no-store" });
      if (!flagsResponse.ok) throw new Error("Could not read admin feature flags");
      const flags = await flagsResponse.json();
      const flag = flags.find((item: any) => item.featureName === "shadow_x01_testing_grounds");
      if (!flag) throw new Error("Testing Grounds flag was not created; please refresh and try again");
      setEnabled(flag.adminTestMode === true && flag.enabled !== true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load Testing Grounds");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const loadPlayers = useCallback(async () => {
    const response = await fetch("/api/admin/shadow-testing-grounds/players", { credentials: "include", cache: "no-store" });
    if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? "Could not load players");
    const rows = await response.json() as PlayerOption[];
    setPlayers(rows);
    if (rows.length && !rows.some(p => String(p.id) === playerId)) setPlayerId(String(rows[0].id));
  }, [playerId]);

  useEffect(() => {
    if (!enabled) {
      setPlayers([]);
      setProfile(null);
      return;
    }
    void loadPlayers().catch(e => setError(e instanceof Error ? e.message : "Could not load players"));
  }, [enabled, loadPlayers]);

  const togglePreview = async (next: boolean) => {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/shadow-testing-grounds/preview", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? "Could not change preview state");
      setEnabled(next);
      setProfile(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change preview state");
    } finally {
      setSaving(false);
    }
  };

  const inspectPlayer = async () => {
    if (!playerId) return;
    setError(null);
    setProfile(null);
    try {
      const response = await fetch(`/api/admin/shadow-testing-grounds/players/${playerId}/profile`, { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? "Could not load experimental profile");
      setProfile(await response.json() as ProfileResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load experimental profile");
    }
  };

  const p = profile?.profile;
  const distribution = p?.scoring.replayDistribution?.value ?? [];

  return (
    <div className="p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="rounded-xl p-2.5" style={{ background: "rgba(34,211,238,0.1)", color: "#22d3ee" }}><Sparkles className="w-5 h-5" /></div>
          <div>
            <div className="font-bold text-white/90" style={{ fontFamily: "Oswald, sans-serif" }}>Shadow X01 · Experimental profile</div>
            <p className="text-xs mt-1 text-white/40">Inspect the evidence-aware X01 profile without changing the Shadow used by league players.</p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-xl px-3 py-2" style={{ background: "rgba(0,0,0,0.22)", border: "1px solid rgba(34,211,238,0.18)" }}>
          <div className="text-right">
            <div className="text-xs font-bold text-white/80">Admin preview</div>
            <div className="text-[10px] text-white/35">{enabled ? "Only visible in this admin session" : "Switched off"}</div>
          </div>
          <Switch checked={enabled} disabled={loading || saving} onCheckedChange={togglePreview} />
        </div>
      </div>

      <div className="flex gap-2 items-start rounded-lg p-3" style={{ background: "rgba(34,211,238,0.045)", border: "1px solid rgba(34,211,238,0.12)" }}>
        <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "#22d3ee" }} />
        <p className="text-xs text-white/50">This preview is server-gated to an authenticated admin session. It cannot be switched live for everyone from here, and the existing Shadow match engine remains unchanged.</p>
      </div>

      {error && <div role="alert" className="rounded-lg p-3 text-xs flex gap-2" style={{ background: "rgba(255,80,80,0.08)", border: "1px solid rgba(255,80,80,0.2)", color: "#ff9b9b" }}><AlertTriangle className="w-4 h-4 shrink-0" />{error}</div>}

      {enabled && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <select value={playerId} onChange={e => { setPlayerId(e.target.value); setProfile(null); }}
              className="flex-1 rounded-lg px-3 py-2 text-sm min-w-0 text-white"
              style={{ background: "#171522", border: "1px solid rgba(255,255,255,0.12)" }}>
              <option value="">Select a player…</option>
              {players.map(player => <option key={player.id} value={player.id}>{player.name}</option>)}
            </select>
            <Button onClick={inspectPlayer} disabled={!playerId} className="gap-2" style={{ background: "#0e7490" }}><Activity className="w-4 h-4" />Inspect profile</Button>
            <Button variant="outline" onClick={() => void loadPlayers()} className="gap-2"><RefreshCw className="w-4 h-4" />Refresh</Button>
          </div>

          {p && profile && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-white/90">{profile.player.name} · X01 profile</div>
                  <div className="text-[10px] text-white/35">{p.model} · generated {new Date(p.generatedAt).toLocaleString()}</div>
                </div>
                <span className="text-[10px] uppercase px-2 py-1 rounded-full" style={{ color: "#22d3ee", background: "rgba(34,211,238,0.1)" }}>{p.evidence.confidence} confidence</span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <Metric label="Validated activities" value={String(p.evidence.activityCount)} />
                <Metric label="Eligible darts" value={p.evidence.dartCount.toLocaleString()} />
                <Metric label="Replay darts" value={String(p.scoring.replayDistribution.sampleSize)} detail={p.scoring.replayDistribution.confidence} />
                <Metric label="Miss rate" value={p.scoring.missRate.status === "MEASURED" ? `${(p.scoring.missRate.value * 100).toFixed(1)}%` : "Unknown"} detail={p.scoring.missRate.status} />
              </div>
              <div className="grid md:grid-cols-2 gap-3">
                <div className="rounded-xl p-3" style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" }}>
                  <div className="text-xs font-bold text-white/75 mb-2">Most common replay hits</div>
                  {distribution.length ? <div className="space-y-1.5">{distribution.slice(0, 10).map((d, i) => <div key={`${d.segment}-${d.multiplier}`} className="flex justify-between text-xs"><span className="text-white/60">{d.segment === 0 ? "Miss" : `${d.multiplier === 3 ? "T" : d.multiplier === 2 ? "D" : "S"}${d.segment}`}</span><span className="text-white/80 tabular-nums">{d.count} <span className="text-white/30">({((d.count / p.scoring.replayDistribution.sampleSize) * 100).toFixed(1)}%)</span></span></div>)}</div> : <p className="text-xs text-white/35">No replay-safe scoring darts yet.</p>}
                </div>
                <div className="rounded-xl p-3" style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" }}>
                  <div className="text-xs font-bold text-white/75 mb-2 flex items-center gap-2"><Database className="w-3.5 h-3.5" />Evidence by source</div>
                  {p.evidence.sourceCoverage.length ? <div className="space-y-1.5">{p.evidence.sourceCoverage.map(source => <div key={source.namespace} className="flex justify-between text-xs gap-2"><span className="text-white/55 break-all">{source.namespace}</span><span className="text-white/75 shrink-0">{source.darts} darts · {source.activities} activities</span></div>)}</div> : <p className="text-xs text-white/35">No eligible evidence captured for this player.</p>}
                </div>
              </div>
              <div className="rounded-xl p-3" style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" }}>
                <div className="text-xs font-bold text-white/75 mb-2">Metrics deliberately not inferred</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  ([
                    ["Finishing", p.finishing.doubleAttemptRate],
                    ["Per-double rates", p.finishing.perDoubleRates],
                    ["Consistency", p.consistency],
                    ["Pressure", p.pressure],
                    ["Target preference", p.targetPreference],
                  ] as const).map(({ label, metric }) => <div key={label} className="rounded-lg p-2" style={{ background: "rgba(0,0,0,0.18)" }}><div className="text-white/70">{label}</div><div className="text-white/35 mt-1">{metric.status === "UNKNOWN" ? metric.reason : metric.status}</div></div>)}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {!enabled && !loading && <p className="text-xs text-white/35">Switch on Admin preview to inspect experimental X01 profiles. This does not expose the experimental Shadow to league members.</p>}
    </div>
  );
}
