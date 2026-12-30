// Practice on a player's profile (Graeme, 30 Dec 2026): average and form, who they play, and every session,
// each opening to the full set-by-set breakdown.
import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { format, isToday, isYesterday } from "date-fns";
import { ChevronRight, Gauge, Target } from "lucide-react";
import { Bar, Chapter, DartboardBackdrop, Glow, PmCard, PmEmpty, Tile, TileGrid } from "@/components/premium/Premium";
import { SessionView } from "./SessionView";
import "@/pages/tournaments/tournaments.css";
import "./practice.css";

type Game = { id: number; game: string; gameKey: string; x01: boolean; won: boolean | null; detail: string | null; at: string; opponentId: number | null; opponent: string | null;
  group: string[] | null; groupWinner: string | null; avg: number | null; oppAvg: number | null; mpr: number | null; oppMpr: number | null; darts: number | null; s180: number; coHits: number; coAttempts: number };
type Page = { sessions: Game[]; more: boolean };
type Hub = Page & {
  totals: { sessions: number; days: number; played: number; won: number; darts: number; s180: number; coHits: number; coAttempts: number; avg: number | null; best: number | null };
  form: { id: number; at: string; avg: number }[]; games: { key: string; name: string; sessions: number }[]; rivals: { id: number; name: string; played: number; won: number }[] };
const get = async <T,>(url: string): Promise<T> => { const r = await fetch(url, { credentials: "include" }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? "Couldn't load practice"); return j as T; };
const num = (n: number) => n.toLocaleString("en-GB");
const day = (d: Date) => (isToday(d) ? "Today" : isYesterday(d) ? "Yesterday" : format(d, "EEEE d MMMM yyyy"));

