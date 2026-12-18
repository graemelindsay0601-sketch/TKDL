import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import "./play-wizard.css";
import "@/styles/showdown.css";

/**
 * Showdown: a monthly team competition alongside the league. Two captains are drawn, pick their teams
 * over a week (snake order), anyone left is shared out fairly, then every game between the two teams
 * is a point for the winner's team. Separate from league points; straight wins and losses.
 */

type Team = "a" | "b";
type P = { id: number; name: string };
type Member = P & { how: "captain" | "pick" | "auto" | "late"; pickNo: number | null; w: number; l: number };
export type Showdown = {
  id: number; month: string; monthName: string; status: "picking" | "live" | "finished"; winner: Team | "tie" | null;
  captains: Record<Team, P>; firstPick: Team; pickDeadline: string;
  turn: { pickNo: number; team: Team; captainId: number; captainName: string } | null;
  available: P[]; teams: Record<Team, Member[]>; score: Record<Team, number>;
  matchups: { total: number; played: number }; toPlay: { a: P; b: P }[]; toPlayMine: boolean;
  games: { id: number; winnerId: number; loserId: number; winner: string; loser: string; gameType: string; playedAt: string; team: Team | null }[];
  myTeam: Team | null; canPick: boolean;
};
type Current = { enabled: boolean; isAdmin?: boolean; me?: number | null; showdown?: Showdown | null; last?: Showdown | null };

async function api<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method: body === undefined ? "GET" : "POST", credentials: "include", headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { error?: string }).error ?? "Something went wrong");
  return d as T;
}

const initials = (n: string) => n.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
const teamName = (s: Showdown, t: Team) => `Team ${s.captains[t].name.split(" ")[0]}`;
const when = (iso: string) => {
  const d = new Date(iso), days = Math.floor((Date.now() - d.getTime()) / 86400000);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
};
function closes(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  const d = new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  if (ms <= 0) return `Picks closed ${d}`;
  const h = Math.floor(ms / 3600000);
  return `Picks close ${d} · ${h >= 48 ? `${Math.floor(h / 24)} days left` : h >= 1 ? `${h}h left` : "under an hour left"}`;
}

export default function ShowdownPage() {
  const [data, setData] = useState<Current | null>(null);
  const reload = useCallback(() => api<Current>("/api/showdown/current").then(setData).catch(() => setData({ enabled: false })), []);
  useEffect(() => {
    void reload();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void reload(); }, 15000);
    return () => window.clearInterval(t);
  }, [reload]);

  if (!data) return <div className="msw sd"><div className="msw-bg" /><div className="sd-empty">Loading…</div></div>;
  if (!data.enabled) return <div className="msw sd"><div className="msw-bg" /><Hero kicker="Monthly teams" title={<>The <span>Showdown</span></>} /><p className="sd-sub">Showdown is still being tested. It'll appear here when it's switched on.</p></div>;
  const s = data.showdown;
  return (
    <div className="msw sd">
      <div className="msw-bg" />
      {!s && <NoneYet last={data.last ?? null} isAdmin={!!data.isAdmin} />}
      {s?.status === "picking" && <Picking s={s} isAdmin={!!data.isAdmin} onChange={d => setData(x => ({ ...x!, showdown: d }))} />}
      {s && s.status !== "picking" && <Month s={s} />}
      {s && data.last && <LastResult s={data.last} />}
    </div>
  );
}

function Hero({ kicker, title, sub }: { kicker: string; title: React.ReactNode; sub?: string }) {
  return <div className="sd-hero"><div className="sd-kick">{kicker}</div><div className="sd-h1">{title}</div>{sub && <p className="sd-sub">{sub}</p>}</div>;
}

function Rules({ s }: { s?: Showdown }) {
  const a = s?.captains.a.name.split(" ")[0] ?? "A", b = s?.captains.b.name.split(" ")[0] ?? "B";
  const [f, o] = s?.firstPick === "b" ? [b, a] : [a, b];
  return (
    <div className="sd-rules">
      <div><i>1</i>Two captains are drawn at random each month. Last month's captains sit the draw out.</div>
      <div><i>2</i>Captains pick in snake order ({f}, {o}, {o}, {f}, {f}…) on their own phones, any time during the pick week.</div>
      <div><i>3</i>Anyone not picked when the week is up is shared out so the teams come out even.</div>
      <div><i>4</i>All month, a game against someone on the other team is a Showdown game. You two pick the game. Win it, your team gets the win.</div>
      <div><i>5</i>Each pairing counts once a month. It never touches league points. Most wins at the end of the month takes it.</div>
    </div>
  );
}

