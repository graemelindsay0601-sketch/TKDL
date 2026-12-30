/** The end of a Dice Darts match: the roll that won it, how everyone did, and what the dice did to them. */
import { Link } from "wouter";
import { Check, Trophy } from "lucide-react";
import { NearlyThere } from "@/components/achievements-v2/NearlyThere";
import { colourName, DICE, readRecord, rolledBy, side, SIDES, type Colour } from "@/lib/dice-darts";
import { DieFace } from "./DieFace";
import { DiceStage } from "./DiceStage";
import "./dice-darts.css";

export function DiceFinish({ dice, players, winner, detail, state, onAgain, onSetup }: {
  dice: unknown; players: { id: number; name: string }[]; winner: number; detail?: string; state: "saving" | "saved" | "waiting" | "error"; onAgain: () => void; onSetup: () => void;
}) {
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
      <p className={`dd-saved ${state}`} role="status">{state === "saved" ? <><Check size={16} strokeWidth={3} />Saved to everyone's profile</> : state === "error" ? "Couldn't save this one" : state === "waiting" ? "Kept safe on this phone. It will send by itself when the signal's back." : "Saving…"}</p>
      <div className="dd-ends"><button type="button" className="dd-go" onClick={onAgain}>Play again</button><button type="button" onClick={onSetup}>Change the rules</button></div>
      {state === "saved" && <NearlyThere players={players} areas={["PRACTICE"]} />}
      {state === "saved" && <Link href={`/players/${players[0].id}?tab=practice`} className="ph-link">See the full breakdown</Link>}
    </div>
  );
}
