// Every set and leg of a match, each opening to both players' visits. Used for tournament nights and Practice games.
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { groupBySet, legLine, setAverage, type SavedLeg } from "./match-stats";

export function LegList({ legs, names, cricket }: { legs: SavedLeg[]; names: string[]; cricket?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const groups = groupBySet(legs);
  if (!groups.length) return null;
  return (
    <div className="tn-nv-sets">
      {groups.map(g => (
        <div key={g.set ?? "legs"} className="tn-nv-set">
          <div className="tn-nv-sh">
            <b>{g.set ? `Set ${g.set}` : "Legs"}</b>
            {g.set && <span><i className={g.score[0] > g.score[1] ? "w" : ""}>{names[0]} {g.score[0]}</i> – <i className={g.score[1] > g.score[0] ? "w" : ""}>{g.score[1]} {names[1]}</i></span>}
          </div>
          {g.set && !cricket && (() => { const a = setAverage(g.legs, 0), b = setAverage(g.legs, 1); return a !== null || b !== null ? (
            <div className="tn-nv-savg"><span className={a !== null && b !== null && a > b ? "w" : ""}>{a === null ? "–" : a.toFixed(1)} avg</span><small>set average</small><span className={a !== null && b !== null && b > a ? "w" : ""}>{b === null ? "–" : b.toFixed(1)} avg</span></div>
          ) : null; })()}
          {g.legs.map(l => {
            const k = `${g.set ?? 0}-${l.leg}`; const a = legLine(l, 0), b = legLine(l, 1);
            return (
              <div key={k} className={`tn-nv-leg${open === k ? " open" : ""}`}>
                <button type="button" aria-expanded={open === k} onClick={() => setOpen(o => (o === k ? null : k))}>
                  <span className="n">Leg {l.leg}</span>
                  <span className="who">{names[l.w]}{l.f ? <em> · {l.f}</em> : null}</span>
                  <span className="d">{(l.w === 0 ? a : b).darts} darts</span>
                  <ChevronDown size={15} />
                </button>
                {open === k && (
                  <div className="tn-nv-visits">
                    <div className="hd"><span>{names[0]} · {a.avg.toFixed(1)} avg</span>{names[1] ? <span>{names[1]} · {b.avg.toFixed(1)} avg</span> : <span />}</div>
                    {visitRows(l).map((row, i) => (
                      <div key={i} className="r">
                        {row.map((v, j) => <span key={j} className={v && v[1] >= 100 ? "big" : ""}>{v ? <><b>{v[1]}</b><small>{v[2]}</small></> : ""}</span>)}
                      </div>
                    ))}
                    {l.s !== undefined && names[1] && <p className="tn-note">{names[l.s]} threw first</p>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Visits side by side: each row is a round, [player 0's visit, player 1's visit]. */
function visitRows(l: SavedLeg): (SavedLeg["v"][number] | null)[][] {
  const a = l.v.filter(v => v[0] === 0), b = l.v.filter(v => v[0] === 1);
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i] ?? null, b[i] ?? null]);
}
