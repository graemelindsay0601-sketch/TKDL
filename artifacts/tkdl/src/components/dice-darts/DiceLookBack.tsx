import { readRecord, side, type Side } from "@/lib/dice-darts";
import "./dice-darts.css";

/** A finished Dice Darts match: how everyone did and what they rolled. */
export function DiceLookBack({ dice, names }: { dice: unknown; names: string[] }) {
  const r = readRecord(dice);
  if (!r) return null;
  return (
    <div className="dd-back">
      {r.seats.slice(0, names.length).map((s, i) => {
        const n = new Map<Side, number>();
        for (const [who, roll] of r.rolls) if (who === i) for (const k of roll) n.set(k, (n.get(k) ?? 0) + 1);
        return <article key={i}><header><b>{names[i]}</b><span>Average {s.avg.toFixed(1)} · best visit {s.best}{s.busts ? ` · ${s.busts} ${s.busts === 1 ? "bust" : "busts"}` : ""}</span></header>
          <div className="dd-chips">{[...n].sort((a, b) => b[1] - a[1]).map(([k, c]) => <span key={k} className={side(k).die}><i />{side(k).name}{c > 1 ? ` ×${c}` : ""}</span>)}</div></article>;
      })}
    </div>
  );
}
