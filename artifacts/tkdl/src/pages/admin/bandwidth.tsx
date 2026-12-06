// Admin: what used outbound bandwidth (what Render bills), per day and per route, from the server's meter.
import { useEffect, useState } from "react";

type Month = { bytes: number; firstDay: string | null; daysCounted: number; projectedBytes: number; allowanceBytes: number };
type Report = { month?: Month; routes: { route: string; bytes: number; requests: number; notModified: number }[]; days: { day: string; bytes: number; requests: number }[] };
const mb = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2)} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${(b / 1024).toFixed(0)} KB`);
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

export function BandwidthPanel() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Report | null>(null);
  useEffect(() => { fetch(`/api/admin/bandwidth?days=${days}`, { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then(setData).catch(() => {}); }, [days]);
  if (!data) return <p className="text-xs text-white/40">Loading…</p>;
  const total = data.routes.reduce((n, r) => n + r.bytes, 0);
  const max = Math.max(1, ...data.days.map(d => d.bytes));
  return (
    <div className="space-y-4 text-sm">
      {data.month && (() => {
        const m = data.month, pct = Math.min(100, (m.projectedBytes / m.allowanceBytes) * 100), over = m.projectedBytes > m.allowanceBytes;
        return (
          <div className="rounded-xl border border-white/10 p-3 space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs text-white/60">This month so far</span>
              <b className="text-white">{mb(m.bytes)}</b>
            </div>
            <div className="h-2 rounded-full bg-white/5 overflow-hidden"><span className={`block h-full ${over ? "bg-red-500" : "bg-emerald-400"}`} style={{ width: `${pct}%` }} /></div>
            <p className="text-xs text-white/60">
              On track for <b className={over ? "text-red-400" : "text-emerald-300"}>{mb(m.projectedBytes)}</b> of the free {mb(m.allowanceBytes)} this month
              {m.firstDay && m.daysCounted < 7 ? ` (only ${m.daysCounted} day${m.daysCounted === 1 ? "" : "s"} counted so far, so a rough guess)` : ""}.
            </p>
          </div>
        );
      })()}
      <p className="text-xs text-white/50 leading-relaxed">
        What the server sent out (compressed): replies to browsers, plus "[database]" for what it sent to Neon, which
        Render also bills. Counted from the update that added this, so earlier days in the month aren't included.
      </p>
      <div className="flex gap-2">
        {[1, 7, 30].map(n => (
          <button key={n} type="button" onClick={() => setDays(n)}
            className={`px-3 py-1 rounded-full text-xs font-bold border ${days === n ? "bg-yellow-400 text-black border-yellow-400" : "border-white/15 text-white/70"}`}>
            {n === 1 ? "Today" : `${n} days`}
          </button>
        ))}
        <span className="ml-auto text-xs text-white/60 self-center">Total <b className="text-white">{mb(total)}</b></span>
      </div>
      {data.days.length > 1 && (
        <div className="space-y-1">
          {data.days.map(d => (
            <div key={d.day} className="flex items-center gap-2 text-xs">
              <span className="w-24 text-white/50">{day(d.day)}</span>
              <span className="flex-1 h-2 rounded-full bg-white/5 overflow-hidden"><span className="block h-full bg-yellow-400/80" style={{ width: `${(d.bytes / max) * 100}%` }} /></span>
              <span className="w-16 text-right text-white/80">{mb(d.bytes)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="rounded-xl overflow-hidden border border-white/10">
        {data.routes.slice(0, 25).map(r => (
          <div key={r.route} className="flex items-center gap-2 px-3 py-2 text-xs border-b border-white/5 last:border-0">
            <span className="flex-1 truncate font-mono text-white/80" title={r.route}>{r.route}</span>
            {r.requests > 0 && <span className="text-white/40 whitespace-nowrap">{r.requests.toLocaleString("en-GB")} req{r.notModified ? ` · ${Math.round((r.notModified / r.requests) * 100)}% unchanged` : ""}</span>}
            <span className="w-16 text-right font-bold text-white">{mb(r.bytes)}</span>
          </div>
        ))}
        {!data.routes.length && <p className="px-3 py-3 text-xs text-white/40">Nothing counted yet.</p>}
      </div>
    </div>
  );
}
