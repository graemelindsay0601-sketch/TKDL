// Whole-tournament stats (Graeme, 21 Dec 2026). Shown to everyone while the tournament is on too, as the
// numbers so far, so players can see what they're chasing (Graeme, 27 Dec 2026). Only nights whose darts were kept count, and the section says how many.
import { useQuery } from "@tanstack/react-query";
import { Gauge } from "lucide-react";
import { Chapter, DartboardBackdrop, Glow, PmCard, Tile, TileGrid } from "@/components/premium/Premium";
import type { TournamentDetail } from "./api";
import { Report } from "./NightView";

type Line = { entryId: string; nights: number; nightsWithDarts: number; legsWon: number; legsLost: number; darts: number; average: number;
  tons: number; ton40s: number; s180: number; checkoutHits: number; checkoutAttempts: number; highestCheckout: number; bestLeg: number | null; bestNightAverage: number; bestSetAverage?: number; sets?: number; bestLegAverage?: number };
type Stats = { finished: boolean; nightsPlayed: number; nightsWithDarts: number; players: Line[]; awards: { key: string; label: string; entryId: string; value: string }[];
  report: { headline: string; standfirst: string; paragraphs: string[] } | null };
const COLOUR: Record<string, string> = { s180: "#ff5a6e", checkout: "#4ade80", bestLeg: "#38bdf8", bestLegAvg: "#c084fc", bestNight: "#ffd24a", bestSet: "#fb923c" };

/** The stats card for a tournament, or for one Practice match (players are then its two seats). */
export function StatsBoard({ s, name, sofar, match }: { s: Omit<Stats, "finished" | "report">; name: (entryId: string) => string; sofar?: boolean; match?: boolean }) {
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
  const hero = s.awards.find(a => a.key === "average"), rest = s.awards.filter(a => a !== hero && !(match && a.key === "bestNight"));
  return (
    <>
      {hero && (() => { const [v] = split(hero.value); return (
        <PmCard accent="#ffd24a" className="tn-ts-hero">
          <Glow x="92%" y="0%" color="#ffd24a" size={360} opacity={0.3} />
          <Glow x="0%" y="110%" color="#a855f7" size={320} opacity={0.2} />
          <DartboardBackdrop size={340} opacity={0.08} style={{ right: -120, top: -90, transform: "rotate(10deg)" }} />
          <div className="tn-ts-hero-in">
            <span className="pm-lab" style={{ color: "#ffd24a" }}><Gauge size={12} />{match ? "Best average" : hero.label}{sofar ? " so far" : ""}</span>
            <b className="pm-num pm-metal">{v}</b>
            <span className="pm-chrome tn-ts-hero-name">{name(hero.entryId)}</span>
            <span className="tn-ts-hero-sub">
              {match ? "Three-dart average for the match" : s.nightsWithDarts === 0 ? "No nights with darts kept yet."
                : <>From {s.nightsWithDarts} of {s.nightsPlayed} night{s.nightsPlayed === 1 ? "" : "s"}{sofar ? " · updated after each night" : ""}</>}
            </span>
          </div>
        </PmCard>
      ); })()}
      {rest.length > 0 && (
        <div className="tn-ts-tiles">
          <TileGrid cols={[2, 3]} accent="#ffd24a">
            {rest.map(a => { const [v, unit] = split(a.value); const c = COLOUR[a.key] ?? "#ffd24a"; return (
              <Tile key={a.key} label={a.label} color={c} value={<>{v}{unit && <small className="tn-ts-unit">{unit}</small>}</>} note={<span className="tn-ts-who" style={{ color: c }}>{name(a.entryId)}</span>} />
            ); })}
          </TileGrid>
        </div>
      )}
      {withDarts.length > 0 && (
        <>
          <div className="tn-ts-sub"><span className="pm-lab">{match ? "Head to head" : "The field"}</span><span className="pm-hair" /></div>
          <PmCard accent="#a855f7" className="tn-ts-board">
            <div className={`tn-ts-table${hasSets ? " sets" : ""}`} role="table" aria-label="Player stats">
              <div className="hd" role="row"><span>Player</span><span>Avg</span>{cols.map(c => <span key={c.key} className={c.wide ? "wide" : undefined}>{c.label}</span>)}<span>Legs W–L</span></div>
              {withDarts.map((p, i) => (
                <div key={p.entryId} className={`r rank${Math.min(i + 1, 4)}`} role="row">
                  <span className="n"><i>{i + 1}</i><span>{name(p.entryId)}{!match && <small>{p.nightsWithDarts} night{p.nightsWithDarts === 1 ? "" : "s"}</small>}</span></span>
                  <span className={`avg pm-num ${i === 0 ? "pm-metal" : "pm-chrome"}`}>{p.average.toFixed(1)}</span>
                  {cols.map(c => { const v = c.get(p); return <span key={c.key} className={[c.wide ? "wide" : "", v != null && v === lead.get(c.key) ? "lead" : ""].join(" ").trim() || undefined}>{v == null ? "–" : c.show(v)}</span>; })}
                  <span className="wl">{p.legsWon}–{p.legsLost}</span>
                </div>
              ))}
            </div>
          </PmCard>
          {withDarts.length > 1 && !match && <p className="tn-ts-key"><b className="tn-ts-goldkey">Gold</b> best in the tournament{sofar ? " so far" : ""}. Nights entered by hand, or played before the scorer kept darts, aren't counted.</p>}
        </>
      )}
    </>
  );
}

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
  return (
    <section className="tn-ts">
      <Chapter title="Tournament stats" accent="#ffd24a" aside={sofar ? <span className="pm-chip tn-ts-live"><i />So far</span> : undefined} />
      {s.report && !sofar && <Report r={s.report} kicker="The story of the tournament" />}
      <StatsBoard s={s} name={name} sofar={sofar} />
    </section>
  );
}
