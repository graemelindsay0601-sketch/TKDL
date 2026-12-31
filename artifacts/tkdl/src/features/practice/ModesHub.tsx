// Profile > Modes: every game mode's totals, and each game opening to the full look-back (Graeme, 30 Dec 2026: "detailed saved
// stats for everything"). Practice has its own tab, and league singles have Matches.
import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { format, isToday, isYesterday } from "date-fns";
import { ChevronRight, Swords } from "lucide-react";
import { Chapter, PmEmpty } from "@/components/premium/Premium";
import { SessionView } from "./SessionView";
import "@/pages/tournaments/tournaments.css";
import "./practice.css";

type Game = { kind: "log" | "practice"; id: number; source: string; game: string; won: boolean | null; detail: string | null; at: string; opponent: string | null; partners: string | null; avg: number | null; darts: number | null; s180: number };
type Mode = { source: string; name: string; played: number; won: number; lost: number; darts: number; s180: number; coHits: number; coAttempts: number; avg: number | null; best: number | null; last: string };
type Page = { modes: Mode[]; games: Game[]; more: boolean };
const num = (n: number) => n.toLocaleString("en-GB");
const day = (d: Date) => (isToday(d) ? "Today" : isYesterday(d) ? "Yesterday" : format(d, "EEEE d MMMM yyyy"));

export function ModesHub({ playerId, name, own }: { playerId: number; name: string; own: boolean }) {
  const [open, setOpen] = useState<Game | null>(null);
  const [mode, setMode] = useState<string | null>(null);
  const fetchPage = async (m: string | null, from: number): Promise<Page> => {
    const r = await fetch(`/api/players/${playerId}/modes?from=${from}${m ? `&source=${m}` : ""}`, { credentials: "include" }), j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? "Couldn't load their games"); return j as Page;
  };
  const q = useInfiniteQuery({ queryKey: ["player-modes", playerId, mode], initialPageParam: 0, queryFn: ({ pageParam }) => fetchPage(mode, pageParam),
    getNextPageParam: (p, all) => (p.more ? all.reduce((n, x) => n + x.games.length, 0) : undefined), staleTime: 30_000, placeholderData: p => p });
  if (q.isError) return <p className="tn-err">{(q.error as Error).message}</p>;
  if (!q.data) return <div className="tn-empty">Loading…</div>;
  const modes = q.data.pages[0].modes, games = q.data.pages.flatMap(p => p.games), m = modes.find(x => x.source === mode);
  if (!modes.length) return <div><Chapter title="Every game" accent="#a78bfa" /><PmEmpty accent="#a78bfa" icon={<Swords size={24} />} title="Nothing here yet" line={own ? "Play any game mode and it's kept here, dart by dart." : `${name} hasn't played any other modes yet.`} /></div>;
  const co = m?.coAttempts ? `${Math.round((m.coHits / m.coAttempts) * 100)}%` : null;
  let last = "";
  return (
    <div className="mh">
      <Chapter title="Every game" id="pm-every-game" accent="#a78bfa" aside={<span className="pm-chip">Tap a mode</span>} />
      <div className="mh-modes">
        {modes.map(x => (
          <button key={x.source} type="button" className={mode === x.source ? "on" : ""} aria-pressed={mode === x.source} onClick={() => setMode(s => (s === x.source ? null : x.source))}>
            <b>{x.name}</b><strong className="pm-num">{num(x.played)}</strong>
            <small>{x.won + x.lost ? `Won ${num(x.won)} of ${num(x.won + x.lost)}` : `game${x.played === 1 ? "" : "s"} played`}</small>
          </button>
        ))}
      </div>
      {m && <dl className="mh-nums">
        {([["Average", m.avg?.toFixed(1)], ["Best game", m.best?.toFixed(1)], ["180s", m.darts ? num(m.s180) : null], ["Checkouts", co], ["Darts", m.darts ? num(m.darts) : null]] as const).map(([k, v]) => <div key={k}><dd className="pm-num">{v ?? "–"}</dd><dt>{k}</dt></div>)}
      </dl>}
      {games.map(g => {
        const at = new Date(g.at), d = day(at), head = d !== last; last = d;
        return (
          <div key={`${g.kind}${g.id}`}>
            {head && <p className="ph-day">{d}</p>}
            <button type="button" className={`ph-game${g.won == null ? "" : g.won ? " won" : " lost"}`} onClick={() => setOpen(g)}>
              <span className="t">{g.won != null && <span className="r">{g.won ? "Won" : "Lost"}</span>}{g.opponent ? `v ${g.opponent}` : g.game}</span>
              <span className="g">{[g.opponent ? g.game : null, g.partners ? `with ${g.partners}` : null, g.detail, g.s180 ? `${g.s180} × 180` : null].filter(Boolean).join(" · ") || format(at, "HH:mm")}</span>
              {g.avg != null ? <span className="x"><b>{g.avg.toFixed(1)}</b><small>average</small></span> : g.darts ? <span className="x"><b>{g.darts}</b><small>darts</small></span> : null}
              <ChevronRight size={16} />
            </button>
          </div>
        );
      })}
      {q.hasNextPage && <button type="button" className="tn-btn ghost ph-more" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{q.isFetchingNextPage ? "Loading…" : "Show more"}</button>}
      {open && <SessionView sessionId={open.id} log={open.kind === "log"} onClose={() => setOpen(null)} />}
    </div>
  );
}
