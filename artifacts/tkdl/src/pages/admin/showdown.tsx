import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import type { Showdown } from "@/pages/showdown";

type Data = { month: string; monthName: string; auto: boolean; showdown: Showdown | null; pool: number[]; players: { id: number; name: string; active: boolean }[] };

/**
 * Showdown admin: start the month (draws two captains, opens a week of picks), pick for a captain
 * who isn't on the app (from the Showdown page itself), close picks early, add a late joiner,
 * remove a wrong result, or switch on auto-start for each new month.
 */
export function ShowdownAdmin() {
  const { toast } = useToast();
  const [d, setD] = useState<Data | null>(null);
  const [pool, setPool] = useState<Set<number>>(new Set());
  const [days, setDays] = useState(7);
  const [add, setAdd] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/showdown", { credentials: "include" });
      if (r.ok) { const x = await r.json() as Data; setD(x); setPool(new Set(x.pool)); }
    } catch { /* shown as loading */ }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const call = async (url: string, method: string, body?: unknown, ok?: string) => {
    setBusy(true);
    try {
      const r = await fetch(url, { method, credentials: "include", headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
      const x = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((x as { error?: string }).error ?? "Something went wrong");
      if (ok) toast({ title: ok });
      await load();
    } catch (e) { toast({ title: "Showdown", description: (e as Error).message, variant: "destructive" }); }
    setBusy(false);
  };

  if (!d) return <div className="px-1 py-3 text-sm text-white/50">Loading…</div>;
  const s = d.showdown;
  const inShowdown = new Set(s ? [...s.teams.a, ...s.teams.b].map(p => p.id).concat(s.available.map(p => p.id)) : []);

  return (
    <div className="space-y-4 px-1 pt-3 pb-1 text-sm">
      <p className="text-xs leading-relaxed text-white/60">
        Two captains are drawn at random (last month's sit it out) and get a week to pick teams in snake order. When the week's up,
        anyone left is shared out by a hidden skill ranking so the teams come out even. Games between the teams count for the team, never for league points.
        To pick for a captain who isn't on the app, open the <a href="/showdown" className="underline">Showdown page</a> while you're unlocked here.
      </p>

      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={d.auto} disabled={busy} onChange={e => call("/api/admin/showdown/auto", "PUT", { on: e.target.checked }, e.target.checked ? "Auto-start on" : "Auto-start off")} />
        Start a new Showdown automatically each month (with every active player)
      </label>

      {!s ? (
        <div className="space-y-2 rounded-lg border border-white/10 p-3">
          <h3 className="font-bold">Start the {d.monthName} Showdown</h3>
          <p className="text-xs text-white/50">Who's in? ({pool.size} ticked)</p>
          <div className="flex flex-wrap gap-2">
            {d.players.filter(p => p.active || pool.has(p.id)).map(p => (
              <button key={p.id} type="button" onClick={() => setPool(prev => { const n = new Set(prev); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })}
                className="rounded-full border px-3 py-1 text-xs" style={{ borderColor: pool.has(p.id) ? "#ff005c" : "rgba(255,255,255,.15)", color: pool.has(p.id) ? "#fff" : "rgba(255,255,255,.5)", background: pool.has(p.id) ? "rgba(255,0,92,.15)" : "none" }}>
                {p.name}
              </button>
            ))}
          </div>
          <label className="block pt-1 text-xs text-white/50">Pick week: {days} day{days === 1 ? "" : "s"}
            <input type="range" min={1} max={14} value={days} onChange={e => setDays(Number(e.target.value))} className="ml-2 align-middle" />
          </label>
          <button type="button" disabled={busy || pool.size < 4} onClick={() => { if (window.confirm(`Draw two captains from ${pool.size} players and open ${days} days of picks?`)) void call("/api/admin/showdown/start", "POST", { pool: [...pool], days }, "Captains drawn"); }}
            className="rounded bg-pink-600 px-3 py-2 font-bold text-white disabled:opacity-40">Draw captains</button>
        </div>
      ) : (
        <div className="space-y-2 rounded-lg border border-white/10 p-3">
          <h3 className="font-bold">{s.monthName}: Team {s.captains.a.name} v Team {s.captains.b.name}</h3>
          <p className="text-xs text-white/60">
            {s.status === "picking" ? `Picking: ${s.teams.a.length + s.teams.b.length} placed, ${s.available.length} left. Next: ${s.turn?.captainName} (pick ${s.turn?.pickNo}). Closes ${new Date(s.pickDeadline).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.`
              : s.status === "live" ? `Live: ${s.score.a}–${s.score.b}, ${s.matchups.played} of ${s.matchups.total} match-ups played.` : "Finished."}
          </p>
          {s.status === "picking" && (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => call("/api/admin/showdown/extend", "POST", { days: 1 }, "Picks extended by a day")} className="rounded border border-white/15 px-2 py-1 text-xs">+1 day</button>
              <button type="button" disabled={busy} onClick={() => { if (window.confirm("Close picks now and share out everyone left?")) void call("/api/admin/showdown/close-picks", "POST", {}, "Teams set"); }} className="rounded border border-white/15 px-2 py-1 text-xs">Close picks and share out the rest</button>
            </div>
          )}
          <div className="flex items-center gap-2 pt-1">
            <select value={add} onChange={e => setAdd(e.target.value)} className="flex-1 rounded border bg-background p-2 text-xs">
              <option value="">Add a player{ s.status === "live" ? " (goes on the team that needs them)" : " (into the pick pool)"}…</option>
              {d.players.filter(p => !inShowdown.has(p.id)).map(p => <option key={p.id} value={p.id}>{p.name}{p.active ? "" : " (not active)"}</option>)}
            </select>
            <button type="button" disabled={busy || !add} onClick={() => { void call("/api/admin/showdown/add", "POST", { playerId: Number(add) }, "Added"); setAdd(""); }} className="rounded border border-white/15 px-2 py-2 text-xs">Add</button>
          </div>
          {s.games.length > 0 && (
            <div className="space-y-1 pt-2">
              <div className="text-xs uppercase tracking-wider text-white/50">Results</div>
              {s.games.map(g => (
                <div key={g.id} className="flex items-center justify-between gap-2 rounded border border-white/10 px-2 py-1 text-xs">
                  <span>{g.winner} beat {g.loser} · {g.gameType}</span>
                  <button type="button" onClick={() => { if (window.confirm(`Remove ${g.winner} v ${g.loser}?`)) void call(`/api/admin/showdown/games/${g.id}`, "DELETE", undefined, "Result removed"); }} className="rounded border border-white/15 px-2 py-0.5">Remove</button>
                </div>
              ))}
            </div>
          )}
          <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Scrap the whole ${s.monthName} Showdown (teams and results) so it can be started again?`)) void call("/api/admin/showdown/current", "DELETE", undefined, "Showdown scrapped"); }}
            className="mt-2 rounded border border-red-500/40 px-2 py-1 text-xs text-red-300">Scrap this month's Showdown</button>
        </div>
      )}
    </div>
  );
}
