/** The daily challenge (Graeme, 30 Dec 2026): everybody gets the same eight rolls, and the best score of the day tops the board. */
import { useQuery } from "@tanstack/react-query";
import { Flame } from "lucide-react";
import { side, SIDES, type Side } from "@/lib/dice-darts";
import { Avatar, type DicePlayer } from "./Avatar";
import { DieFace } from "./DieFace";
import "./dice-records.css";

export type Daily = { day: string; rolls: Side[]; board: { playerId: number; score: number; goes: number }[]; yesterday: { playerId: number; score: number } | null; streak: number };
export const useDaily = (playerId: number | null, on = true) => useQuery<Daily>({ queryKey: ["dice-daily", playerId], enabled: on, staleTime: 0,
  queryFn: async () => { const r = await fetch(`/api/dice-darts/daily${playerId ? `?playerId=${playerId}` : ""}`, { credentials: "include" }); if (!r.ok) throw new Error(String(r.status)); return r.json(); } });

export function DailyBoard({ d, players, me }: { d: Daily; players: DicePlayer[]; me: number | null }) {
  const name = (id: number) => players.find(p => p.id === id) ?? { id, name: "Player" };
  return <section className="dr"><h3>Today's board</h3>
    {d.board.length ? <ol className="dr-board">{d.board.map((b, i) => <li key={b.playerId} className={`${i ? "" : "lead"}${b.playerId === me ? " me" : ""}`}><i>{i + 1}</i><Avatar p={name(b.playerId)} /><b>{name(b.playerId).name}</b><small>{b.goes > 1 ? `best of ${b.goes}` : ""}</small><strong>{b.score}</strong></li>)}</ol>
      : <p className="dr-note">Nobody has had a go yet. Set the score to beat.</p>}
    {d.yesterday && <p className="dr-foot">Yesterday's winner: {name(d.yesterday.playerId).name} with {d.yesterday.score}.</p>}
  </section>;
}

export function DiceDaily({ players, me, onMe, onPlay, ready }: { players: DicePlayer[]; me: number | null; onMe: (id: number) => void; onPlay: (d: Daily) => void; ready: boolean }) {
  const q = useDaily(me), d = q.data, who = players.find(p => p.id === me), best = d?.board.find(b => b.playerId === me);
  return <>
    <section className="dr-day">
      <h2>Eight rolls. Most points wins.</h2>
      <p>Everyone gets the same eight rolls today. One visit on each, three darts unless the dice says otherwise, and no finishing: just score. Go again if you like, your best one counts.</p>
      {d && who && d.streak > 1 && <span className="streak"><Flame size={17} aria-hidden="true" />{who.name} has played {d.streak} days in a row</span>}
    </section>
    {d && <section className="dr"><h3>Today's rolls</h3><ol className="dr-rolls">{d.rolls.filter(k => SIDES.some(s => s.key === k)).map((k, i) => <li key={i} title={side(k).rule}><DieFace k={k} /><span className="sr-only">{side(k).name}</span></li>)}</ol></section>}
    {q.isError && <div className="dr-note"><p>Couldn't load today's challenge.</p><button type="button" onClick={() => void q.refetch()}>Try again</button></div>}
    <h3>Who's playing</h3>
    <div className="dd-who">{players.map(p => <button type="button" key={p.id} aria-pressed={p.id === me} className={p.id === me ? "on" : ""} onClick={() => onMe(p.id)}><Avatar p={p} /><b>{p.name}</b></button>)}</div>
    {d && <DailyBoard d={d} players={players} me={me} />}
    <div className="dd-start-bar"><small>{best ? `${who?.name}'s best today: ${best.score}` : "Your best go of the day counts"}</small>
      <button type="button" className="dd-start" disabled={!d || !who || !ready} onClick={() => d && onPlay(d)}>{!who ? "Pick who's playing" : best ? "Go again" : "Start the challenge"}</button></div>
  </>;
}
