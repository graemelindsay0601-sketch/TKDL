/**
 * Commentary for tournaments (Graeme, 21 Dec 2026), the same way league matches get an automatic report:
 *  - each played night with saved legs gets a match report (match-report.ts, told leg by leg);
 *  - a finished tournament gets the story of the event: the champion's road, the final and the standout numbers.
 * Pure. Only what was recorded is said; nights without darts are reported by score alone.
 */
import { writeMatchReport, type MatchReport } from "./match-report.ts";
import type { LegStory, MatchFormat } from "./leg-rebuild.ts";
import type { SavedLeg, TournamentStats } from "./tournament-stats.ts";

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

/** Saved legs (seat 0 = side A) as the report's leg stories (W = the night's winner). */
export function toStories(legs: SavedLeg[], winnerSeat: 0 | 1): LegStory[] {
  const side = (seat: 0 | 1) => (seat === winnerSeat ? "W" : "L") as "W" | "L";
  return legs.map(l => ({
    set: l.set ?? null, leg: l.leg, starter: l.s === undefined ? null : side(l.s), winner: side(l.w), finish: l.f ?? null,
    visits: l.v.map(v => ({ by: side(v[0]), score: v[1], left: v[2], n: v[3] })),
  }));
}

export type NightFacts = {
  key: string; gameType: string; names: [string, string]; winnerSeat: 0 | 1;
  legs: SavedLeg[]; setsBestOf: number | null; legsPerSet: number | null; bestOf: number | null;
  checkouts?: [string | undefined, string | undefined];
};

/** One night's report, or null when its darts weren't kept. */
export function nightReport(f: NightFacts): MatchReport | null {
  if (!f.legs.length) return null;
  const w = f.winnerSeat, l = (w === 0 ? 1 : 0) as 0 | 1;
  const count = (seat: 0 | 1, min: number, exact?: number) => f.legs.reduce((t, leg) => t + leg.v.filter(v => v[0] === seat && (exact ? v[1] === exact : v[1] >= min)).length, 0);
  const co = (t?: string) => { const m = t ? /^(\d+)\/(\d+)/.exec(t) : null; return m ? { coHits: Number(m[1]), coAttempts: Number(m[2]) } : {}; };
  const darts = (seat: 0 | 1) => f.legs.reduce((t, leg) => t + leg.v.filter(v => v[0] === seat).reduce((s, v) => s + v[3], 0), 0);
  const format: MatchFormat | null = f.setsBestOf ? { unit: "sets", bestOfSets: f.setsBestOf, bestOfLegsPerSet: f.legsPerSet ?? 5 } : f.bestOf ? { unit: "legs", bestOf: f.bestOf } : null;
  const side = (seat: 0 | 1) => ({ name: f.names[seat], darts: darts(seat), s100: count(seat, 100), s140: count(seat, 140), s180: count(seat, 0, 180), ...co(f.checkouts?.[seat]) });
  const r = writeMatchReport({ matchId: hash(f.key), gameType: f.gameType, stake: 0, upset: false, winner: side(w), loser: side(l),
    story: { format, legs: toStories(f.legs, w) } });
  return { ...r, standfirst: r.standfirst.replace(/ · meeting #\d+/, "") };
}

export type TieResult = { round: number; roundName: string; a: string; b: string; winner: string | null; score: string | null };

/** The tournament's story once it's over. */
export function tournamentReport(o: { name: string; trophy?: string | null; champion: string | null; ties: TieResult[]; stats: TournamentStats; nameOf: (id: string) => string }): { headline: string; standfirst: string; paragraphs: string[] } | null {
  if (!o.champion) return null;
  const C = o.nameOf(o.champion);
  const mine = o.ties.filter(t => t.winner && (t.a === o.champion || t.b === o.champion)).sort((x, y) => x.round - y.round);
  const final = mine.at(-1);
  const runnerUp = final ? (final.a === o.champion ? final.b : final.a) : null;
  const R = runnerUp ? o.nameOf(runnerUp) : null;
  const paras: string[] = [];
  const headline = `${C} wins ${o.trophy || o.name}`;
  const standfirst = `${o.name}${o.stats.nightsWithDarts ? ` · stats from ${o.stats.nightsWithDarts} of ${o.stats.nightsPlayed} night${o.stats.nightsPlayed === 1 ? "" : "s"}` : ""}`;
  if (final && R) paras.push(`${C} beat ${R}${final.score ? ` ${final.score}` : ""} in the ${final.roundName.toLowerCase()} to take the title.`);
  const road = mine.slice(0, -1).map(t => `${o.nameOf(t.a === o.champion ? t.b : t.a)}${t.score ? ` (${t.score})` : ""} in the ${t.roundName.toLowerCase()}`);
  if (road.length) paras.push(`On the way there ${C} knocked out ${road.length === 1 ? road[0] : `${road.slice(0, -1).join(", ")} and ${road.at(-1)}`}.`);
  const champ = o.stats.players.find(p => p.entryId === o.champion);
  if (champ && champ.nightsWithDarts) {
    const bits = [`averaged ${champ.average.toFixed(1)}`];
    if (champ.s180) bits.push(`hit ${champ.s180 === 1 ? "a 180" : `${champ.s180} 180s`}`);
    if (champ.highestCheckout >= 100) bits.push(`took out ${champ.highestCheckout}`);
    paras.push(`Across the nights with darts kept, ${C} ${bits.length > 1 ? `${bits.slice(0, -1).join(", ")} and ${bits.at(-1)}` : bits[0]}.`);
  }
  const others = o.stats.awards.filter(a => a.entryId !== o.champion);
  if (others.length) paras.push(`Elsewhere: ${others.map(a => `${o.nameOf(a.entryId)} had the ${a.label.toLowerCase()} (${a.value})`).join("; ")}.`);
  if (o.stats.nightsWithDarts < o.stats.nightsPlayed) paras.push(`Darts weren't kept for ${o.stats.nightsPlayed - o.stats.nightsWithDarts} of the ${o.stats.nightsPlayed} nights, so the numbers only cover the rest.`);
  return { headline, standfirst, paragraphs: paras };
}
