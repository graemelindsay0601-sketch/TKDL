import { colourName, DICE, readRecord, rolledBy, side, type Colour } from "@/lib/dice-darts";
import "./dice-darts.css";

/** A finished Dice Darts match: how everyone did and what they rolled. */
export function DiceLookBack({ dice, names }: { dice: unknown; names: string[] }) {
  const r = readRecord(dice);
  if (!r) return null;
  return (
    <div className="dd-back">
      {r.seats.slice(0, names.length).map((s, i) => {
        return <article key={i}><header><b>{names[i]}</b><span>{(r.bySets || (s.total ?? 0) > 1) && !r.colours ? `${r.bySets ? `${s.sets} ${s.sets === 1 ? "set" : "sets"}, ` : ""}${s.total ?? s.legs} ${(s.total ?? s.legs) === 1 ? "leg" : "legs"} · ` : ""}{r.daily ? `Scored ${r.daily.score} · ` : `Average ${s.avg.toFixed(1)} · `}best visit {s.best}{s.busts ? ` · ${s.busts} ${s.busts === 1 ? "bust" : "busts"}` : ""}</span></header>
          {s.wins && Object.keys(s.wins).length > 0 && <div className="dd-chips">{(["normal", ...DICE.map(d => d.key)] as Colour[]).filter(c => s.wins![c]).map(c => <span key={c} className={c}>{colourName(c)}: won {s.wins![c]}</span>)}</div>}
          <div className="dd-chips">{rolledBy(r, i).map(([k, c]) => <span key={k} className={side(k).die}><i />{side(k).name}{c > 1 ? ` ×${c}` : ""}</span>)}</div></article>;
      })}
    </div>
  );
}
