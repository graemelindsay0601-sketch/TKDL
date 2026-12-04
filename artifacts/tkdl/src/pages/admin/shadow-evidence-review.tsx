import { useEffect, useState } from "react";
import { Archive, Gavel, RefreshCw, RotateCcw, Undo2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

type Response = { playerId: number; name: string; response: "CONFIRMED" | "DISPUTED"; at: string };
type Dispute = { sessionId: number; playedAt: string; game: string; players: [string, string]; responses: Response[]; excluded: { at: string; note: string | null } | null };
type Action = { id: number; sessionId: number | null; action: "EXCLUDE" | "RESTORE" | "REOPEN" | "RETENTION"; note: string | null; before: unknown; at: string };
type Retention = { windowDays: number; quarantine: number; answers: number; exclusions: number };
type Review = { disputes: Dispute[]; actions: Action[]; retention: Retention };

const API = "/api/admin/shadow-testing-grounds/practice-evidence";
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const ACTION_LABEL: Record<Action["action"], string> = { EXCLUDE: "Excluded", RESTORE: "Restored", REOPEN: "Re-opened", RETENTION: "Retention run" };
const panel = { background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" };

/**
 * Path to live, stage 1: review "Not me" disputes on Practice Shadow evidence, and run retention.
 * Every decision is logged. Nothing here feeds the live Shadow.
 */
export function EvidenceReview() {
  const [data, setData] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [arming, setArming] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});

  const load = async () => {
    setBusy(true); setError(null);
    try {
      const r = await fetch(`${API}/disputes`, { credentials: "include", cache: "no-store" });
      const body = await r.json().catch(() => null);
      if (!r.ok) throw new Error(body?.error ?? "Could not load disputes");
      setData(body as Review);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load disputes"); }
    finally { setBusy(false); }
  };
  useEffect(() => { void load(); }, []);

  const post = async (url: string, body?: unknown) => {
    setBusy(true); setError(null); setArming(null);
    try {
      const r = await fetch(url, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
      const out = await r.json().catch(() => null);
      if (!r.ok) throw new Error(out?.error ?? "That didn't save");
    } catch (e) { setError(e instanceof Error ? e.message : "That didn't save"); }
    await load();
  };
  const decide = (d: Dispute, action: "EXCLUDE" | "RESTORE" | "REOPEN") =>
    post(`${API}/disputes/${d.sessionId}`, { action, note: notes[d.sessionId]?.trim() || undefined });

  /** Two taps for anything that changes evidence: the first arms the button, the second does it. */
  const Armed = ({ id, label, icon, onGo, tone }: { id: string; label: string; icon: React.ReactNode; onGo: () => void; tone: string }) =>
    <Button size="sm" variant="outline" disabled={busy} className="gap-1.5" style={arming === id ? { borderColor: tone, color: tone } : undefined}
      onClick={() => arming === id ? onGo() : setArming(id)}>{icon}{arming === id ? `Tap again to ${label.toLowerCase()}` : label}</Button>;

  const open = data?.disputes.filter(d => !d.excluded) ?? [], excluded = data?.disputes.filter(d => d.excluded) ?? [];
  const r = data?.retention, toRemove = r ? r.quarantine + r.answers + r.exclusions : 0;

  return (
    <div className="rounded-xl p-3 space-y-3" style={{ background: "rgba(251,191,36,0.03)", border: "1px solid rgba(251,191,36,0.16)" }}>
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-white/80 flex items-center gap-2"><Gavel className="w-3.5 h-3.5" style={{ color: "#fbbf24" }} />Disputes &amp; retention</div>
          <p className="text-[10px] mt-1 text-white/40">Practice games where a player said “Not me”. Exclude keeps the game out for good; Re-open clears both answers so each player is asked again. Every decision is logged. Nothing here changes the live Shadow.</p>
        </div>
        <Button onClick={load} disabled={busy} variant="outline" className="gap-2 shrink-0"><RefreshCw className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} />Refresh</Button>
      </div>

      {error && <p role="alert" className="text-xs" style={{ color: "#ff9b9b" }}>{error}</p>}

      <div className="space-y-2">
        <div className="text-[10px] uppercase tracking-wider text-white/40">Waiting for a decision · {open.length}</div>
        {!open.length && <p className="text-xs text-white/35">No open disputes.</p>}
        {open.map(d => <div key={d.sessionId} className="rounded-lg p-3 space-y-2" style={panel}>
          <div className="flex flex-wrap justify-between gap-2 text-xs">
            <span className="text-white/85 font-bold">{d.players[0]} v {d.players[1]} <span className="text-white/40 font-normal">· {d.game} · #{d.sessionId}</span></span>
            <span className="text-white/40">{when(d.playedAt)}</span>
          </div>
          <ul className="text-xs space-y-0.5">{d.responses.map(x => <li key={x.playerId} style={{ color: x.response === "DISPUTED" ? "#fca5a5" : "#86efac" }}>
            {x.name}: {x.response === "DISPUTED" ? "Not me" : "That was me"} <span className="text-white/30">· {when(x.at)}</span></li>)}</ul>
          <input value={notes[d.sessionId] ?? ""} onChange={e => setNotes(n => ({ ...n, [d.sessionId]: e.target.value }))} maxLength={300}
            placeholder="Note for the log (optional)" aria-label={`Note for session ${d.sessionId}`}
            className="w-full rounded-md px-2 py-1.5 text-xs text-white" style={{ background: "#171522", border: "1px solid rgba(255,255,255,0.12)" }} />
          <div className="flex flex-wrap gap-2">
            <Armed id={`x${d.sessionId}`} label="Exclude for good" tone="#fca5a5" icon={<XCircle className="w-3.5 h-3.5" />} onGo={() => decide(d, "EXCLUDE")} />
            <Armed id={`r${d.sessionId}`} label="Re-open" tone="#fbbf24" icon={<RotateCcw className="w-3.5 h-3.5" />} onGo={() => decide(d, "REOPEN")} />
          </div>
        </div>)}
      </div>

      {excluded.length > 0 && <div className="space-y-2">
        <div className="text-[10px] uppercase tracking-wider text-white/40">Excluded · {excluded.length}</div>
        {excluded.map(d => <div key={d.sessionId} className="rounded-lg p-3 flex flex-wrap items-center justify-between gap-2" style={panel}>
          <div className="text-xs"><span className="text-white/80">{d.players[0]} v {d.players[1]}</span> <span className="text-white/40">· #{d.sessionId} · excluded {when(d.excluded!.at)}</span>
            {d.excluded!.note && <div className="text-white/45 mt-0.5">“{d.excluded!.note}”</div>}</div>
          <Armed id={`u${d.sessionId}`} label="Restore" tone="#86efac" icon={<Undo2 className="w-3.5 h-3.5" />} onGo={() => decide(d, "RESTORE")} />
        </div>)}
      </div>}

      {r && <div className="rounded-lg p-3 space-y-2" style={panel}>
        <div className="text-xs font-bold text-white/75 flex items-center gap-2"><Archive className="w-3.5 h-3.5" />Retention</div>
        <p className="text-[10px] text-white/40">Practice games older than {r.windowDays} days never count. This removes what was derived from them (check results, players' answers, exclusions) and anything left from deleted games. The Practice games themselves are never touched.</p>
        <div className="grid grid-cols-3 gap-2 text-xs">
          {([["Check results", r.quarantine], ["Answers", r.answers], ["Exclusions", r.exclusions]] as const).map(([l, n]) =>
            <div key={l} className="rounded-md p-2" style={{ background: "rgba(0,0,0,0.18)" }}><div className="text-white/40 text-[10px]">{l}</div><div className="text-white/85 tabular-nums">{n}</div></div>)}
        </div>
        {toRemove > 0
          ? <Armed id="retention" label={`Remove ${toRemove} rows`} tone="#fbbf24" icon={<Archive className="w-3.5 h-3.5" />} onGo={() => post(`${API}/retention`)} />
          : <p className="text-xs text-white/35">Nothing to remove.</p>}
      </div>}

      {data && data.actions.length > 0 && <details className="text-xs">
        <summary className="cursor-pointer text-white/55">Decision log · {data.actions.length}</summary>
        <ul className="mt-2 space-y-1">{data.actions.map(a => <li key={a.id} className="flex flex-wrap gap-x-2 text-white/55">
          <span className="text-white/80">{ACTION_LABEL[a.action]}</span>{a.sessionId && <span>#{a.sessionId}</span>}<span className="text-white/30">{when(a.at)}</span>
          {a.note && <span className="text-white/45">“{a.note}”</span>}</li>)}</ul>
      </details>}
    </div>
  );
}