export function PracticeHub({ playerId, name, own }: { playerId: number; name: string; own: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  const [game, setGame] = useState<string | null>(null);
  const [rival, setRival] = useState<number | null>(null);
  const hub = useQuery({ queryKey: ["practice-hub", playerId], queryFn: () => get<Hub>(`/api/players/${playerId}/practice-hub`), staleTime: 60_000 });
  const filter = `${game ? `&game=${encodeURIComponent(game)}` : ""}${rival ? `&opponent=${rival}` : ""}`;
  const list = useInfiniteQuery({ queryKey: ["practice-games", playerId, filter], enabled: !!hub.data, initialPageParam: 0,
    // The first page came with the hub, so the unfiltered list doesn't ask twice.
    queryFn: ({ pageParam }) => (!pageParam && !filter && hub.data ? Promise.resolve(hub.data as Page) : get<Page>(`/api/players/${playerId}/practice-hub?${pageParam ? `before=${pageParam}` : ""}${filter}`)),
    getNextPageParam: p => (p.more ? p.sessions[p.sessions.length - 1]?.id : undefined), staleTime: 60_000 });
  if (hub.isError) return <p className="tn-err">{(hub.error as Error).message}</p>;
  if (!hub.data) return <div className="tn-empty">Loading…</div>;
  const { totals: t, form, games, rivals } = hub.data;
  if (!t.sessions) return <div><Chapter title="Practice" accent="#ff5c93" /><PmEmpty accent="#ff5c93" icon={<Target size={24} />} title="No practice yet" line={own ? "Play a game in Practice and it shows up here, dart by dart." : `${name} hasn't played in Practice yet.`} /></div>;
  const co = t.coAttempts ? Math.round((t.coHits / t.coAttempts) * 100) : null;
  const rows = (list.data?.pages ?? []).flatMap(p => p.sessions);
  let last = "";
  return (
    <div>
      <Chapter title="Practice" id="pm-practice" accent="#ff5c93" aside={<span className="pm-chip">{num(t.sessions)} session{t.sessions === 1 ? "" : "s"}</span>} />
      {t.avg != null && (
        <PmCard accent="#ff5c93">
          <Glow x="95%" y="0%" color="#ff5c93" size={340} opacity={0.28} />
          <Glow x="0%" y="110%" color="#a855f7" size={300} opacity={0.2} />
          <DartboardBackdrop size={320} opacity={0.07} style={{ right: -110, top: -90 }} />
          <div className="ph-hero-in">
            <div className="ph-hero-top">
              <div><span className="pm-lab" style={{ color: "#ff8fb3" }}><Gauge size={12} />Practice average</span><b className="pm-num pm-chrome">{t.avg.toFixed(1)}</b></div>
              {t.best != null && <div className="ph-best"><b className="pm-num">{t.best.toFixed(1)}</b><small>best game</small></div>}
            </div>
          </div>
          {form.length > 1 && <Form form={form} />}
        </PmCard>
      )}
      <div style={{ marginTop: 12 }}>
        <TileGrid cols={[2, 4]} accent="#ff5c93">
          {[
            <Tile key="w" label="Won v players" color="#4ade80" value={t.played ? `${t.won}/${t.played}` : "–"} viz={t.played ? <Bar value={t.won / t.played} color="#4ade80" /> : undefined} />,
            <Tile key="c" label="Checkouts" color="#38bdf8" value={co == null ? "–" : `${co}%`} note={co == null ? undefined : `${num(t.coHits)} of ${num(t.coAttempts)}`} />,
            <Tile key="m" label="180s" color="#ff5a6e" value={num(t.s180)} />,
            <Tile key="d" label="Darts thrown" color="#c084fc" value={num(t.darts)} note={`over ${num(t.days)} day${t.days === 1 ? "" : "s"}`} />,
          ]}
        </TileGrid>
      </div>
      {rivals.length > 0 && <>
        <Chapter title={own ? "Who you play" : "Who they play"} accent="#ff5c93" aside={<span className="pm-chip">Tap to filter</span>} />
        <div className="ph-rivals">
          {rivals.map(r => (
            <button key={r.id} type="button" className={`ph-rival${rival === r.id ? " on" : ""}`} aria-pressed={rival === r.id} onClick={() => setRival(x => (x === r.id ? null : r.id))}>
              <b>{r.name}</b><strong>{r.won}<i>–</i>{r.played - r.won}</strong><Bar value={r.won / r.played} color="#ff5c93" /><small>{r.played} game{r.played === 1 ? "" : "s"}</small>
            </button>
          ))}
        </div>
      </>}
      <Chapter title="Sessions" id="pm-sessions" accent="#ff5c93" />
      {games.length > 1 && <div className="ph-chips">
        <button type="button" className={game ? "" : "on"} onClick={() => setGame(null)}>All</button>
        {games.map(g => <button key={g.key} type="button" className={game === g.key ? "on" : ""} onClick={() => setGame(x => (x === g.key ? null : g.key))}>{g.name}<small>{g.sessions}</small></button>)}
      </div>}
      {rows.map(g => {
        const at = new Date(g.at), d = day(at), head = d !== last; last = d;
        const x = g.avg != null && g.x01 ? [g.avg.toFixed(1), g.oppAvg != null ? `v ${g.oppAvg.toFixed(1)} avg` : "average"] : g.mpr != null ? [g.mpr.toFixed(2), g.oppMpr != null && g.opponent ? `v ${g.oppMpr.toFixed(2)} MPR` : "marks a round"] : null;
        return (
          <div key={g.id}>
            {head && <p className="ph-day">{d}</p>}
            <button type="button" className={`ph-game${g.won == null ? "" : g.won ? " won" : " lost"}`} onClick={() => setOpen(g.id)}>
              <span className="t">{g.won != null && <span className="r">{g.won ? "Won" : "Lost"}</span>}{g.group ? `${g.group.length} players` : g.opponent ? `v ${g.opponent}` : g.game}</span>
              <span className="g">{[g.group || g.opponent ? g.game : null, g.group && g.groupWinner ? `${g.groupWinner} won` : mySide(g), g.s180 ? `${g.s180} × 180` : null].filter(Boolean).join(" · ") || format(at, "HH:mm")}</span>
              {x && <span className="x"><b>{x[0]}</b><small>{x[1]}</small></span>}
              <ChevronRight size={16} />
            </button>
          </div>
        );
      })}
      {list.isFetching && !rows.length && <div className="tn-empty">Loading…</div>}
      {!list.isFetching && !rows.length && <div className="tn-empty">No sessions match that.</div>}
      {list.hasNextPage && <button type="button" className="tn-btn ghost ph-more" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{list.isFetchingNextPage ? "Loading…" : "Show more"}</button>}
      {open !== null && <SessionView sessionId={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** "3–2 sets" is saved winner first; from the loser's side it reads "2–3 sets". */
function mySide(g: Game): string | null {
  const m = g.won === false && g.opponent ? /^(\d+)\s*[–-]\s*(\d+)\s*(sets|legs)$/.exec(g.detail ?? "") : null;
  return m ? `${m[2]}–${m[1]} ${m[3]}` : g.detail;
}

/** Average over the last games, oldest on the left. */
function Form({ form }: { form: Hub["form"] }) {
  const W = 320, H = 92, vals = form.map(f => f.avg), lo = Math.min(...vals) - 2, hi = Math.max(...vals) + 2;
  const pt = form.map((f, i) => [6 + (i * (W - 12)) / (form.length - 1), H - 8 - ((f.avg - lo) / (hi - lo)) * (H - 22)] as const);
  const line = pt.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
  const end = pt[pt.length - 1];
  return (
    <div className="ph-form" role="img" aria-label={`Average over the last ${form.length} X01 games, from ${vals[0].toFixed(1)} to ${vals[vals.length - 1].toFixed(1)}`}>
      <svg viewBox={`0 0 ${W} ${H}`}>
        <defs><linearGradient id="phFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff5c93" stopOpacity=".35" /><stop offset="1" stopColor="#ff5c93" stopOpacity="0" /></linearGradient></defs>
        <path d={`${line} L${end[0]} ${H} L6 ${H} Z`} fill="url(#phFill)" />
        <path d={line} fill="none" stroke="#ff5c93" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={end[0]} cy={end[1]} r="4.5" fill="#fff" stroke="#ff5c93" strokeWidth="2.5" />
      </svg>
      <p><span>Last {form.length} X01 games</span><span>Latest {vals[vals.length - 1].toFixed(1)}</span></p>
    </div>
  );
}
