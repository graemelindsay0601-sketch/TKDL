// Every set and leg of a match, each opening to both players' visits. Used for tournament nights and Practice games.
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { groupBySet, legLine, setAverage, type SavedLeg } from "./match-stats";

/** d: the darts of each visit ("T20 T20 5"), when they're known. */
type Leg = SavedLeg & { d?: string[] };

export function LegList({ legs, names, cricket }: { legs: Leg[]; names: string[]; cricket?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const groups = groupBySet(legs) as { set: number | null; legs: Leg[]; score: [number, number] }[];
  if (!groups.length) return null;
  const two = !!names[1];
  return (
    <div className="tn-nv-sets">
      {groups.map(g => (
        <div key={g.set ?? "legs"} className="tn-nv-set">
          <div className="tn-nv-sh">
            <b>{g.set ? `Set ${g.set}` : "Legs"}</b>
            {(g.set || (two && g.legs.length > 1)) && <span><i className={g.score[0] > g.score[1] ? "w" : ""}>{names[0]} {g.score[0]}</i> – <i className={g.score[1] > g.score[0] ? "w" : ""}>{g.score[1]} {names[1]}</i></span>}
          </div>
          {g.set && !cricket && <SetStats legs={g.legs} />}
          {g.legs.map(l => {
            const k = `${g.set ?? 0}-${l.leg}`; const a = legLine(l, 0), b = legLine(l, 1), w = l.w === 0 ? a : b;
            const out = l.v.find(v => v[0] === l.w && v[2] === 0)?.[1];
            return (
              <div key={k} className={`tn-nv-leg${open === k ? " open" : ""}`}>
                <button type="button" aria-expanded={open === k} onClick={() => setOpen(o => (o === k ? null : k))}>
                  <span className="n">Leg {l.leg}</span>
                  <span className="who">{names[l.w] || "Not finished"}{out && !cricket ? <em> · {out}{l.f ? ` ${l.f}` : ""}</em> : l.f ? <em> · {l.f}</em> : null}</span>
                  <span className="d">{w.darts} darts</span>
                  <ChevronDown size={15} />
                </button>
                {open === k && (
                  <div className="tn-nv-visits">
                    <div className="hd"><span>{names[0]} · {a.avg.toFixed(1)} avg</span>{two ? <span>{names[1]} · {b.avg.toFixed(1)} avg</span> : <span />}</div>
                    {visitRows(l).map((row, i) => (
                      <div key={i} className="r">
                        {row.map((v, j) => <span key={j} className={v && v.v[1] >= 100 ? "big" : v && v.v[2] === 0 ? "out" : ""}>{v ? <><b>{v.v[1]}</b>{v.d && <q>{v.d}</q>}<small>{v.v[2]}</small></> : ""}</span>)}
                      </div>
                    ))}
                    {l.s !== undefined && two && <p className="tn-note">{names[l.s]} threw first</p>}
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

/** How each player threw in one set. */
function SetStats({ legs }: { legs: Leg[] }) {
  const avg = [setAverage(legs, 0), setAverage(legs, 1)];
  if (avg[0] === null && avg[1] === null) return null;
  const count = (p: 0 | 1, min: number) => legs.reduce((n, l) => n + l.v.filter(v => v[0] === p && v[1] >= min).length, 0);
  const best = (p: 0 | 1) => { const w = legs.filter(l => l.w === p).map(l => legLine(l, p).darts); return w.length ? Math.min(...w) : null; };
  const high = (p: 0 | 1) => { const o = legs.filter(l => l.w === p).map(l => l.v.find(v => v[0] === p && v[2] === 0)?.[1] ?? 0); return o.length ? Math.max(...o) : null; };
  const rows: { label: string; v: (number | null)[]; low?: boolean; dp?: number }[] = [
    { label: "set average", v: avg, dp: 1 }, { label: "100+", v: [count(0, 100), count(1, 100)] }, { label: "140+", v: [count(0, 140), count(1, 140)] },
    { label: "180s", v: [count(0, 180), count(1, 180)] }, { label: "high finish", v: [high(0), high(1)] }, { label: "best leg darts", v: [best(0), best(1)], low: true },
  ];
  return <>{rows.filter((r, i) => i === 0 || r.v.some(x => x)).map(r => {
    const [a, b] = r.v, lead = a === null || b === null || a === b ? null : (r.low ? a < b : a > b) ? 0 : 1;
    const show = (x: number | null) => (x === null ? "–" : r.dp ? x.toFixed(r.dp) : String(x));
    return <div key={r.label} className="tn-nv-savg"><span className={lead === 0 ? "w" : ""}>{show(a)}</span><small>{r.label}</small><span className={lead === 1 ? "w" : ""}>{show(b)}</span></div>;
  })}</>;
}

/** Visits side by side: each row is a round, [player 0's visit, player 1's visit]. */
function visitRows(l: Leg): ({ v: SavedLeg["v"][number]; d?: string } | null)[][] {
  const all = l.v.map((v, i) => ({ v, d: l.d?.[i] || undefined }));
  const a = all.filter(x => x.v[0] === 0), b = all.filter(x => x.v[0] === 1);
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i] ?? null, b[i] ?? null]);
}
