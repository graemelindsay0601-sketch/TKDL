// Whole-tournament stats (Graeme, 21 Dec 2026). Shown to everyone while the tournament is on too, as the
// numbers so far, so players can see what they're chasing (Graeme, 27 Dec 2026). Only nights whose darts were kept count, and the section says how many.
import { useQuery } from "@tanstack/react-query";
import { Crosshair, Flame, Gauge, Sparkles, Trophy } from "lucide-react";
import { Chapter } from "@/components/premium/Premium";
import type { TournamentDetail } from "./api";
import { Report } from "./NightView";

type Line = { entryId: string; nights: number; nightsWithDarts: number; legsWon: number; legsLost: number; darts: number; average: number;
  tons: number; ton40s: number; s180: number; checkoutHits: number; checkoutAttempts: number; highestCheckout: number; bestLeg: number | null; bestNightAverage: number; bestSetAverage?: number; sets?: number; bestLegAverage?: number };
type Stats = { finished: boolean; nightsPlayed: number; nightsWithDarts: number; players: Line[]; awards: { key: string; label: string; entryId: string; value: string }[];
  report: { headline: string; standfirst: string; paragraphs: string[] } | null };
const ICON = { average: Gauge, s180: Flame, checkout: Crosshair, bestLeg: Sparkles, bestNight: Trophy, bestSet: Gauge, bestLegAvg: Gauge } as Record<string, typeof Gauge>;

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
  return (
    <section className="tn-ts">
      <Chapter title="Tournament stats" accent="#ffd24a" aside={sofar ? <span className="tn-note">So far · updates after each night</span> : undefined} />
      {s.report && !sofar && <Report r={s.report} kicker="The story of the tournament" />}
      <p className="tn-ts-cover">
        {s.nightsWithDarts === 0 ? "No nights with darts kept yet, so there's nothing to add up."
          : `Based on ${s.nightsWithDarts} of ${s.nightsPlayed} night${s.nightsPlayed === 1 ? "" : "s"}.`}
        {s.nightsWithDarts < s.nightsPlayed && s.nightsWithDarts > 0 ? " Nights played before 21 Dec, or entered by hand, have no darts and aren't counted." : ""}
      </p>
      {s.awards.length > 0 && (
        <div className="tn-ts-awards">
          {s.awards.map(a => { const I = ICON[a.key] ?? Trophy; return (
            <div key={a.key} className={`tn-ts-award k-${a.key}`}>
              <I size={16} />
              <small>{a.label}</small>
              <b>{a.value}</b>
              <span>{name(a.entryId)}</span>
            </div>
          ); })}
        </div>
      )}
      {withDarts.length > 0 && (
        <div className={`tn-ts-table${hasSets ? " sets" : ""}`} role="table" aria-label="Player stats">
          <div className="hd" role="row"><span>Player</span><span>Avg</span>{hasSets && <span>Best set avg</span>}<span>180s</span><span className="wide">140+</span><span className="wide">100+</span><span className="wide">Checkout %</span><span>High finish</span><span>Best leg darts</span><span>Best leg avg</span><span>Legs W–L</span></div>
          {withDarts.map((p, i) => (
            <div key={p.entryId} className={i === 0 ? "r top" : "r"} role="row">
              <span className="n">{name(p.entryId)}<small>{p.nightsWithDarts} night{p.nightsWithDarts === 1 ? "" : "s"}</small></span>
              <span className="avg">{p.average.toFixed(1)}</span>
              {hasSets && <span>{p.bestSetAverage ? p.bestSetAverage.toFixed(1) : "–"}</span>}
              <span>{p.s180}</span><span className="wide">{p.ton40s}</span><span className="wide">{p.tons}</span>
              <span className="wide">{p.checkoutAttempts ? `${Math.round((p.checkoutHits / p.checkoutAttempts) * 100)}%` : "–"}</span>
              <span>{p.highestCheckout || "–"}</span>
              <span>{p.bestLeg ?? "–"}</span>
              <span>{p.bestLegAverage ? p.bestLegAverage.toFixed(1) : "–"}</span>
              <span>{p.legsWon}–{p.legsLost}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
