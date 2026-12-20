import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import type { Showdown } from "@/pages/showdown";

type DP = { id: number; name: string; named: boolean };
type Draft = { month: string; monthName: string; rolls: number; balance: string; teams: { a: DP[]; b: DP[] } };
type Data = { month: string; monthName: string; auto: boolean; showdown: Showdown | null; pool: number[]; players: { id: number; name: string; active: boolean }[];
  next: { month: string; monthName: string; scheduled: Showdown | null }; draft: Draft | null };

/**
 * Showdown admin: preview a month's teams (drawn fair and random), reroll as often as you like,
 * confirm (next month's go live on the 1st), add a late joiner, remove a wrong result, or switch on
 * auto-draw for months nobody confirmed.
 */
export function ShowdownAdmin() {
  const { toast } = useToast();
  const [d, setD] = useState<Data | null>(null);
  const [pool, setPool] = useState<Set<number>>(new Set());
  const [drawFor, setDrawFor] = useState<string | null>(null);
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
  // Which month the preview is for: next month by default; this month too while it has no Showdown.
  const months = [...(!s ? [{ month: d.month, name: d.monthName }] : []), ...(!d.next.scheduled ? [{ month: d.next.month, name: d.next.monthName }] : [])];
  const target = months.find(m => m.month === (drawFor ?? d.draft?.month)) ?? months.find(m => m.month === d.next.month) ?? months[0];
  const draft = d.draft && target && d.draft.month === target.month ? d.draft : null;
  const draw = () => target && call("/api/admin/showdown/draft", "POST", { month: target.month, pool: [...pool] });
  const teamName = (xs: DP[]) => `Team ${(xs.find(p => p.named)?.name ?? "?").split(" ")[0]}`;

  return (
    <div className="space-y-4 px-1 pt-3 pb-1 text-sm">
      <p className="text-xs leading-relaxed text-white/60">
        The two teams are drawn for you: even on the hidden skill ranking, random, and mixed up from last month. Draw a preview,
        reroll as often as you like, then confirm. Next month's teams go live on the 1st. Games between the teams never touch league points.
      </p>

      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={d.auto} disabled={busy} onChange={e => call("/api/admin/showdown/auto", "PUT", { on: e.target.checked }, e.target.checked ? "Auto-draw on" : "Auto-draw off")} />
        If nobody confirms teams, draw them automatically on the 1st (with every active player)
      </label>

      {d.next.scheduled && (
        <div className="space-y-2 rounded-lg border p-3" style={{ borderColor: "rgba(74,222,128,.35)", background: "rgba(74,222,128,.05)" }}>
          <h3 className="font-bold">{d.next.monthName}: confirmed, goes live on the 1st</h3>
          <DraftTeams a={d.next.scheduled.teams.a.map(p => ({ id: p.id, name: p.name, named: p.how === "captain" }))} b={d.next.scheduled.teams.b.map(p => ({ id: p.id, name: p.name, named: p.how === "captain" }))} />
          <p className="text-[11px] text-white/45">Players aren't told until the 1st.</p>
          <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Take back the ${d.next.monthName} teams so you can draw again?`)) void call("/api/admin/showdown/scheduled", "DELETE", undefined, "Teams taken back"); }}
            className="rounded border border-white/15 px-2 py-1 text-xs">Take back and redraw</button>
        </div>
      )}

      {target && (
        <div className="space-y-2 rounded-lg border border-white/10 p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold">{target.name} teams</h3>
            {months.length > 1 && (
              <div className="flex gap-1">{months.map(m => (
                <button key={m.month} type="button" onClick={() => setDrawFor(m.month)} className="rounded-full border px-2 py-0.5 text-[11px]"
                  style={{ borderColor: m.month === target.month ? "#ff005c" : "rgba(255,255,255,.15)", color: m.month === target.month ? "#fff" : "rgba(255,255,255,.5)" }}>{m.name}</button>
              ))}</div>
            )}
          </div>
          <p className="text-xs text-white/50">Who's in? ({pool.size} ticked)</p>
          <div className="flex flex-wrap gap-2">
            {d.players.filter(p => p.active || pool.has(p.id)).map(p => (
              <button key={p.id} type="button" onClick={() => setPool(prev => { const n = new Set(prev); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })}
                className="rounded-full border px-3 py-1 text-xs" style={{ borderColor: pool.has(p.id) ? "#ff005c" : "rgba(255,255,255,.15)", color: pool.has(p.id) ? "#fff" : "rgba(255,255,255,.5)", background: pool.has(p.id) ? "rgba(255,0,92,.15)" : "none" }}>
                {p.name}
              </button>
            ))}
          </div>
          {draft ? (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-[11px] text-white/50"><span>Preview · draw {draft.rolls}</span><span>Balance: <b className="text-white/80">{draft.balance}</b></span></div>
              <DraftTeams a={draft.teams.a} b={draft.teams.b} />
              <div className="flex gap-2 pt-1">
                <button type="button" disabled={busy || pool.size < 4} onClick={draw} className="flex-1 rounded border border-white/20 px-3 py-2 font-bold">{busy ? "Drawing…" : "Reroll"}</button>
                <button type="button" disabled={busy} onClick={() => { if (window.confirm(target.month === d.month ? `Confirm ${teamName(draft.teams.a)} v ${teamName(draft.teams.b)} and start ${target.name} now? Everyone gets told.` : `Confirm ${teamName(draft.teams.a)} v ${teamName(draft.teams.b)} for ${target.name}? They go live on the 1st.`)) void call("/api/admin/showdown/confirm", "POST", {}, target.month === d.month ? "Showdown started" : `${target.name} teams confirmed`); }}
                  className="flex-1 rounded bg-pink-600 px-3 py-2 font-bold text-white disabled:opacity-40">Confirm</button>
              </div>
              <p className="text-[11px] text-white/45">Changed who's in? Reroll to draw with the new list.</p>
            </div>
          ) : (
            <button type="button" disabled={busy || pool.size < 4} onClick={draw} className="rounded bg-pink-600 px-3 py-2 font-bold text-white disabled:opacity-40">{busy ? "Drawing…" : "Draw teams"}</button>
          )}
        </div>
      )}

      {s && (
        <div className="space-y-2 rounded-lg border border-white/10 p-3">
          <h3 className="font-bold">{s.monthName}: Team {s.captains.a.name} v Team {s.captains.b.name}</h3>
          <p className="text-xs text-white/60">
            {s.status === "picking" ? `Picking: ${s.teams.a.length + s.teams.b.length} placed, ${s.available.length} left. Next: ${s.turn?.captainName} (pick ${s.turn?.pickNo}). Closes ${new Date(s.pickDeadline).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.`
              : s.status === "live" ? `Live: ${s.score.a}–${s.score.b}, ${s.gamesPlayed} games played.` : "Finished."}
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
                  {(g.source ?? "showdown") !== "showdown" ? <span className="text-white/40">from the league</span> : <button type="button" onClick={() => { if (window.confirm(`Remove ${g.winner} v ${g.loser}?`)) void call(`/api/admin/showdown/games/${g.id}`, "DELETE", undefined, "Result removed"); }} className="rounded border border-white/15 px-2 py-0.5">Remove</button>}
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

function DraftTeams({ a, b }: { a: DP[]; b: DP[] }) {
  const col = (xs: DP[], c: string) => (
    <div className="flex-1 rounded-md p-2" style={{ background: `${c}14`, border: `1px solid ${c}55` }}>
      <div className="mb-1 text-[11px] font-bold uppercase tracking-wider" style={{ color: c }}>Team {(xs.find(p => p.named)?.name ?? "?").split(" ")[0]} · {xs.length}</div>
      {xs.map(p => <div key={p.id} className="text-xs text-white/85">{p.name}{p.named && <span className="ml-1 text-white/40">(team name)</span>}</div>)}
    </div>
  );
  return <div className="flex gap-2">{col(a, "#ff3d7f")}{col(b, "#3aa8ff")}</div>;
}
