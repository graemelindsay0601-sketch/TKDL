// Rivalries part 3: the rivalry story on the head-to-head page. Heat meter, tale of the tape from
// both players' Player Cards, biggest wins, runs, record by game, season series history, and grudge
// matches (rivalry points only, never league points).
import { useCallback, useEffect, useState } from "react";
import { Crown, Flame, Gauge, Hourglass, Swords, Trophy, Zap } from "lucide-react";
import { useCurrentPlayer } from "@/context/auth";
import { cardBand, CARD_GAME_NAME, type CardGame } from "@/lib/darts-rules";
import "./rivalry-story.css";

type BigWin = { matchId: number; playedAt: string; value: number; gameType: string } | null;
type Side = { wins: number; longestRun: number; quickestWin: BigWin; biggestStake: BigWin; biggestSwing: BigWin; upsets: number };
type Grudge = { id: number; game: string; gameName: string; message: string | null; status: string; challengerId: number; challenger: string; rivalId: number; rival: string;
  winnerId: number | null; reportedBy: number | null; next: "answer" | "waiting-answer" | "report" | "confirm" | "waiting-confirm" | null };
type Pair = {
  a: { id: number; name: string }; b: { id: number; name: string };
  rivalry: { heat: number; level: string; levelName: string; leadChanges: number } | null;
  story: { a: Side; b: Side; current: { id: number; length: number } | null; leadChanges: number; biggestLead: { id: number; by: number } | null;
    byGame: { gameType: string; a: number; b: number }[]; first: { matchId: number; playedAt: string; winnerId: number } | null };
  series: { id: number; status: string; season: string | null; winnerId: number | null; score: [number, number] }[];
  grudges: { aWins: number; bWins: number; open: Grudge | null; recent: Grudge[]; canCall: boolean; meetings: number; minMeetings: number };
};
type AllCards = { playerId: number; cards: Record<CardGame, { overall: number } | null> }[];

const GAMES = [{ id: "501", name: "501" }, { id: "301", name: "301" }, { id: "cricket", name: "Cricket" }, { id: "atw", name: "Around the World" }];
const gameLabel = (g: string) => g.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
const LEVEL_COLOR: Record<string, string> = { sparring: "#9aa3b5", rivals: "#ffb400", bitter: "#ff6a00", arch: "#ff2d55" };

