// A played night (or a one-night match) looked at again: the score, the stats card and, for nights played
// from 21 Dec 2026, every set and leg with each visit (Graeme, 21 Dec 2026).
import { createContext, useContext, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, X } from "lucide-react";
import { groupBySet, leader, legLine, setAverage, setAverageRows, type MatchSummary, type SavedLeg } from "./match-stats";
import { setsLabel, lengthLabel } from "./api";

export type NightPick = { fixtureId: string; kind?: string; number?: number; title: string; nameA: string; nameB: string };
export const NightViewCtx = createContext<(p: NightPick) => void>(() => {});
export const useOpenNight = () => useContext(NightViewCtx);

type Played = { winner: string | null; legsA: number | null; legsB: number | null; detail: string | null; setsBestOf: number | null; legsPerSet: number | null;
  bestOf: number | null; source: string | null; stats: { summary?: MatchSummary; legs?: SavedLeg[]; setScores?: [number, number][]; enteredBy?: string } | null;
  /** The night told like a league match report (from its saved legs). */
  report?: { headline: string; standfirst: string; paragraphs: string[] } | null };
type PlayedResp = { match: Played & { sideA: string | null; sideB: string | null }; nights: (Played & { kind: string; number: number })[] };

export function NightView({ tournamentId, pick, onClose }: { tournamentId: string; pick: NightPick; onClose: () => void }) {
  const q = useQuery({ queryKey: ["tournament-played", tournamentId, pick.fixtureId], queryFn: async () => {
    const r = await fetch(`/api/tournaments/${tournamentId}/fixtures/${pick.fixtureId}/played`, { credentials: "include" });
    const d = await r.json(); if (!r.ok) throw new Error(d.error ?? "Couldn't load it"); return d as PlayedResp;
  } });
  const [open, setOpen] = useState<string | null>(null);
  const p: (Played & { sideA?: string | null }) | undefined = q.data
    ? (pick.kind ? q.data.nights.find(n => n.kind === pick.kind && n.number === pick.number) : q.data.match) : undefined;
  const sideA = q.data?.match.sideA;
  const wIdx: 0 | 1 = p?.winner && p.winner === sideA ? 0 : 1;
  const names = [pick.nameA, pick.nameB];
  const legs = p?.stats?.legs ?? [];
  const groups = groupBySet(legs);
  const score = p && p.legsA != null && p.legsB != null ? (wIdx === 0 ? `${p.legsA}–${p.legsB}` : `${p.legsB}–${p.legsA}`) : null;
  // Rendered into the page body: the tournament page's ease-in transform would otherwise trap it under the app header.
  return createPortal(
    <div className="tn-saving tn-nv-wrap" onClick={onClose}>
      <div className="tn-stats tn-nv" onClick={e => e.stopPropagation()} role="dialog" aria-label={pick.title}>
        <button type="button" className="tn-nv-x" onClick={onClose} aria-label="Close"><X size={18} /></button>
        <small className="tn-nv-k">{pick.title}</small>
        {q.isLoading && <p className="tn-note">Loading…</p>}
        {q.isError && <p className="tn-err">{(q.error as Error).message}</p>}
        {p && <>
          <h2>{names[wIdx]} {score ? `won ${score}${p.setsBestOf ? " in sets" : ""}` : "won"}</h2>
          <p className="tn-note" style={{ margin: "4px 0 0" }}>
            {[p.setsBestOf ? setsLabel(p.setsBestOf, p.legsPerSet ?? 5) : p.bestOf ? lengthLabel(p.bestOf) : "",
              p.source === "admin" ? "entered by admin" : p.source === "players" ? `score entered by ${p.stats?.enteredBy ?? "the players"}` : ""].filter(Boolean).join(" · ").replace(/^./, c => c.toUpperCase())}
          </p>
          {p.report && <Report r={p.report} />}
          {p.stats?.summary && <>
            <div className="tn-stats-head"><b className={wIdx === 0 ? "w" : ""}>{names[0]}</b><span /><b className={wIdx === 1 ? "w" : ""}>{names[1]}</b></div>
            {[...p.stats.summary.rows.slice(0, 1), ...(p.stats.summary.kind === "x01" ? setAverageRows(legs) : []), ...p.stats.summary.rows.slice(1)].map(r => { const l = leader(r); return (
              <div className="tn-stats-row" key={r.label}><strong className={l === "a" ? "lead" : ""}>{r.a}</strong><span>{r.label}</span><strong className={l === "b" ? "lead" : ""}>{r.b}</strong></div>
            ); })}
          </>}
          {/* A score entered by hand, set by set (side A first). */}
          {!groups.length && (p.stats?.setScores?.length ?? 0) > 0 && <div className="tn-nv-sets">
            {p.stats!.setScores!.map(([x, y], i) => (
              <div key={i} className="tn-nv-set"><div className="tn-nv-sh">
                <b>Set {i + 1}</b>
                <span><i className={x > y ? "w" : ""}>{names[0]} {x}</i> – <i className={y > x ? "w" : ""}>{y} {names[1]}</i></span>
              </div></div>
            ))}
          </div>}
          {groups.length > 0 && <div className="tn-nv-sets">
            {groups.map(g => (
              <div key={g.set ?? "legs"} className="tn-nv-set">
                <div className="tn-nv-sh">
                  <b>{g.set ? `Set ${g.set}` : "Legs"}</b>
                  {g.set && <span><i className={g.score[0] > g.score[1] ? "w" : ""}>{names[0]} {g.score[0]}</i> – <i className={g.score[1] > g.score[0] ? "w" : ""}>{g.score[1]} {names[1]}</i></span>}
                </div>
                {g.set && p.stats?.summary?.kind !== "cricket" && (() => { const a = setAverage(g.legs, 0), b = setAverage(g.legs, 1); return a !== null || b !== null ? (
                  <div className="tn-nv-savg"><span className={a !== null && b !== null && a > b ? "w" : ""}>{a === null ? "–" : a.toFixed(1)} avg</span><small>set average</small><span className={a !== null && b !== null && b > a ? "w" : ""}>{b === null ? "–" : b.toFixed(1)} avg</span></div>
                ) : null; })()}
                {g.legs.map(l => {
                  const k = `${g.set ?? 0}-${l.leg}`; const a = legLine(l, 0), b = legLine(l, 1);
                  return (
                    <div key={k} className={`tn-nv-leg${open === k ? " open" : ""}`}>
                      <button type="button" onClick={() => setOpen(o => (o === k ? null : k))}>
                        <span className="n">Leg {l.leg}</span>
                        <span className="who">{names[l.w]}{l.f ? <em> · {l.f}</em> : null}</span>
                        <span className="d">{(l.w === 0 ? a : b).darts} darts</span>
                        <ChevronDown size={15} />
                      </button>
                      {open === k && (
                        <div className="tn-nv-visits">
                          <div className="hd"><span>{names[0]} · {a.avg.toFixed(1)} avg</span><span>{names[1]} · {b.avg.toFixed(1)} avg</span></div>
                          {visitRows(l).map((row, i) => (
                            <div key={i} className="r">
                              {row.map((v, j) => <span key={j} className={v && v[1] >= 100 ? "big" : ""}>{v ? <><b>{v[1]}</b><small>{v[2]}</small></> : ""}</span>)}
                            </div>
                          ))}
                          {l.s !== undefined && <p className="tn-note">{names[l.s]} threw first</p>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>}
          {!legs.length && <p className="tn-note" style={{ marginTop: 14 }}>
            {p.source === "admin" || p.source === "players" ? "This score was entered by hand, so there are no darts to show." : "The darts for this one weren't kept (played before 21 Dec 2026). Nights played from now on show every set and leg."}
          </p>}
        </>}
        <button type="button" className="tn-btn" style={{ marginTop: 16, width: "100%" }} onClick={onClose}>Close</button>
      </div>
    </div>,
    document.body,
  );
}

/** Visits side by side: each row is a round, [player 0's visit, player 1's visit]. */
function visitRows(l: SavedLeg): (SavedLeg["v"][number] | null)[][] {
  const a = l.v.filter(v => v[0] === 0), b = l.v.filter(v => v[0] === 1);
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i] ?? null, b[i] ?? null]);
}

/** A match or tournament report: headline, what it was, then the story. */
export function Report({ r, kicker = "The report" }: { r: { headline: string; standfirst: string; paragraphs: string[] }; kicker?: string }) {
  return (
    <article className="tn-rep">
      <small>{kicker}</small>
      <h3>{r.headline}</h3>
      {r.standfirst && <p className="sf">{r.standfirst}</p>}
      {r.paragraphs.map((t, i) => <p key={i}>{t}</p>)}
    </article>
  );
}
