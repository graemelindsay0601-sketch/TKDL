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
};

const dartsIn = (leg: LegLog, p: 0 | 1) => leg.visits.filter(v => v.p === p).reduce((n, v) => n + v.darts.length, 0);

export function legSummary(legLog: LegLog[] | undefined): LegSummary | null {
  if (!legLog?.length) return null;
  const won: [number[], number[]] = [[], []];
  for (const leg of legLog) won[leg.winner].push(dartsIn(leg, leg.winner));
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  return {
    legs: legLog.length,
    legsWon: [won[0].length, won[1].length],
    dartsPerLegWon: [avg(won[0]), avg(won[1])],
    bestLeg: [won[0].length ? Math.min(...won[0]) : null, won[1].length ? Math.min(...won[1]) : null],
  };
}

/** The legs as the server stores them, from the match winner's and loser's side. */
export function legsDetailFor(legLog: LegLog[] | undefined, winnerIdx: 0 | 1) {
  if (!legLog?.length) return undefined;
  const darts = (p: 0 | 1) => legLog.filter(l => l.winner === p).map(l => dartsIn(l, p));
  const w = darts(winnerIdx), l = darts((1 - winnerIdx) as 0 | 1);
  return { winner: { legs: w.length, legDarts: w }, loser: { legs: l.length, legDarts: l } };
}
