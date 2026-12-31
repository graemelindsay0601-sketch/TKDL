/** The end of a Dice Darts match: the roll that won it, how everyone did, and what the dice did to them. */
import { Link } from "wouter";
import { Check, Trophy } from "lucide-react";
import { NearlyThere } from "@/components/achievements-v2/NearlyThere";
import { colourName, DICE, readRecord, rolledBy, side, SIDES, type Colour } from "@/lib/dice-darts";
import { DailyBoard, useDaily } from "./DiceDaily";
import { DieFace } from "./DieFace";
import { DiceStage } from "./DiceStage";
import "./dice-darts.css";

type FinishProps = {
  dice: unknown; players: { id: number; name: string }[]; everyone?: { id: number; name: string }[]; winner: number; detail?: string; state: "saving" | "saved" | "waiting" | "error"; onAgain: () => void; onSetup: () => void;
};
const Saved = ({ state, says }: { state: FinishProps["state"]; says: string }) => <p className={`dd-saved ${state}`} role="status">{state === "saved" ? <><Check size={16} strokeWidth={3} />{says}</> : state === "error" ? "Couldn't save this one" : state === "waiting" ? "Kept safe on this phone. It will send by itself when the signal's back." : "Saving…"}</p>;

/** The end of the daily challenge: the score, each roll, and where it puts them. */
function DailyFinish({ dice, players, everyone, state, onAgain, onSetup }: FinishProps) {
  const r = readRecord(dice)!, d = r.daily!, me = players[0], q = useDaily(me.id, state === "saved"), at = q.data?.board.findIndex(b => b.playerId === me.id) ?? -1, mine = q.data?.board[at];
  return <div className="dd-page dd-fin lit-mix">
    <header><p>{me.name}'s daily challenge</p><h1>{d.score}</h1>
      <span>{r.seats[0].darts} darts, best visit {r.seats[0].best}</span>
      {mine && <em>{mine.score > d.score ? `Still ${mine.score} from an earlier go. ` : ""}{at === 0 ? (q.data!.board.length > 1 ? "Top of today's board" : "First on today's board") : `Number ${at + 1} today, ${q.data!.board[0].score - mine.score} behind ${everyone?.find(p => p.id === q.data!.board[0].playerId)?.name ?? "the lead"}`}</em>}</header>
    <section className="dr"><h3>Roll by roll</h3><ul className="dr-best">{d.rolls.filter(k => SIDES.some(s => s.key === k)).map((k, i) => <li key={i} style={{ ["--f" as string]: "46px" }}><DieFace k={k} /><span><b>{side(k).name}</b></span><strong>{r.by?.[0]?.[k]?.[2] ?? 0}</strong></li>)}</ul></section>
    {q.data && <DailyBoard d={q.data} players={everyone ?? players} me={me.id} />}
    <Saved state={state} says="Saved" />
    <div className="dd-ends"><button type="button" className="dd-go" onClick={onAgain}>Go again</button><button type="button" onClick={onSetup}>Back to the daily</button></div>
    {state === "saved" && <NearlyThere players={players} areas={["MODES"]} />}
  </div>;
}

export function DiceFinish(p: FinishProps) { return readRecord(p.dice)?.daily ? <DailyFinish {...p} /> : <MatchFinish {...p} />; }
function MatchFinish({ dice, players, winner, detail, state, onAgain, onSetup }: FinishProps) {
  const r = readRecord(dice), last = (r?.last ?? r?.rolls.filter(x => x[0] === winner).at(-1)?.[1] ?? []).filter(k => SIDES.some(s => s.key === k)), names = players.map(p => p.name);
  const mostOf = (i: number) => (r ? rolledBy(r, i).slice(0, 4) : []);
  const order = players.map((_, i) => i).sort((a, b) => Number(b === winner) - Number(a === winner));
  const lit = last.length ? [...new Set(last.map(k => side(k).die))] : [];
  return (
    <div className={`dd-page dd-fin lit-${lit.length > 1 ? "mix" : lit[0] ?? "normal"}`}>
      <header>
        {last.length > 0 && <DiceStage dice={last.map(k => ({ die: side(k).die, side: k }))} />}
        <p><Trophy size={17} aria-hidden="true" />Winner</p>
        <h1>{names[winner]}</h1>
        {detail && <span>{detail.replace(`${names[winner]} `, "").replace(/^./, c => c.toUpperCase())}</span>}
        {last.length > 0 && <em>Finished on {last.map(k => side(k).name).join(" + ")}</em>}
      </header>
      {r && <section><h3>How it went</h3>
        {order.map(i => { const s = r.seats[i]; if (!s) return null; const most = mostOf(i); return (
          <article key={i} className={i === winner ? "won" : ""}>
            <div className="top"><b>{names[i]}</b>{r.seats.some(x => (x.total ?? x.legs) + x.sets > 1) && !r.colours && <span>{r.bySets ?? r.seats.some(x => x.sets) ? `${s.sets} ${s.sets === 1 ? "set" : "sets"}${s.total !== undefined ? `, ${s.total} ${s.total === 1 ? "leg" : "legs"}` : ""}` : `${s.legs} ${s.legs === 1 ? "leg" : "legs"}`}</span>}
              {!!r.colours && <span className="dd-tally big">{(["normal", ...DICE.map(d => d.key)] as Colour[]).filter(c => r.seats.some(x => x.wins?.[c])).map(c => <i key={c} className={`${c}${(s.wins?.[c] ?? 0) >= r.colours! ? " full" : ""}`} aria-label={`${colourName(c)} ${s.wins?.[c] ?? 0}`}>{s.wins?.[c] ?? 0}</i>)}</span>}</div>
            <dl><div><dt>Average</dt><dd>{s.avg.toFixed(1)}</dd></div><div><dt>Best visit</dt><dd>{s.best}</dd></div><div><dt>Darts</dt><dd>{s.darts}</dd></div><div><dt>Busts</dt><dd>{s.busts}</dd></div></dl>
            {most.length > 0 && <div className="most">{most.map(([k, n]) => <span key={k} title={side(k).name}><DieFace k={k} /><small>×{n}</small></span>)}</div>}
          </article>); })}
      </section>}
      <Saved state={state} says={players.some(p => !p.id) ? `Saved to ${players[0].name}'s profile` : "Saved to everyone's profile"} />
      <div className="dd-ends"><button type="button" className="dd-go" onClick={onAgain}>Play again</button><button type="button" onClick={onSetup}>Change the rules</button></div>
      {state === "saved" && <NearlyThere players={players.filter(p => p.id)} areas={["MODES"]} />}
      {state === "saved" && <Link href={`/players/${players[0].id}?tab=practice`} className="ph-link">See the full breakdown</Link>}
    </div>
  );
}
