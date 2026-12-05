import { useEffect, useState } from "react";
import { Power, PowerOff, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";

type Row = { playerId: number; name: string; evidence: "live" | "combined"; approvedAt: string; profile: { dartCount: number; activityCount: number } | null };
type Entry = { id: number; playerId: number | null; name: string | null; action: string; evidence: string | null; detail: string | null; at: string };
type View = { master: boolean; players: Row[]; history: Entry[] };

const panel = { background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" };
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const EVIDENCE = { live: "live evidence", combined: "live + confirmed Practice" } as const;
const ACTION: Record<string, string> = { ON: "Switched on", OFF: "Switched off", ALL_OFF: "Everyone switched off", REFUSED: "Refused (not ready)", FALLBACK: "Fell back to today's Shadow" };

/**
 * Path to live, stage 3: who plays with an experimental Shadow. Players are switched on from the readiness
 * report (only when it passes); this lists them, switches them off instantly and shows the log.
 */
export function LiveSwitch({ refreshKey }: { refreshKey: number }) {
  const [data, setData] = useState<View | null>(null);
  const [arming, setArming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => fetch("/api/admin/shadow-live", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then(setData).catch(() => {});
  useEffect(() => { void load(); }, [refreshKey]);
  const post = async (url: string) => { setBusy(true); setArming(null); await fetch(url, { method: "POST", credentials: "include" }).catch(() => {}); setBusy(false); void load(); };
  if (!data) return null;
  return (
    <div className="rounded-xl p-3 space-y-3" style={panel}>
      <div>
        <div className="text-sm font-bold text-white/85 flex items-center gap-2"><Radio className="w-4 h-4" style={{ color: "#a78bfa" }} />Live switch</div>
        <p className="text-[11px] text-white/40 mt-0.5">Players switched on here play with experimental scoring (measured darts) and their own finishing, everywhere their Shadow appears. Switch someone on from the readiness report once it passes.</p>
      </div>
      <div className="rounded-lg px-3 py-2 text-xs" style={{ background: data.master ? "rgba(74,222,128,0.08)" : "rgba(251,191,36,0.08)", border: `1px solid ${data.master ? "rgba(74,222,128,0.3)" : "rgba(251,191,36,0.3)"}`, color: data.master ? "#86efac" : "#fcd34d" }}>
        {data.master ? "Master switch is on: the players below get their experimental Shadow." : "Master switch is off: every Shadow uses today's profile. Turn on “shadow_x01_live” in Feature Flags when you're ready."}
      </div>
      {data.players.length === 0 ? <p className="text-xs text-white/35">Nobody is switched on.</p> : (
        <div className="space-y-1.5">
          {data.players.map(p => (
            <div key={p.playerId} className="flex items-center justify-between gap-2 rounded-lg p-2" style={{ background: "rgba(0,0,0,0.18)" }}>
              <div className="min-w-0"><div className="text-xs font-semibold text-white/85">{p.name}</div>
                <div className="text-[10px] text-white/40">{EVIDENCE[p.evidence]} · approved {when(p.approvedAt)}{p.profile ? ` · ${p.profile.dartCount} darts, ${p.profile.activityCount} games` : ""}</div></div>
              <Button size="sm" disabled={busy} onClick={() => post(`/api/admin/shadow-live/${p.playerId}/off`)} className="gap-1 shrink-0" style={{ background: "#7f1d1d" }}><PowerOff className="w-3.5 h-3.5" />Off</Button>
            </div>
          ))}
          <Button size="sm" disabled={busy} onClick={() => arming === "all" ? post("/api/admin/shadow-live/all-off") : setArming("all")} className="w-full" style={{ background: arming === "all" ? "#b91c1c" : "rgba(255,255,255,0.06)" }}>
            {arming === "all" ? `Tap again: switch all ${data.players.length} off` : "Switch everyone off"}</Button>
        </div>
      )}
      {data.history.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-white/35">Log</div>
          {data.history.map(h => (
            <div key={h.id} className="text-[11px] text-white/55"><span className="text-white/35">{when(h.at)}</span> · {ACTION[h.action] ?? h.action}{h.name ? `: ${h.name}` : ""}{h.evidence ? ` (${EVIDENCE[h.evidence as "live"] ?? h.evidence})` : ""}{h.detail ? <span className="text-white/35"> · {h.detail}</span> : null}</div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The "switch on" button under a passing readiness report. Two taps. */
export function SwitchOnButton({ playerId, evidence, onDone }: { playerId: string; evidence: "live" | "combined"; onDone: () => void }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <Button disabled={busy} className="w-full gap-2" style={{ background: armed ? "#6d28d9" : "#4c1d95" }} onClick={async () => {
        if (!armed) { setArmed(true); return; }
        setBusy(true); setMsg(null);
        const r = await fetch(`/api/admin/shadow-live/${playerId}/on`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ evidence }) }).catch(() => null);
        const body = r ? await r.json().catch(() => null) : null;
        setBusy(false); setArmed(false);
        setMsg(r?.ok ? "Switched on. It takes effect while the master switch is on." : `${body?.error ?? "Could not switch on"}${body?.failing?.length ? `: ${body.failing.join(", ")}` : ""}`);
        onDone();
      }}><Power className="w-4 h-4" />{armed ? `Tap again: switch this player on (${EVIDENCE[evidence]})` : "Switch this player on"}</Button>
      {msg && <p className="text-[11px] text-white/55">{msg}</p>}
    </div>
  );
}
