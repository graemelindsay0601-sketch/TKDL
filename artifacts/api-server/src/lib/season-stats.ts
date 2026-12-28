/**
 * Season stats (Graeme, 28 Dec 2026): a stats tab for each monthly season, like the tournament one, for each
 * game the month was played in.
 *
 * - Singles: from the season's league matches. Every match played on the scorer has its 180s, tons and checkouts;
 *   the averages, best legs and finishes come from the legs saved with matches played on the scorer (match_legs),
 *   so the page says how many matches those are based on.
 * - Doubles and Shift Wars: those matches only keep the result (no darts), so their stats are results: wins,
 *   win rate, best run of wins.
 * - Showdown: the month's games between the two teams, by team and by player.
 *
 * Pure: the caller passes the rows; nothing here touches the database.
 */
import type { LegStory, Side } from "./leg-rebuild";

export type SinglesMatch = {
  id: number; playedAt: string; gameType: string; winnerId: number; loserId: number;
  w: SideCounts; l: SideCounts;
  /** The legs, when the match was played on the scorer (X01). */
  legs: LegStory[] | null; start: number | null;
};
export type SideCounts = { darts: number | null; s100: number | null; s140: number | null; s180: number | null; coHits: number | null; coAttempts: number | null };

export type SinglesLine = {
  playerId: number; played: number; won: number; lost: number;
  /** Matches with legs saved, so the average and leg figures are based on these. */
  scored: number; average: number; s180: number; s140: number; s100: number;
  checkoutHits: number; checkoutAttempts: number; highestCheckout: number;
  bestLeg: number | null; bestLegAverage: number; bestRun: number;
};
export type SeasonAward = { key: string; label: string; who: number; value: string };
export type GameSplit = { gameType: string; played: number; topId: number | null; topWins: number };
export type SinglesStats = { matches: number; matchesScored: number; players: SinglesLine[]; awards: SeasonAward[]; games: GameSplit[] };

const r1 = (n: number) => Math.round(n * 10) / 10;
const sideOf = (m: SinglesMatch, id: number): Side => (m.winnerId === id ? "W" : "L");

/** Longest run of wins in a list of results in date order. */
export function bestRun(results: boolean[]): number {
  let best = 0, cur = 0;
  for (const won of results) { cur = won ? cur + 1 : 0; best = Math.max(best, cur); }
  return best;
}

