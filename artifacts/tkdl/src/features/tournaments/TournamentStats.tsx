// Whole-tournament stats (Graeme, 21 Dec 2026). Shown to everyone while the tournament is on too, as the
// numbers so far, so players can see what they're chasing (Graeme, 27 Dec 2026). Only nights whose darts were kept count, and the section says how many.
import { useQuery } from "@tanstack/react-query";
import { Crosshair, Flame, Gauge, Layers, Sparkles, Trophy, Zap } from "lucide-react";
import { Chapter } from "@/components/premium/Premium";
import type { TournamentDetail } from "./api";
import { Report } from "./NightView";

type Line = { entryId: string; nights: number; nightsWithDarts: number; legsWon: number; legsLost: number; darts: number; average: number;
  tons: number; ton40s: number; s180: number; checkoutHits: number; checkoutAttempts: number; highestCheckout: number; bestLeg: number | null; bestNightAverage: number; bestSetAverage?: number; sets?: number; bestLegAverage?: number };
type Stats = { finished: boolean; nightsPlayed: number; nightsWithDarts: number; players: Line[]; awards: { key: string; label: string; entryId: string; value: string }[];
  report: { headline: string; standfirst: string; paragraphs: string[] } | null };
const ICON = { average: Gauge, s180: Flame, checkout: Crosshair, bestLeg: Sparkles, bestNight: Trophy, bestSet: Layers, bestLegAvg: Zap } as Record<string, typeof Gauge>;

export function TournamentStats({ d, sofar }: { d: TournamentDetail; sofar?: boolean }) {
  const id = d.tournament.id;
  const q = useQuery({ queryKey: ["tournament-stats", id], queryFn: async () => {
    const r = await fetch(`/api/tournaments/${id}/stats`, { credentials: "include" });
    const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "Couldn't load stats"); return j as Stats;
  } });
  const name = (e: string) => d.entries.find(x => x.id === e)?.name ?? "?";
  const s = q.data;
  // While it's on, there's nothing to show players until a night with darts kept has been played.
  if (!s || (sofar && s.nightsWithDarts === 0)) return null;
  const withDarts = s.players.filter(p => p.nightsWithDarts > 0);
  const hasSets = withDarts.some(p => (p.sets ?? 0) > 0);
  // The column leaders get a gold cell: highest wins, except darts in a leg (fewest wins).
  type Col = { key: string; label: string; get: (p: Line) => number | null; show: (v: number) => string; low?: boolean; wide?: boolean };
  const cols: Col[] = [
    ...(hasSets ? [{ key: "set", label: "Best set avg", get: (p: Line) => p.bestSetAverage || null, show: (v: number) => v.toFixed(1) }] : []),
    { key: "180", label: "180s", get: p => p.s180 || null, show: v => String(v) },
    { key: "140", label: "140+", get: p => p.ton40s || null, show: v => String(v), wide: true },
    { key: "100", label: "100+", get: p => p.tons || null, show: v => String(v), wide: true },
    { key: "co", label: "Checkout %", get: p => (p.checkoutAttempts ? Math.round((p.checkoutHits / p.checkoutAttempts) * 100) : null), show: v => `${v}%`, wide: true },
    { key: "hi", label: "High finish", get: p => p.highestCheckout || null, show: v => String(v) },
    { key: "leg", label: "Best leg darts", get: p => p.bestLeg, show: v => String(v), low: true },
    { key: "legavg", label: "Best leg avg", get: p => p.bestLegAverage || null, show: v => v.toFixed(1) },
  ];
  const lead = new Map(cols.map(c => { const v = withDarts.map(c.get).filter((x): x is number => x != null); return [c.key, v.length ? (c.low ? Math.min(...v) : Math.max(...v)) : null]; }));
  const split = (v: string) => { const m = /^(.*?)\s+([a-z]+)$/i.exec(v); return m ? [m[1], m[2]] : [v, ""]; };
  const [hero, ...rest] = s.awards;
  const Award = ({ a, big }: { a: Stats["awards"][number]; big?: boolean }) => { const I = ICON[a.key] ?? Trophy; const [v, unit] = split(a.value); return (
    <div className={`tn-ts-award k-${a.key}${big ? " big" : ""}`}>
      <i><I size={big ? 20 : 15} /></i>
      <div><small>{a.label}</small><b>{v}{unit && <em>{unit}</em>}</b><span>{name(a.entryId)}</span></div>
    </div>
  ); };
  return (
    <section className="tn-ts">
      <Chapter title="Tournament stats" accent="#ffd24a" aside={sofar ? <span className="tn-ts-live"><i />So far</span> : undefined} />
      {s.report && !sofar && <Report r={s.report} kicker="The story of the tournament" />}
      <p className="tn-ts-cover">
        {s.nightsWithDarts === 0 ? "No nights with darts kept yet, so there's nothing to add up."
          : <>From <b>{s.nightsWithDarts}</b> of {s.nightsPlayed} night{s.nightsPlayed === 1 ? "" : "s"}{sofar ? ", updated after each night" : ""}.</>}
        {s.nightsWithDarts < s.nightsPlayed && s.nightsWithDarts > 0 ? " Nights entered by hand, or played before the scorer kept darts, aren't counted." : ""}
      </p>
      {hero && (
        <div className="tn-ts-awards">
          <Award a={hero} big />
          {rest.map(a => <Award key={a.key} a={a} />)}
        </div>
      )}
      {withDarts.length > 0 && (
        <div className={`tn-ts-table${hasSets ? " sets" : ""}`} role="table" aria-label="Player stats">
          <div className="hd" role="row"><span>Player</span><span>Avg</span>{cols.map(c => <span key={c.key} className={c.wide ? "wide" : undefined}>{c.label}</span>)}<span>Legs W–L</span></div>
          {withDarts.map((p, i) => (
            <div key={p.entryId} className={`r rank${Math.min(i + 1, 4)}`} role="row">
              <span className="n"><i>{i + 1}</i><span>{name(p.entryId)}<small>{p.nightsWithDarts} night{p.nightsWithDarts === 1 ? "" : "s"}</small></span></span>
              <span className="avg">{p.average.toFixed(1)}</span>
              {cols.map(c => { const v = c.get(p); return <span key={c.key} className={[c.wide ? "wide" : "", v != null && v === lead.get(c.key) ? "lead" : ""].join(" ").trim() || undefined}>{v == null ? "–" : c.show(v)}</span>; })}
              <span className="wl">{p.legsWon}–{p.legsLost}</span>
            </div>
          ))}
        </div>
      )}
      {withDarts.length > 1 && <p className="tn-ts-key"><b>Gold</b> = best in the tournament{sofar ? " so far" : ""}</p>}
    </section>
  );
}
