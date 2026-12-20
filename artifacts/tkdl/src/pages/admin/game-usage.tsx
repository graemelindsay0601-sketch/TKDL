import { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { GameTypeOption } from "@/components/game-scorer";
import { buildFamilies, type Family } from "@/lib/game-families";

type Use = { league: number; league90: number; practice: number; practice90: number; last: string | null };
type Row = GameTypeOption & { enabled: boolean };

const ago = (iso: string | null) => {
  if (!iso) return "Never";
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d < 1 ? "Today" : d === 1 ? "Yesterday" : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`;
};

/**
 * Game usage (Graeme, 20 Dec 2026): how often each game family and each game in it is played, league and
 * practice, last 90 days and all time, so games nobody plays can be hidden. Hiding uses the same switch
 * as the Game Types manager: the game leaves every picker, and its old results stay.
 */
export function GameUsageAdmin() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [use, setUse] = useState<Record<string, Use>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const load = () => Promise.all([
    fetch("/api/admin/game-types", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : [])),
    fetch("/api/admin/game-types/usage", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : { usage: {} })),
  ]).then(([g, u]) => { setRows(g.map((x: any) => ({ ...x, rulesText: x.rulesText ?? null }))); setUse(u.usage ?? {}); }).catch(() => setRows([]));
  useEffect(() => { void load(); }, []);

  // Group every game, hidden ones too, so a hidden game can be switched back on.
  const families = useMemo(() => rows ? buildFamilies(rows.map(r => ({ ...r, enabled: true }))) : [], [rows]);
  const u = (k: string): Use => use[k] ?? { league: 0, league90: 0, practice: 0, practice90: 0, last: null };
  const famUse = (f: Family) => f.members.reduce((t, m) => {
    const x = u(m.key);
    return { all: t.all + x.league + x.practice, recent: t.recent + x.league90 + x.practice90, last: x.last && (!t.last || x.last > t.last) ? x.last : t.last };
  }, { all: 0, recent: 0, last: null as string | null });
  const sorted = [...families].sort((a, b) => famUse(b).recent - famUse(a).recent || famUse(b).all - famUse(a).all);
  const isOn = (key: string) => rows?.find(r => r.key === key)?.enabled !== false;
  const never = rows ? rows.filter(r => r.category !== "team" && r.enabled !== false && u(r.key).league + u(r.key).practice === 0).length : 0;
  const quiet = rows ? rows.filter(r => r.category !== "team" && r.enabled !== false && u(r.key).league + u(r.key).practice > 0 && u(r.key).league90 + u(r.key).practice90 === 0).length : 0;

  const toggle = async (r: Row) => {
    if (r.enabled && !window.confirm(`Hide ${r.name}? It leaves every game picker. Old results stay. You can switch it back on here.`)) return;
    setBusy(r.id);
    await fetch(`/api/admin/game-types/${r.id}`, { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !r.enabled }) }).catch(() => {});
    setBusy(null); void load();
  };

  if (!rows) return <p className="text-xs text-white/40">Loading…</p>;
  return (
    <div className="space-y-2">
      <p className="text-[11px] text-white/50">League matches and Practice games. Sorted by the last 90 days. Hiding a game takes it out of every picker; its old results stay.</p>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg p-2 text-center" style={{ background: "rgba(255,92,147,.07)", border: "1px solid rgba(255,92,147,.25)" }}>
          <div className="text-xl font-bold" style={{ fontFamily: "Oswald, sans-serif" }}>{never}</div><div className="text-[10px] uppercase tracking-wider text-white/50">never played</div></div>
        <div className="rounded-lg p-2 text-center" style={{ background: "rgba(255,210,74,.06)", border: "1px solid rgba(255,210,74,.25)" }}>
          <div className="text-xl font-bold" style={{ fontFamily: "Oswald, sans-serif" }}>{quiet}</div><div className="text-[10px] uppercase tracking-wider text-white/50">not in 90 days</div></div>
      </div>
      {sorted.map(f => {
        const t = famUse(f);
        const off = f.members.every(m => !isOn(m.key));
        return (
          <div key={f.id} className="rounded-lg" style={{ background: "rgba(0,0,0,.18)", border: `1px solid ${f.color}40`, opacity: off ? 0.55 : 1 }}>
            <button type="button" className="w-full flex items-center gap-2 px-2.5 py-2 text-left" onClick={() => setOpen(o => (o === f.id ? null : f.id))}>
              <span className="w-1.5 self-stretch rounded" style={{ background: f.color }} />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold truncate" style={{ fontFamily: "Oswald, sans-serif" }}>{f.name}{f.members.length > 1 && <span className="text-white/40 font-normal"> · {f.members.length}</span>}</span>
                <span className="block text-[10.5px] text-white/45">{t.last ? `Last played ${ago(t.last).toLowerCase()} · ${t.all} all time` : "Never played"}</span>
              </span>
              <span className="text-right">
                <span className="block text-base font-bold" style={{ fontFamily: "Oswald, sans-serif", color: t.recent ? "#fff" : "rgba(255,255,255,.35)" }}>{t.recent}</span>
                <span className="block text-[9px] uppercase tracking-wider text-white/40">90 days</span>
              </span>
              <ChevronDown className="w-4 h-4 text-white/40" style={{ transform: open === f.id ? "rotate(180deg)" : undefined }} />
            </button>
            {open === f.id && (
              <div className="px-2.5 pb-2 space-y-1">
                {f.members.map(m => {
                  const x = u(m.key); const r = rows.find(z => z.key === m.key)!;
                  return (
                    <div key={m.key} className="flex items-center gap-2 rounded-md px-2 py-1.5" style={{ background: "rgba(255,255,255,.03)" }}>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-semibold truncate" style={{ textDecoration: r.enabled ? undefined : "line-through" }}>{m.name}</div>
                        <div className="text-[10px] text-white/45">League {x.league90} / {x.league} · Practice {x.practice90} / {x.practice} · {ago(x.last)}</div>
                      </div>
                      <button type="button" disabled={busy === r.id} onClick={() => void toggle(r)} className="shrink-0 rounded-md px-2 py-1 text-[10px] font-bold uppercase tracking-wider"
                        style={{ border: `1px solid ${r.enabled ? "rgba(255,92,147,.4)" : "rgba(74,222,128,.4)"}`, color: r.enabled ? "#ff8ab3" : "#86efac" }}>{r.enabled ? "Hide" : "Show"}</button>
                    </div>
                  );
                })}
                <p className="text-[10px] text-white/35 px-1">Numbers are last 90 days / all time.</p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
