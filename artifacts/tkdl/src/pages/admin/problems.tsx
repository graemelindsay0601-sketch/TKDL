import { useEffect, useState } from "react";
import { AlertTriangle, Check, ChevronDown, CloudOff, Bug, Save } from "lucide-react";

type Problem = { id: number; kind: "crash" | "error" | "save_failed"; message: string; where_path: string; detail: string | null; device: string | null;
  offline: boolean; count: number; first_at: string; last_at: string; cleared_at: string | null; player: string | null };

const KIND = {
  crash: { label: "Screen crashed", color: "#ff7aa8", Icon: AlertTriangle },
  save_failed: { label: "Save failed", color: "#ffd24a", Icon: Save },
  error: { label: "Error", color: "#93c5fd", Icon: Bug },
} as const;
const ago = (iso: string) => {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} days ago`;
};

/**
 * Problems players hit (Graeme, 22 Dec 2026): screen crashes, script errors and saves that failed,
 * from every phone and the work tablet. The same problem on the same screen is one line with a count.
 * Clear one once it's sorted; everything goes after 30 days.
 */
export function ProblemsAdmin() {
  const [rows, setRows] = useState<Problem[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const load = () => fetch("/api/admin/problems", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : { problems: [] })).then(d => setRows(d.problems)).catch(() => setRows([]));
  useEffect(() => { void load(); }, []);
  const clear = async (id?: number) => {
    await fetch(id ? `/api/admin/problems/${id}/clear` : "/api/admin/problems/clear-all", { method: "POST", credentials: "include" });
    void load();
  };
  if (!rows) return <p className="px-4 py-4 text-sm text-white/40">Loading…</p>;
  const live = rows.filter(r => !r.cleared_at), done = rows.filter(r => r.cleared_at);
  return (
    <div className="px-4 py-4 space-y-3">
      <p className="text-xs text-white/45">Crashes, errors and saves that failed on anyone's phone or the work tablet, recorded as they happen. A save that failed with no signal is sent once the device is back online. Ids in a screen's address are merged, so the same problem on any player's page is one line.</p>
      {live.length === 0 && <div className="rounded-lg p-3 flex items-center gap-2 text-sm" style={{ background: "rgba(34,197,94,.05)", border: "1px solid rgba(34,197,94,.22)", color: "#86efac" }}><Check className="w-4 h-4" />Nothing's gone wrong that needs a look.</div>}
      {live.length > 1 && <button onClick={() => void clear()} className="text-xs font-bold uppercase tracking-wider text-white/50 hover:text-white">Mark all as sorted</button>}
      {[...live, ...done].map(p => {
        const k = KIND[p.kind] ?? KIND.error;
        return (
          <div key={p.id} className="rounded-xl overflow-hidden" style={{ border: `1px solid ${p.cleared_at ? "rgba(255,255,255,.06)" : `${k.color}44`}`, background: p.cleared_at ? "rgba(255,255,255,.015)" : `${k.color}0d`, opacity: p.cleared_at ? 0.55 : 1 }}>
            <button className="w-full text-left px-3 py-2.5 flex items-start gap-3" onClick={() => setOpen(o => (o === p.id ? null : p.id))}>
              <k.Icon className="w-4 h-4 mt-0.5 shrink-0" style={{ color: k.color }} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2 flex-wrap">
                  <b className="text-[11px] uppercase tracking-wider" style={{ color: k.color, fontFamily: "Oswald, sans-serif" }}>{k.label}</b>
                  <span className="text-[11px] text-white/40">{p.where_path}</span>
                  {p.count > 1 && <span className="text-[10px] font-bold rounded-full px-1.5" style={{ background: `${k.color}26`, color: k.color }}>×{p.count}</span>}
                  {p.offline && <span className="inline-flex items-center gap-1 text-[10px] text-white/45"><CloudOff className="w-3 h-3" />no signal</span>}
                </div>
                <div className="text-sm text-white/85 break-words">{p.message}</div>
                <div className="text-[11px] text-white/35 mt-0.5">{ago(p.last_at)}{p.player ? ` · ${p.player}` : ""}{p.device ? ` · ${p.device}` : ""}{p.cleared_at ? " · sorted" : ""}</div>
              </div>
              <ChevronDown className="w-4 h-4 text-white/30 shrink-0" style={{ transform: open === p.id ? "rotate(180deg)" : undefined }} />
            </button>
            {open === p.id && <div className="px-3 pb-3 space-y-2">
              <div className="text-[11px] text-white/40">First seen {new Date(p.first_at).toLocaleString()} · last {new Date(p.last_at).toLocaleString()}</div>
              {p.detail && <pre className="text-[10px] leading-snug text-white/50 bg-black/40 rounded-lg p-2 overflow-x-auto max-h-48 whitespace-pre-wrap break-all">{p.detail}</pre>}
              {!p.cleared_at && <button onClick={() => void clear(p.id)} className="text-xs font-bold uppercase tracking-wider px-3 py-1.5 rounded-lg" style={{ border: "1px solid rgba(34,197,94,.35)", color: "#86efac" }}>Mark as sorted</button>}
            </div>}
          </div>
        );
      })}
    </div>
  );
}