async function post(url: string, body?: unknown) {
  const r = await fetch(url, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Something went wrong");
  return j;
}

export function RivalryStory({ a, b }: { a: number; b: number }) {
  const me = useCurrentPlayer()?.playerId ?? null;
  const [d, setD] = useState<Pair | null>(null);
  const [cards, setCards] = useState<AllCards | null>(null);
  const load = useCallback(() => { fetch(`/api/rivalries/pair/${a}/${b}`, { credentials: "include" }).then(r => r.ok ? r.json() : null).then(setD).catch(() => {}); }, [a, b]);
  useEffect(() => { setD(null); load(); }, [load]);
  useEffect(() => { fetch("/api/player-cards").then(r => r.ok ? r.json() : null).then(setCards).catch(() => {}); }, []);
  if (!d) return null;
  const { story: s } = d;
  const name = (id: number) => (id === d.a.id ? d.a.name : d.b.name);
  const total = s.a.wins + s.b.wins;
  const lvlColor = d.rivalry ? LEVEL_COLOR[d.rivalry.level] : "#9aa3b5";
  const cardOf = (pid: number) => cards?.find(c => c.playerId === pid)?.cards;
  const ca = cardOf(d.a.id), cb = cardOf(d.b.id);
  const tape = (["501", "301", "CRICKET", "ATW"] as CardGame[]).filter(g => ca?.[g] || cb?.[g]);

  return (
    <section className="rst" style={{ ["--lv" as string]: lvlColor }}>
      {/* Heat */}
      <div className="rst-heat">
        <div className="rst-heat-top">
          <span className="rst-k"><Flame size={13} /> Rivalry heat</span>
          {d.rivalry ? <span className="rst-level">{d.rivalry.levelName}</span> : <span className="rst-level off">Not a rivalry yet</span>}
        </div>
        <div className="rst-meter"><i style={{ width: `${d.rivalry?.heat ?? 0}%` }} /><b>{d.rivalry?.heat ?? 0}</b></div>
        <div className="rst-facts">
          <span><b>{total}</b> meetings</span>
          <span><b>{s.leadChanges}</b> lead changes</span>
          {s.biggestLead && <span>Biggest lead <b>{name(s.biggestLead.id)} +{s.biggestLead.by}</b></span>}
          {s.current && s.current.length >= 2 && <span className="hot">{name(s.current.id)} has won <b>{s.current.length}</b> in a row</span>}
        </div>
        {!d.rivalry && total < 3 && <p className="rst-note">They need {3 - total} more meeting{3 - total === 1 ? "" : "s"} for a rivalry to start.</p>}
      </div>

      {/* Tale of the tape */}
      {tape.length > 0 && (
        <div className="rst-block">
          <div className="rst-k"><Gauge size={13} /> Tale of the tape · Player Cards</div>
          {tape.map(g => {
            const x = ca?.[g]?.overall ?? null, y = cb?.[g]?.overall ?? null;
            return (
              <div key={g} className="rst-tape">
                <span className={`v l ${x != null && y != null && x > y ? "lead" : ""}`} style={x != null ? { color: bandColor(x) } : undefined}>{x ?? "–"}</span>
                <div className="bars">
                  <i className="l" style={{ width: `${x ? Math.max(6, ((x - 40) / 59) * 100) : 0}%` }} />
                  <em>{CARD_GAME_NAME[g]}</em>
                  <i className="r" style={{ width: `${y ? Math.max(6, ((y - 40) / 59) * 100) : 0}%` }} />
                </div>
                <span className={`v r ${x != null && y != null && y > x ? "lead" : ""}`} style={y != null ? { color: bandColor(y) } : undefined}>{y ?? "–"}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Biggest wins + runs */}
      {total > 0 && (
        <div className="rst-block">
          <div className="rst-k"><Trophy size={13} /> Their best against each other</div>
          <div className="rst-duel">
            <div className="rst-row head"><b>{d.a.name}</b><em>vs</em><b>{d.b.name}</b></div>
            {row("Longest winning run", s.a.longestRun || null, s.b.longestRun || null, v => `${v}`)}
            {row("Quickest win", s.a.quickestWin?.value ?? null, s.b.quickestWin?.value ?? null, v => `${v} darts`, true)}
            {row("Biggest stake won", s.a.biggestStake?.value ?? null, s.b.biggestStake?.value ?? null, v => `${v} pts`)}
            {row("Biggest Elo swing", s.a.biggestSwing?.value ?? null, s.b.biggestSwing?.value ?? null, v => `+${v}`)}
            {row("Upset wins", s.a.upsets || null, s.b.upsets || null, v => `${v}`)}
          </div>
        </div>
      )}

      {/* Record by game */}
      {s.byGame.length > 1 && (
        <div className="rst-block">
          <div className="rst-k"><Zap size={13} /> Record by game</div>
          {s.byGame.slice(0, 6).map(g => (
            <div key={g.gameType} className="rst-game">
              <span className={g.a > g.b ? "lead" : ""}>{g.a}</span><em>{gameLabel(g.gameType)}</em><span className={g.b > g.a ? "lead" : ""}>{g.b}</span>
            </div>
          ))}
        </div>
      )}

      {/* Season series history */}
      {d.series.length > 0 && (
        <div className="rst-block">
          <div className="rst-k"><Crown size={13} /> Season series</div>
          <div className="rst-series">
            {d.series.map(x => (
              <span key={x.id} className={x.status}>
                {x.season ?? "Season"} · {x.status === "active" ? "live" : x.winnerId ? `${name(x.winnerId)} won` : "drawn"} {x.score[0]}–{x.score[1]}
              </span>
            ))}
          </div>
        </div>
      )}

      <GrudgeBlock d={d} me={me} reload={load} />
    </section>
  );
}

function bandColor(v: number) { const b = cardBand(v).id; return b === "elite" ? "#ff4fd8" : b === "gold" ? "#ffd24a" : b === "silver" ? "#cfd6e4" : "#d08a54"; }

function row(label: string, x: number | null, y: number | null, fmt: (v: number) => string, lowerWins = false) {
  const lead = x != null && y != null && x !== y ? ((lowerWins ? x < y : x > y) ? "l" : "r") : x != null && y == null ? "l" : y != null && x == null ? "r" : "";
  return (
    <div className="rst-row" key={label}>
      <span className={`v ${lead === "l" ? "lead" : ""}`}>{x != null ? fmt(x) : "–"}</span>
      <em>{label}</em>
      <span className={`v ${lead === "r" ? "lead" : ""}`}>{y != null ? fmt(y) : "–"}</span>
    </div>
  );
}

function GrudgeBlock({ d, me, reload }: { d: Pair; me: number | null; reload: () => void }) {
  const g = d.grudges;
  const [game, setGame] = useState("501");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const opp = me === d.a.id ? d.b : d.a;
  const act = async (url: string, body?: unknown) => { setBusy(true); setErr(null); try { await post(url, body); reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const o = g.open;
  const other = o ? (o.challengerId === me ? o.rival : o.challenger) : "";
  return (
    <div className="rst-block grudge">
      <div className="rst-k"><Swords size={13} /> Grudge matches <small>Rivalry points only, never league points</small></div>
      <div className="rst-grec"><b>{g.aWins}</b><em>{d.a.name} · grudge record · {d.b.name}</em><b>{g.bWins}</b></div>

      {o && (
        <div className="rst-open">
          <div><strong>{o.challenger} called out {o.rival} at {o.gameName}</strong>{o.message && <small>"{o.message}"</small>}</div>
          {o.next === "answer" && <div className="rst-btns"><button disabled={busy} className="yes" onClick={() => act(`/api/grudges/${o.id}/accept`)}>Accept</button><button disabled={busy} onClick={() => act(`/api/grudges/${o.id}/decline`)}>Decline</button></div>}
          {o.next === "waiting-answer" && <p className="rst-wait"><Hourglass size={13} /> Waiting for {other} to accept</p>}
          {o.next === "report" && <div className="rst-btns"><span>Played it? Who won?</span>
            <button disabled={busy} className="yes" onClick={() => act(`/api/grudges/${o.id}/report`, { winnerId: o.challengerId })}>{o.challenger}</button>
            <button disabled={busy} className="yes" onClick={() => act(`/api/grudges/${o.id}/report`, { winnerId: o.rivalId })}>{o.rival}</button></div>}
          {o.status === "accepted" && o.next === null && <p className="rst-wait"><Hourglass size={13} /> On: waiting for the result</p>}
          {o.next === "confirm" && <div className="rst-btns"><span>{o.winnerId === me ? "They say you won" : `They say ${o.winnerId === o.challengerId ? o.challenger : o.rival} won`}</span>
            <button disabled={busy} className="yes" onClick={() => act(`/api/grudges/${o.id}/confirm`)}>Confirm</button><button disabled={busy} onClick={() => act(`/api/grudges/${o.id}/dispute`)}>Dispute</button></div>}
          {o.next === "waiting-confirm" && <p className="rst-wait"><Hourglass size={13} /> Waiting for {other} to confirm (it confirms itself after 48 hours)</p>}
        </div>
      )}

      {g.canCall && me && (
        <div className="rst-call">
          <div className="rst-games">{GAMES.map(x => <button key={x.id} className={game === x.id ? "on" : ""} onClick={() => setGame(x.id)}>{x.name}</button>)}</div>
          <input value={msg} maxLength={100} onChange={e => setMsg(e.target.value)} placeholder={`A word for ${opp.name} (optional)`} />
          <button className="go" disabled={busy} onClick={() => act("/api/grudges", { rivalId: opp.id, game, message: msg })}><Swords size={14} /> Call {opp.name} out</button>
          <p className="rst-note">Win: 3 Rivalry Points. Lose: 1 for turning up. Grudge wins unlock exclusive rivalry gear.</p>
        </div>
      )}
      {!o && !g.canCall && me && (me === d.a.id || me === d.b.id) && g.meetings < g.minMeetings && (
        <p className="rst-note">Grudge matches open up after {g.minMeetings} league meetings ({g.meetings} so far).</p>
      )}
      {g.recent.length > 0 && <div className="rst-series">{g.recent.map(x => <span key={x.id} className="won">{x.gameName} · {x.winnerId === x.challengerId ? x.challenger : x.rival} won</span>)}</div>}
      {err && <p className="rst-err">{err}</p>}
    </div>
  );
}