export function singlesStats(matches: SinglesMatch[]): SinglesStats {
  const lines = new Map<number, SinglesLine & { pts: number; dts: number; results: boolean[] }>();
  const line = (id: number) => {
    let l = lines.get(id);
    if (!l) { l = { playerId: id, played: 0, won: 0, lost: 0, scored: 0, average: 0, s180: 0, s140: 0, s100: 0, checkoutHits: 0, checkoutAttempts: 0,
      highestCheckout: 0, bestLeg: null, bestLegAverage: 0, bestRun: 0, pts: 0, dts: 0, results: [] }; lines.set(id, l); }
    return l;
  };
  const games = new Map<string, { played: number; wins: Map<number, number> }>();
  let matchesScored = 0;
  const sorted = [...matches].sort((a, b) => a.playedAt.localeCompare(b.playedAt) || a.id - b.id);
  for (const m of sorted) {
    const g = games.get(m.gameType) ?? { played: 0, wins: new Map() }; games.set(m.gameType, g);
    g.played++; g.wins.set(m.winnerId, (g.wins.get(m.winnerId) ?? 0) + 1);
    if (m.legs?.length) matchesScored++;
    for (const id of [m.winnerId, m.loserId]) {
      const l = line(id), me = sideOf(m, id), c = me === "W" ? m.w : m.l;
      l.played++; if (me === "W") l.won++; else l.lost++; l.results.push(me === "W");
      l.s180 += c.s180 ?? 0; l.s140 += c.s140 ?? 0; l.s100 += c.s100 ?? 0;
      l.checkoutHits += c.coHits ?? 0; l.checkoutAttempts += c.coAttempts ?? 0;
      if (!m.legs?.length) continue;
      l.scored++;
      for (const leg of m.legs) {
        if (leg.loserVisits === false && leg.winner !== me) continue; // only the leg winner's visits are known
        const mine = leg.visits.filter(v => v.by === me);
        const pts = mine.reduce((s, v) => s + (v.bust ? 0 : v.score), 0), dts = mine.reduce((s, v) => s + v.n, 0);
        l.pts += pts; l.dts += dts;
        if (leg.winner !== me || !dts) continue;
        // Fewest darts counts 501 legs only, so a 301 leg isn't a "record".
        if (m.start === 501 && (l.bestLeg === null || dts < l.bestLeg)) l.bestLeg = dts;
        l.bestLegAverage = Math.max(l.bestLegAverage, r1((pts / dts) * 3));
        const last = mine[mine.length - 1];
        if (last && last.left === 0 && !last.bust) l.highestCheckout = Math.max(l.highestCheckout, last.score);
      }
    }
  }
  const players: SinglesLine[] = [...lines.values()].map(({ pts, dts, results, ...l }) => ({ ...l, average: dts ? r1((pts / dts) * 3) : 0, bestRun: bestRun(results) }))
    .sort((a, b) => b.won - a.won || (b.won / b.played) - (a.won / a.played) || b.average - a.average);

  const awards: SeasonAward[] = [];
  const top = <K extends keyof SinglesLine>(k: K, pool = players, low = false) => {
    const c = pool.filter(p => typeof p[k] === "number" && (p[k] as number) > 0);
    return c.length ? c.reduce((a, b) => (low ? (b[k] as number) < (a[k] as number) : (b[k] as number) > (a[k] as number)) ? b : a) : null;
  };
  const wins = top("won"); if (wins) awards.push({ key: "wins", label: "Most wins", who: wins.playerId, value: `${wins.won} wins` });
  const avg = top("average", players.filter(p => p.scored >= 2)); if (avg) awards.push({ key: "average", label: "Best average", who: avg.playerId, value: `${avg.average.toFixed(1)} avg` });
  const t180 = top("s180"); if (t180) awards.push({ key: "s180", label: "Most 180s", who: t180.playerId, value: `${t180.s180}` });
  const hi = top("highestCheckout"); if (hi) awards.push({ key: "checkout", label: "Highest checkout", who: hi.playerId, value: `${hi.highestCheckout}` });
  const leg = top("bestLeg", players, true); if (leg?.bestLeg) awards.push({ key: "bestLeg", label: "Best leg", who: leg.playerId, value: `${leg.bestLeg} darts` });
  const legAvg = top("bestLegAverage"); if (legAvg) awards.push({ key: "bestLegAvg", label: "Best leg average", who: legAvg.playerId, value: `${legAvg.bestLegAverage.toFixed(1)} avg` });
  const co = players.filter(p => p.checkoutAttempts >= 10).sort((a, b) => b.checkoutHits / b.checkoutAttempts - a.checkoutHits / a.checkoutAttempts)[0];
  if (co) awards.push({ key: "coPct", label: "Best checkout %", who: co.playerId, value: `${Math.round((co.checkoutHits / co.checkoutAttempts) * 100)}%` });
  const run = top("bestRun"); if (run && run.bestRun >= 2) awards.push({ key: "run", label: "Best winning run", who: run.playerId, value: `${run.bestRun} in a row` });
  const t140 = top("s140"); if (t140) awards.push({ key: "s140", label: "Most 140+", who: t140.playerId, value: `${t140.s140}` });

  const split: GameSplit[] = [...games.entries()].map(([gameType, g]) => {
    let topId: number | null = null, topWins = 0;
    for (const [id, w] of g.wins) if (w > topWins) { topId = id; topWins = w; }
    return { gameType, played: g.played, topId, topWins };
  }).sort((a, b) => b.played - a.played);
  return { matches: matches.length, matchesScored, players, awards, games: split };
}

/** Doubles and Shift Wars: results only. One entry per team (or per player) per match. */
export type TeamResult = { matchId: string; playedAt: string; teamId: number; won: boolean; gameType: string };
export type TeamLine = { teamId: number; played: number; won: number; lost: number; winPct: number; bestRun: number };
export type TeamStats = { matches: number; teams: TeamLine[]; awards: SeasonAward[]; games: { gameType: string; played: number }[] };

