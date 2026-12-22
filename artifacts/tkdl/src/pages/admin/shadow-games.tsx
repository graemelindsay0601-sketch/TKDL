import { useEffect, useState } from "react";

type Side = { id: number; rowId?: number; name: string; darts: number; removed: boolean };
type Game = { kind: "practice" | "other"; id: number; playedAt: string; game: string; source: string; players: Side[] };
const SOURCE: Record<string, string> = { practice: "Practice", tournament: "Tournament", online: "Online", career: "Career", boss_battle: "Boss Battle",
  board_curse: "Board Curse", mirror_season: "Mirror Season", shadow_doubles: "Shadow Doubles", gauntlet: "Gauntlet", team: "Team games" };

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * Two-player Practice games count towards both players' Shadows, logged in or not. A name picked on a
 * shared device isn't proof of who threw, so a game can be taken out of one player's Shadow here.
 * The game stays in Practice history and stats either way.
 */
export function ShadowGamesAdmin() {
  const [games, setGames] = useState<Game[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => fetch("/api/admin/shadow-games", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then(d => setGames(d?.games ?? [])).catch(() => setGames([]));
  useEffect(() => { void load(); }, []);
  const toggle = async (g: Game, p: Side) => {
    const key = `${g.kind}${g.id}:${p.id}`;
    if (!p.removed && !window.confirm(`Take this game out of ${p.name}'s Shadow? Their ${p.darts} darts stop counting. You can put it back.`)) return;
    setBusy(key);
    await fetch(g.kind === "other" ? `/api/admin/shadow-game-darts/${p.rowId}` : `/api/admin/shadow-games/${g.id}/${p.id}`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ removed: !p.removed }) }).catch(() => {});
    setBusy(null); void load();
  };
  if (!games) return <p className="text-xs text-white/40">Loading…</p>;
  return (
    <div className="space-y-2">
      <p className="text-[11px] text-white/45">Every game played on the scorer counts towards each player's Shadow (Practice, tournaments, online, Career, Boss Battle and the rest), whoever was logged in. If someone was picked by mistake, take the game out of their Shadow. The game itself stays where it was.</p>
      {games.length === 0 ? <p className="text-xs text-white/35">No games yet.</p> : games.map(g => (
        <div key={`${g.kind}${g.id}`} className="rounded-lg p-2.5" style={{ background: "rgba(0,0,0,0.18)", border: "1px solid rgba(255,255,255,0.06)" }}>
          <div className="text-[11px] text-white/45"><b className="text-white/70">{SOURCE[g.source] ?? g.source}</b> · {g.game} · {when(g.playedAt)}</div>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {g.players.map(p => (
              <div key={p.id} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5" style={{ background: p.removed ? "rgba(255,92,147,0.08)" : "rgba(255,255,255,0.03)" }}>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white/85 truncate" style={{ textDecoration: p.removed ? "line-through" : undefined }}>{p.name}</div>
                  <div className="text-[10px] text-white/40">{p.darts} darts · {p.removed ? "not in Shadow" : "in Shadow"}</div>
                </div>
                <button type="button" disabled={busy === `${g.kind}${g.id}:${p.id}`} onClick={() => void toggle(g, p)}
                  className="text-[10px] font-bold uppercase tracking-wider rounded-md px-2 py-1 shrink-0"
                  style={{ border: `1px solid ${p.removed ? "rgba(74,222,128,0.4)" : "rgba(255,92,147,0.4)"}`, color: p.removed ? "#86efac" : "#ff8ab3" }}>
                  {p.removed ? "Put back" : "Remove"}
                </button>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