function NoneYet({ last, isAdmin }: { last: Showdown | null; isAdmin: boolean }) {
  const [, nav] = useLocation();
  return (
    <>
      <Hero kicker="Monthly teams" title={<>The <span>Showdown</span></>} sub="Two captains, picked teams, one month. Wins against the other team are all that count." />
      <div className="sd-card sd-wait"><b>No Showdown running yet</b><p>{isAdmin ? "Start this month's from Admin: it draws the two captains and opens a week of picks." : "When it starts, the two captains are drawn here and picks open for a week."}</p>
        {isAdmin && <button type="button" className="sd-btn" onClick={() => nav("/admin#showdown")}>Open Admin</button>}</div>
      <div className="sd-sec">How it works</div>
      <Rules />
      {last && <LastResult s={last} />}
    </>
  );
}

function Captains({ s }: { s: Showdown }) {
  return (
    <div className="sd-rev">
      {(["a", "b"] as Team[]).map((t, i) => (
        <div key={t} style={{ display: "contents" }}>
          {i === 1 && <div className="sd-vs">VS</div>}
          <div className={`sd-cc ${t}`}><div className="av">{initials(s.captains[t].name)}</div><small>★ CAPTAIN</small><b>{s.captains[t].name}</b><p>{s.firstPick === t ? "Picks first" : "Picks second"}</p></div>
        </div>
      ))}
    </div>
  );
}

function TeamCols({ s, mini, record }: { s: Showdown; mini?: boolean; record?: boolean }) {
  const sub = (m: Member) => record ? `${m.w} W · ${m.l} L` : m.how === "captain" ? "" : m.how === "pick" ? `PICK ${m.pickNo}` : m.how === "auto" ? "SHARED OUT" : "LATE JOINER";
  return (
    <div className={`sd-ros ${mini ? "mini" : ""}`}>
      {(["a", "b"] as Team[]).map(t => (
        <div key={t} className={`sd-col ${t}`}>
          {s.teams[t].map(m => (
            <div key={m.id} className="sd-p"><div className="av">{initials(m.name)}</div>
              <div className="n">{m.name}{m.how === "captain" && <span className="cap">C</span>}{sub(m) && <small>{sub(m)}</small>}</div></div>
          ))}
        </div>
      ))}
    </div>
  );
}

function Picking({ s, isAdmin, onChange }: { s: Showdown; isAdmin: boolean; onChange: (s: Showdown) => void }) {
  const { toast } = useToast();
  const [sel, setSel] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [rank, setRank] = useState<Map<number, number>>(new Map());
  useEffect(() => {
    fetch("/api/leaderboard", { credentials: "include" }).then(r => r.json()).then((rows: { playerId: number; position: number }[]) =>
      setRank(new Map(rows.map(r => [r.playerId, r.position])))).catch(() => {});
  }, []);
  useEffect(() => { if (sel && !s.available.some(p => p.id === sel)) setSel(null); }, [s, sel]);
  const t = s.turn!;
  const mayPick = s.canPick || isAdmin;
  const order = Array.from({ length: Math.min(8, s.available.length) }, (_, i) => {
    const no = t.pickNo + i;
    const team: Team = no <= 1 ? s.firstPick : Math.floor(no / 2) % 2 === 1 ? (s.firstPick === "a" ? "b" : "a") : s.firstPick;
    return { no, team };
  });
  const pick = async () => {
    if (!sel) return;
    setBusy(true);
    try { onChange((await api<{ showdown: Showdown }>("/api/showdown/pick", { playerId: sel })).showdown); setSel(null); }
    catch (e) { toast({ title: "Couldn't pick", description: (e as Error).message, variant: "destructive" }); }
    setBusy(false);
  };
  const selName = s.available.find(p => p.id === sel)?.name;
  return (
    <>
      <Hero kicker={`${s.monthName} Showdown · Pick week`} title={<>The <span>Pick</span></>} sub={closes(s.pickDeadline)} />
      <Captains s={s} />
      <div className={`sd-clock ${t.team}`}>
        <div className="av">{initials(t.captainName)}</div>
        <div className="t"><small>ON THE CLOCK · PICK {t.pickNo}</small><b>{s.canPick ? "Your pick" : t.captainName}</b></div>
      </div>
      <div className="sd-order">{order.map((o, i) => <i key={o.no} className={`${o.team} ${i === 0 ? "now" : ""}`}>{o.no}</i>)}</div>
      <TeamCols s={s} mini />
      <div className="sd-sec">Still available <em>{s.available.length} left</em></div>
      <div className="sd-pool">
        {s.available.map(p => (
          <button key={p.id} type="button" disabled={!mayPick} className={`sd-pc ${sel === p.id ? "sel" : ""}`} onClick={() => setSel(sel === p.id ? null : p.id)}>
            <div className="av">{initials(p.name)}</div><b>{p.name}</b><small>{rank.get(p.id) ? `#${rank.get(p.id)} IN LEAGUE` : "\u00a0"}</small>
          </button>
        ))}
      </div>
      {mayPick && (
        <button type="button" className="sd-cta" disabled={!sel || busy} onClick={pick}>
          {busy ? "Picking…" : sel ? (s.canPick ? `Pick ${selName}` : `Pick ${selName} for ${t.captainName.split(" ")[0]}`) : s.canPick ? "Choose your pick" : `Choose for ${t.captainName.split(" ")[0]}`}
        </button>
      )}
      {!s.canPick && !isAdmin && <p className="sd-note">Waiting for {t.captainName} to pick. This updates on its own.</p>}
      {isAdmin && !s.canPick && <p className="sd-note">Admin: you're picking for {t.captainName} because they can't do it themselves.</p>}
      <div className="sd-sec">How it works</div>
      <Rules s={s} />
    </>
  );
}