export function teamStats(results: TeamResult[]): TeamStats {
  const by = new Map<number, boolean[]>();
  const sorted = [...results].sort((a, b) => a.playedAt.localeCompare(b.playedAt) || a.matchId.localeCompare(b.matchId));
  for (const r of sorted) { const l = by.get(r.teamId) ?? []; l.push(r.won); by.set(r.teamId, l); }
  const teams: TeamLine[] = [...by.entries()].map(([teamId, res]) => {
    const won = res.filter(Boolean).length;
    return { teamId, played: res.length, won, lost: res.length - won, winPct: Math.round((won / res.length) * 100), bestRun: bestRun(res) };
  }).sort((a, b) => b.won - a.won || b.winPct - a.winPct || a.played - b.played);
  const matchIds = new Map<string, string>();
  for (const r of results) matchIds.set(r.matchId, r.gameType);
  const games = new Map<string, number>();
  for (const g of matchIds.values()) games.set(g, (games.get(g) ?? 0) + 1);
  const awards: SeasonAward[] = [];
  const best = (f: (t: TeamLine) => number, pool = teams) => pool.length ? pool.reduce((a, b) => (f(b) > f(a) ? b : a)) : null;
  const w = best(t => t.won); if (w?.won) awards.push({ key: "wins", label: "Most wins", who: w.teamId, value: `${w.won} wins` });
  const pct = best(t => t.winPct, teams.filter(t => t.played >= 3)); if (pct?.won) awards.push({ key: "winPct", label: "Best win rate", who: pct.teamId, value: `${pct.winPct}%` });
  const run = best(t => t.bestRun); if (run && run.bestRun >= 2) awards.push({ key: "run", label: "Best winning run", who: run.teamId, value: `${run.bestRun} in a row` });
  const busy = best(t => t.played); if (busy) awards.push({ key: "played", label: "Most games", who: busy.teamId, value: `${busy.played} played` });
  return { matches: matchIds.size, teams, awards, games: [...games.entries()].map(([gameType, played]) => ({ gameType, played })).sort((a, b) => b.played - a.played) };
}

/** Showdown: each game is a point for the winner's team. */
export type ShowdownGame = { playedAt: string; winners: number[]; losers: number[]; team: "a" | "b" | null; gameType: string };
export type ShowdownLine = { playerId: number; team: "a" | "b"; played: number; won: number; lost: number; bestRun: number };
export type ShowdownStats = { games: number; score: { a: number; b: number }; players: ShowdownLine[]; awards: SeasonAward[]; byGame: { gameType: string; a: number; b: number }[] };

export function showdownStats(games: ShowdownGame[], teamOf: Map<number, "a" | "b">): ShowdownStats {
  const res = new Map<number, boolean[]>();
  const score = { a: 0, b: 0 };
  const byGame = new Map<string, { a: number; b: number }>();
  for (const g of [...games].sort((a, b) => a.playedAt.localeCompare(b.playedAt))) {
    if (!g.team) continue;
    score[g.team]++;
    const bg = byGame.get(g.gameType) ?? { a: 0, b: 0 }; bg[g.team]++; byGame.set(g.gameType, bg);
    for (const [ids, won] of [[g.winners, true], [g.losers, false]] as const) for (const id of ids) { const l = res.get(id) ?? []; l.push(won); res.set(id, l); }
  }
  const players: ShowdownLine[] = [...res.entries()].filter(([id]) => teamOf.has(id)).map(([playerId, r]) => {
    const won = r.filter(Boolean).length;
    return { playerId, team: teamOf.get(playerId)!, played: r.length, won, lost: r.length - won, bestRun: bestRun(r) };
  }).sort((a, b) => b.won - a.won || a.lost - b.lost);
  const awards: SeasonAward[] = [];
  const mvp = players[0]; if (mvp?.won) awards.push({ key: "mvp", label: "Most points for their team", who: mvp.playerId, value: `${mvp.won} pts` });
  const run = players.reduce<ShowdownLine | null>((a, b) => (!a || b.bestRun > a.bestRun ? b : a), null);
  if (run && run.bestRun >= 2) awards.push({ key: "run", label: "Best winning run", who: run.playerId, value: `${run.bestRun} in a row` });
  const unbeaten = players.filter(p => p.lost === 0 && p.won >= 2).sort((a, b) => b.won - a.won)[0];
  if (unbeaten) awards.push({ key: "unbeaten", label: "Unbeaten", who: unbeaten.playerId, value: `${unbeaten.won}–0` });
  const busy = players.reduce<ShowdownLine | null>((a, b) => (!a || b.played > a.played ? b : a), null);
  if (busy) awards.push({ key: "played", label: "Most games", who: busy.playerId, value: `${busy.played} played` });
  return { games: score.a + score.b, score, players, awards, byGame: [...byGame.entries()].map(([gameType, s]) => ({ gameType, ...s })).sort((x, y) => (y.a + y.b) - (x.a + x.b)) };
}
