// A multi-leg X01 match summarised per leg, for the end-of-match stats card. Total darts across a
// match isn't comparable between players (the winner usually throws more legs' worth), so the card
// shows legs won, darts per leg won and the best leg instead.
import type { LegLog } from "./stats-types";

export type LegSummary = {
  legs: number;
  legsWon: [number, number];
  /** Average darts in the legs each player won (null if they won none). */
  dartsPerLegWon: [number | null, number | null];
  /** Fewest darts in a leg each player won (null if they won none). */
  bestLeg: [number | null, number | null];
  /** Sets won, in set play (when the scorer recorded which set each leg was in). */
  setsWon: [number, number] | null;
};

const dartsIn = (leg: LegLog, p: 0 | 1) => leg.visits.filter(v => v.p === p).reduce((n, v) => n + v.darts.length, 0);

export function legSummary(legLog: LegLog[] | undefined): LegSummary | null {
  if (!legLog?.length) return null;
  const won: [number[], number[]] = [[], []];
  for (const leg of legLog) won[leg.winner].push(dartsIn(leg, leg.winner));
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  // The scorer records a set number on each leg only in set play.
  let setsWon: [number, number] | null = null;
  if (legLog.every(l => l.set != null)) {
    const bySet = new Map<number, [number, number]>();
    for (const l of legLog) { const t = bySet.get(l.set!) ?? [0, 0]; t[l.winner]++; bySet.set(l.set!, t); }
    setsWon = [0, 0];
    for (const t of bySet.values()) if (t[0] !== t[1]) setsWon[t[0] > t[1] ? 0 : 1]++;
  }
  return {
    setsWon,
    legs: legLog.length,
    legsWon: [won[0].length, won[1].length],
    dartsPerLegWon: [avg(won[0]), avg(won[1])],
    bestLeg: [won[0].length ? Math.min(...won[0]) : null, won[1].length ? Math.min(...won[1]) : null],
  };
}