function Month({ s }: { s: Showdown }) {
  const [, nav] = useLocation();
  const total = s.score.a + s.score.b;
  const pa = total ? (s.score.a / total) * 100 : 50;
  const end = new Date(`${s.month}-01T12:00:00Z`); end.setUTCMonth(end.getUTCMonth() + 1);
  const daysLeft = Math.max(0, Math.ceil((end.getTime() - Date.now()) / 86400000) - 1);
  const done = s.status === "finished";
  return (
    <>
      <Hero kicker={`${s.monthName} Showdown${done ? " · Final" : ""}`} title={<>{done ? (s.winner === "tie" ? <>All <span>square</span></> : <>{teamName(s, s.winner as Team)} <span>wins</span></>) : <>The <span>Showdown</span></>}</>} />
      <div className="sd-sb"><div className="in">
        <div className="sbr">
          <div className="tm a"><small>TEAM</small><b>{s.captains.a.name.split(" ")[0]}</b><strong>{s.score.a}</strong></div>
          <div className="sd-vs">VS</div>
          <div className="tm b"><small>TEAM</small><b>{s.captains.b.name.split(" ")[0]}</b><strong>{s.score.b}</strong></div>
        </div>
        <div className="bar"><i className="a" style={{ width: `${pa}%` }} /><i className="b" style={{ width: `${100 - pa}%` }} /></div>
        <div className="meta"><span>{s.matchups.played} of {s.matchups.total} match-ups played</span><span>{done ? "Finished" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`}</span></div>
      </div></div>
      {!done && s.toPlay.length > 0 && (
        <>
          <div className="sd-sec">{s.toPlayMine ? "Your games to play" : "Still to play"} <em>{s.matchups.total - s.matchups.played}</em></div>
          <div className="sd-todo">
            {s.toPlay.slice(0, 6).map(m => (
              <div key={`${m.a.id}-${m.b.id}`} className="sd-td">
                <div className="x"><span className="ca">{m.a.name}</span><span className="v">V</span><span className="cb">{m.b.name}</span></div>
                <button type="button" onClick={() => nav(`/submit?showdown=${m.a.id}-${m.b.id}`)}>Result</button>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="sd-sec">Teams</div>
      <TeamCols s={s} record />
      {s.games.length > 0 && <>
        <div className="sd-sec">Latest</div>
        {s.games.slice(0, 8).map(g => (
          <div key={g.id} className="sd-res"><span className={`dot ${g.team ?? ""}`} />{g.winner} beat {g.loser} · {g.gameType}<em>{when(g.playedAt)}</em></div>
        ))}
      </>}
      <div className="sd-sec">How it works</div>
      <Rules s={s} />
    </>
  );
}

function LastResult({ s }: { s: Showdown }) {
  const label = s.winner === "tie" ? `Shared ${s.score.a}–${s.score.b}` : `${teamName(s, s.winner as Team)} won ${Math.max(s.score.a, s.score.b)}–${Math.min(s.score.a, s.score.b)}`;
  return <div className="sd-last"><small>{s.monthName} Showdown</small><b>{label}</b><p>{teamName(s, "a")} v {teamName(s, "b")}</p></div>;
}

/** For Submit: this month's Showdown teams (if one is live). */
export function useShowdownTeams() {
  const [d, setD] = useState<{ live: boolean; teams?: Record<Team, Member[]>; captains?: Record<Team, P>; played?: string[] } | null>(null);
  const reload = useCallback(() => api<typeof d>("/api/showdown/matchup").then(setD).catch(() => setD({ live: false })), []);
  useEffect(() => { void reload(); }, [reload]);
  const teamOf = useMemo(() => {
    const m = new Map<number, Team>();
    if (d?.teams) for (const t of ["a", "b"] as Team[]) for (const p of d.teams[t]) m.set(p.id, t);
    return m;
  }, [d]);
  return { data: d, teamOf, reload };
}
