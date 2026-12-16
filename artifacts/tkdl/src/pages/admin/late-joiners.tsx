import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";

type Data = {
  seasonId: number | null;
  lateJoiners: { playerId: number; startPoints: number; joinedAt: string }[];
  players: { id: number; name: string; isActive: boolean; status: string; points: number; shiftWarsTeamId: number | null; inDoubles: boolean }[];
  suggest: { seasonStart: number; average: number; lowest: number };
  doublesTeams: { id: number; name: string; points: number; hasSpace: boolean }[];
  shiftWarsTeams: { id: number; name: string }[];
};

/**
 * Late joiners: let a player into this month's Singles on points you choose, and onto a Doubles team with a
 * free 3rd seat and a Shift Wars team. For the rest of the month they wear a Late joiner badge, can't be champion,
 * and points anyone wins or loses against them are left out of the title race.
 */
export function LateJoinersAdmin() {
  const { toast } = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [pid, setPid] = useState("");
  const [points, setPoints] = useState("25");
  const [doubles, setDoubles] = useState("");
  const [shift, setShift] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const r = await fetch("/api/admin/late-joiners", { credentials: "include" }); if (r.ok) setData(await r.json()); } catch { /* shown as loading */ }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const name = useMemo(() => new Map((data?.players ?? []).map(p => [p.id, p.name])), [data]);
  const lateIds = new Set((data?.lateJoiners ?? []).map(l => l.playerId));
  const player = data?.players.find(p => String(p.id) === pid);
  const free = (data?.doublesTeams ?? []).filter(t => t.hasSpace);
  const pts = Number(points);
  const ok = !!player && Number.isInteger(pts) && pts >= 1;

  const join = async () => {
    if (!player || !ok) return;
    const parts = [`${player.name} joins Singles on ${pts} pts`];
    if (doubles) parts.push(`3rd player on ${free.find(t => String(t.id) === doubles)?.name}`);
    if (shift) parts.push(`Shift Wars: ${data?.shiftWarsTeams.find(t => String(t.id) === shift)?.name}`);
    if (!window.confirm(`${parts.join("\n")}\n\nThey'll show as a Late joiner this month, can't win the title, and games against them are left out of the title race.`)) return;
    setBusy(true);
    try {
      const r = await fetch("/api/admin/late-joiners", { method: "POST", credentials: "include", headers: { "content-type": "application/json" },
        body: JSON.stringify({ playerId: player.id, points: pts, doublesTeamId: doubles ? Number(doubles) : null, shiftWarsTeamId: shift ? Number(shift) : null }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "Couldn't add them");
      toast({ title: `${d.name} is in`, description: [`${d.points} pts`, d.doubles && `Doubles: ${d.doubles}`, d.shift && `Shift Wars: ${d.shift}`].filter(Boolean).join(" · ") });
      setPid(""); setDoubles(""); setShift("");
      await load();
    } catch (e) { toast({ title: "Late joiner", description: e instanceof Error ? e.message : "Please try again", variant: "destructive" }); }
    finally { setBusy(false); }
  };

  const remove = async (id: number) => {
    if (!window.confirm(`Take the Late joiner mark off ${name.get(id)}? Their points and teams stay as they are, and their games count in the title race again.`)) return;
    const r = await fetch(`/api/admin/late-joiners/${id}`, { method: "DELETE", credentials: "include" });
    toast({ title: r.ok ? "Late joiner mark removed" : "Couldn't remove it", variant: r.ok ? undefined : "destructive" });
    await load();
  };

  if (!data) return <div className="px-1 py-3 text-sm text-white/50">Loading…</div>;
  if (!data.seasonId) return <div className="px-1 py-3 text-sm text-white/50">There's no Singles season running.</div>;

  const chip = (label: string, v: number) => (
    <button type="button" onClick={() => setPoints(String(v))} className="rounded-full border px-3 py-1 text-xs"
      style={{ borderColor: points === String(v) ? "#ffd24a" : "rgba(255,255,255,.15)", color: points === String(v) ? "#ffd24a" : "rgba(255,255,255,.7)" }}>
      {label} · {v}
    </button>
  );

  return (
    <div className="space-y-4 px-1 pt-3 pb-1 text-sm">
      <p className="text-xs leading-relaxed text-white/60">
        Let someone into this month's Singles after it started. You choose their points. For the rest of the month they show a
        <b className="text-white"> Late joiner</b> badge, can't be champion, and points anyone wins or loses against them don't count in the title race.
        It ends at the monthly reset.
      </p>

      <div className="space-y-2 rounded-lg border border-white/10 p-3">
        <label className="block text-xs uppercase tracking-wider text-white/50" htmlFor="lj-player">Player</label>
        <select id="lj-player" value={pid} onChange={e => { setPid(e.target.value); setDoubles(""); const p = data.players.find(x => String(x.id) === e.target.value); setShift(p?.shiftWarsTeamId ? String(p.shiftWarsTeamId) : ""); }}
          className="w-full rounded border bg-background p-2">
          <option value="">Pick a player…</option>
          {data.players.filter(p => !lateIds.has(p.id)).map(p => (
            <option key={p.id} value={p.id}>{p.name}{p.isActive ? ` (active, ${p.points} pts)` : " (not active)"}</option>
          ))}
        </select>
        <p className="text-xs text-white/40">New to the league? Make their account in User accounts first, then pick them here.</p>

        <label className="block pt-2 text-xs uppercase tracking-wider text-white/50" htmlFor="lj-points">Starting points</label>
        <div className="flex flex-wrap gap-2">
          {chip("Month start", data.suggest.seasonStart)}
          {chip("League average", data.suggest.average)}
          {chip("Lowest active", data.suggest.lowest)}
        </div>
        <input id="lj-points" inputMode="numeric" value={points} onChange={e => setPoints(e.target.value.replace(/[^0-9]/g, ""))} className="w-32 rounded border bg-background p-2" />

        <label className="block pt-2 text-xs uppercase tracking-wider text-white/50" htmlFor="lj-doubles">Doubles (optional)</label>
        <select id="lj-doubles" value={doubles} onChange={e => setDoubles(e.target.value)} disabled={!player || player.inDoubles} className="w-full rounded border bg-background p-2 disabled:opacity-50">
          <option value="">{player?.inDoubles ? "Already on a Doubles team this month" : free.length ? "Not in Doubles" : "No team has a free 3rd seat"}</option>
          {free.map(t => <option key={t.id} value={t.id}>3rd player on {t.name} ({t.points} pts)</option>)}
        </select>

        <label className="block pt-2 text-xs uppercase tracking-wider text-white/50" htmlFor="lj-shift">Shift Wars (optional)</label>
        <select id="lj-shift" value={shift} onChange={e => setShift(e.target.value)} disabled={!player} className="w-full rounded border bg-background p-2 disabled:opacity-50">
          <option value="">No Shift Wars team</option>
          {data.shiftWarsTeams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>

        <button type="button" disabled={busy || !ok} onClick={join} className="mt-2 rounded bg-yellow-500 px-3 py-2 font-bold text-black disabled:opacity-40">
          {busy ? "Adding…" : player ? `Let ${player.name} in` : "Let them in"}
        </button>
      </div>

      <div className="space-y-2">
        <h3 className="font-bold">This month's late joiners</h3>
        {data.lateJoiners.length === 0 ? <div className="text-white/50">None yet.</div> : data.lateJoiners.map(l => (
          <div key={l.playerId} className="flex items-center justify-between gap-2 rounded border border-white/10 p-2">
            <div><b>{name.get(l.playerId) ?? `#${l.playerId}`}</b> <span className="text-white/50">· started on {l.startPoints} pts · {new Date(l.joinedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span></div>
            <button type="button" onClick={() => remove(l.playerId)} className="rounded border border-white/15 px-2 py-1 text-xs">Remove mark</button>
          </div>
        ))}
      </div>
    </div>
  );
}
