/** Dice Darts records (Graeme, 30 Dec 2026): who holds the crown, who's best on each colour, and what the dice do to everyone. */
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNowStrict } from "date-fns";
import { Crown } from "lucide-react";
import { colourName, side, SIDES, type DieKey, type Side } from "@/lib/dice-darts";
import { Avatar, type DicePlayer } from "./Avatar";
import { DieFace } from "./DieFace";
import "./dice-records.css";

type SideStat = { side: Side; visits: number; avg: number };
type Best = { playerId: number; value: number; at: string; sides: Side[] } | null;
type Reign = { playerId: number; since: string; beat: number | null; defences: number };
type Data = {
  games: number; king: Reign | null; past: Reign[];
  players: { id: number; played: number; won: number; legs: number; average: number | null; best: number; wins: Record<DieKey | "normal", number>; lucky: SideStat | null; unlucky: SideStat | null; most: { side: Side; times: number } | null; sidesSeen: number }[];
  colours: { colour: DieKey; top: { id: number; avg: number; wins: number }[] }[];
  pairs: { a: number; b: number; aWins: number; bWins: number }[];
  best: Record<"visit" | "average" | "finish" | "quick", Best>;
};
const ago = (at: string) => formatDistanceToNowStrict(new Date(at), { addSuffix: true });
const known = (l: Side[]) => l.filter(k => SIDES.some(s => s.key === k));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function DiceRecords({ players }: { players: DicePlayer[] }) {
  const q = useQuery<Data>({ queryKey: ["dice-records"], staleTime: 0, queryFn: async () => { const r = await fetch("/api/dice-darts/records", { credentials: "include" }); if (!r.ok) throw new Error(String(r.status)); return r.json(); } });
  const who = (id: number) => players.find(p => p.id === id) ?? { id, name: "Player" };
  if (q.isLoading) return <p className="dr-note" role="status">Loading the records…</p>;
  if (q.isError || !q.data) return <div className="dr-note"><p>Couldn't load the records.</p><button type="button" onClick={() => void q.refetch()}>Try again</button></div>;
  const d = q.data, seen = d.players.filter(p => p.played || p.lucky || p.most);
  if (!d.games && !seen.length) return <p className="dr-note">No games yet. Win the first one and you're the Dice King.</p>;
  const king = d.king && who(d.king.playerId);
  const BEST: [keyof Data["best"], string, (n: number) => string][] = [["visit", "Biggest visit", String], ["finish", "Highest finish", String], ["average", "Best match average", n => n.toFixed(1)], ["quick", "Quickest 501 leg", n => `${n} darts`]];
  return <div className="dr">
    {king && d.king && <section className="dr-king">
      <div className="pic"><Crown size={46} strokeWidth={1.6} aria-hidden="true" /><Avatar p={king} /></div>
      <p>Dice King</p><h2>{king.name}</h2>
      <span>{d.king.beat ? `Took it off ${who(d.king.beat).name} ${ago(d.king.since)}` : `First to win it, ${ago(d.king.since)}`}{d.king.defences ? `. Defended ${plural(d.king.defences, "time")}` : ""}.</span>
      <small>Beat {king.name} in any match and the crown is yours.</small>
      {d.past.length > 0 && <div className="past"><b>Before that</b>{d.past.map(r => <i key={r.since}>{who(r.playerId).name}</i>)}</div>}
    </section>}

    {d.colours.some(c => c.top.length) && <section><h3>Best on each colour</h3>
      <div className="dr-cols">{d.colours.map(c => { const [first, ...rest] = c.top; return <article key={c.colour} className={c.colour}>
        <em>{colourName(c.colour)}</em>
        {first ? <><Avatar p={who(first.id)} /><b>{who(first.id).name}</b><strong>{first.avg.toFixed(1)}</strong><small>average</small>
          {rest.length > 0 && <ol start={2}>{rest.map(r => <li key={r.id}><span>{who(r.id).name}</span>{r.avg.toFixed(1)}</li>)}</ol>}</> : <small className="none">Nobody has thrown 15 darts on it yet</small>}
      </article>; })}</div></section>}

    {BEST.some(([k]) => d.best[k]) && <section><h3>Records to beat</h3>
      <ul className="dr-best">{BEST.map(([k, label, show]) => { const b = d.best[k]; if (!b) return null; const on = known(b.sides); return <li key={k}><span><b>{label}</b><small>{who(b.playerId).name}{on.length ? `, on ${on.map(x => side(x).name).join(" + ")}` : ""}</small></span><strong>{show(b.value)}</strong></li>; })}</ul></section>}

    {seen.length > 0 && <section><h3>Everyone</h3>
      {seen.map(p => <article className="dr-p" key={p.id}>
        <header><Avatar p={who(p.id)} /><div><b>{who(p.id).name}</b><small>{p.played ? `Won ${p.won} of ${p.played}` : "Not played anyone yet"}{p.average !== null ? `, ${p.average.toFixed(1)} average` : ""}</small></div>
          <span className="dd-tally" role="img" aria-label={(["noob", "casual", "corrupt"] as const).map(c => `${colourName(c)} legs won ${p.wins[c]}`).join(", ")}>{(["noob", "casual", "corrupt"] as const).map(c => <i key={c} className={c}>{p.wins[c]}</i>)}</span></header>
        {p.lucky && p.unlucky ? <div className="luck">
          {([["Lucky side", p.lucky, "up"], ["Unlucky side", p.unlucky, "down"]] as const).map(([t, s, c]) => <div key={t} className={c}><DieFace k={s.side} /><span><small>{t}</small><b>{side(s.side).name}</b><em>{s.avg.toFixed(1)} a visit</em></span></div>)}
        </div> : <p>Roll a couple of sides three times each to see which is lucky.</p>}
      </article>)}
      <p className="dr-foot">The coloured numbers are legs won on green, blue and red. Lucky and unlucky sides are by points a visit, bot games and daily challenges included.</p></section>}

    {d.pairs.length > 0 && <section><h3>Head to head</h3>
      <ul className="dr-h2h">{d.pairs.map(p => { const n = p.aWins + p.bWins; return <li key={`${p.a}-${p.b}`}>
        <b className={p.aWins >= p.bWins ? "up" : ""}>{who(p.a).name}</b><strong>{p.aWins}–{p.bWins}</strong><b className={p.bWins >= p.aWins ? "up" : ""}>{who(p.b).name}</b>
        <i aria-hidden="true"><u style={{ width: `${(p.aWins / n) * 100}%` }} /></i></li>; })}</ul>
      <p className="dr-foot">Two-player matches only.</p></section>}
  </div>;
}
