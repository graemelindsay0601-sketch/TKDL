import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Globe, ChevronRight } from "lucide-react";
import { useOnlineAllowed } from "@/lib/online-access";
import "@/styles/online.css";
import { whenLooking } from "@/lib/user-idle";

/**
 * Links into online play from the rest of the app (Scorer, Submit, profiles). Hidden unless online
 * play is switched on for this player. `opp` pre-picks the opponent; league games are the default
 * from the league screens.
 */
export function PlayOnlineCard({ opp, oppName, league = true, title, sub }: { opp?: number | null; oppName?: string; league?: boolean; title?: string; sub?: string }) {
  const allowed = useOnlineAllowed();
  if (!allowed) return null;
  const href = `/online?${new URLSearchParams({ ...(opp ? { opp: String(opp) } : {}), ...(league ? { league: "1" } : {}) }).toString()}`;
  return (
    <Link href={href} className="ol-link-card">
      <span className="i"><Globe size={18} /></span>
      <span className="t"><b>{title ?? (oppName ? `Play ${oppName} online` : "Not in the same place? Play online")}</b>
        <small>{sub ?? "Scored live on both phones. League games go in when you both confirm."}</small></span>
      <ChevronRight size={18} />
    </Link>
  );
}

/** Hub: join a game with a code, or tap one that's waiting. */
export function JoinGameCard() {
  const allowed = useOnlineAllowed();
  const [, nav] = useLocation();
  const [code, setCode] = useState("");
  const [waiting, setWaiting] = useState<{ id: number; code: string; settings: { start: number; league?: boolean; stake?: number }; players: { name: string }[] }[]>([]);
  useEffect(() => {
    if (!allowed) return;
    const load = () => fetch("/api/online/open", { credentials: "include" }).then(r => r.json()).then(d => setWaiting(d.games ?? [])).catch(() => {});
    load(); const t = window.setInterval(whenLooking(load), 20000); return () => window.clearInterval(t);
  }, [allowed]);
  if (!allowed) return null;
  return (
    <div className="ol-hub">
      <div className="hd"><span className="i"><Globe size={16} /></span><b>Play online</b>{waiting.length > 0 && <em>{waiting.length} waiting</em>}</div>
      <div className="ol-code-in">
        <input value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4))} placeholder="CODE" aria-label="Online game code" />
        <button type="button" disabled={code.length !== 4} onClick={() => nav(`/online?code=${code}`)}>JOIN</button>
      </div>
      {waiting.slice(0, 2).map(g => (
        <button key={g.id} type="button" className="ol-row hot" onClick={() => nav(`/online?code=${g.code}`)}>
          <div><b>{g.players[0].name}</b><small>{g.settings.start} · {g.settings.league ? `league ${g.settings.stake} pts` : "friendly"} · waiting</small></div><span>JOIN</span>
        </button>
      ))}
      <Link href="/online" className="more">Start a game or challenge someone →</Link>
    </div>
  );
}
