import { test } from "node:test";
import assert from "node:assert/strict";
import { bestRun, showdownStats, singlesStats, teamStats, type SinglesMatch } from "../season-stats.ts";
import type { LegStory } from "../leg-rebuild.ts";

const counts = (s180 = 0, coHits = 1, coAttempts = 2) => ({ darts: 30, s100: 2, s140: 1, s180, coHits, coAttempts });
// A 12-dart 501 leg for the winner (W), the loser on 340 left after 4 visits.
const leg = (winner: "W" | "L" = "W"): LegStory => ({ set: null, leg: 1, starter: "W", winner, finish: null, visits: [
  { by: winner, score: 140, left: 361, n: 3 }, { by: winner === "W" ? "L" : "W", score: 41, left: 460, n: 3 },
  { by: winner, score: 140, left: 221, n: 3 }, { by: winner === "W" ? "L" : "W", score: 60, left: 400, n: 3 },
  { by: winner, score: 121, left: 100, n: 3 }, { by: winner === "W" ? "L" : "W", score: 60, left: 340, n: 3 },
  { by: winner, score: 100, left: 0, n: 3 },
] });
const m = (id: number, w: number, l: number, at: string, legs: LegStory[] | null = null, gameType = "501"): SinglesMatch =>
  ({ id, playedAt: at, gameType, winnerId: w, loserId: l, w: counts(id === 1 ? 1 : 0), l: counts(), legs, start: gameType === "501" ? 501 : null });

test("best run of wins", () => {
  assert.equal(bestRun([true, true, false, true, true, true, false]), 3);
  assert.equal(bestRun([false, false]), 0);
});

test("singles: results, darts and legs", () => {
  const s = singlesStats([
    m(1, 1, 2, "2026-12-01T19:00:00Z", [leg()]),
    m(2, 1, 2, "2026-12-02T19:00:00Z", [leg()]),
    m(3, 2, 1, "2026-12-03T19:00:00Z", null, "cricket"),
  ]);
  assert.equal(s.matches, 3); assert.equal(s.matchesScored, 2);
  const a = s.players.find(p => p.playerId === 1)!, b = s.players.find(p => p.playerId === 2)!;
  assert.deepEqual([a.played, a.won, a.lost, a.bestRun], [3, 2, 1, 2]);
  assert.equal(a.average, 125.3); // 501 in 12 darts
  assert.equal(a.bestLeg, 12); assert.equal(a.bestLegAverage, 125.3); assert.equal(a.highestCheckout, 100);
  assert.equal(b.average, safeAvg(161, 9)); assert.equal(b.bestLeg, null);
  assert.equal(a.s180, 1);
  assert.equal(s.players[0].playerId, 1); // most wins first
  assert.deepEqual(s.awards.find(x => x.key === "wins"), { key: "wins", label: "Most wins", who: 1, value: "2 wins" });
  assert.equal(s.awards.find(x => x.key === "bestLeg")!.value, "12 darts");
  assert.deepEqual(s.games.map(g => [g.gameType, g.played, g.topId]), [["501", 2, 1], ["cricket", 1, 2]]);
});

function safeAvg(pts: number, darts: number) { return Math.round((pts / darts) * 30) / 10; }

test("singles: a leg where only the winner's visits are known doesn't count against the loser", () => {
  const known = { ...leg(), loserVisits: false as const, visits: leg().visits.filter(v => v.by === "W") };
  const s = singlesStats([m(1, 1, 2, "2026-12-01T19:00:00Z", [known])]);
  assert.equal(s.players.find(p => p.playerId === 2)!.average, 0);
  assert.equal(s.awards.find(x => x.key === "average"), undefined); // one scored match isn't enough for "best average"
});

test("teams: wins, win rate, best run", () => {
  const r = (id: string, at: string, team: number, won: boolean) => ({ matchId: id, playedAt: at, teamId: team, won, gameType: "doubles_501" });
  const t = teamStats([
    r("m1", "2026-12-01", 10, true), r("m1", "2026-12-01", 11, false),
    r("m2", "2026-12-02", 10, true), r("m2", "2026-12-02", 11, false),
    r("m3", "2026-12-03", 11, true), r("m3", "2026-12-03", 10, false),
  ]);
  assert.equal(t.matches, 3);
  assert.deepEqual(t.teams[0], { teamId: 10, played: 3, won: 2, lost: 1, winPct: 67, bestRun: 2 });
  assert.equal(t.awards.find(a => a.key === "winPct")!.who, 10);
  assert.deepEqual(t.games, [{ gameType: "doubles_501", played: 3 }]);
});

test("showdown: team score, points per player, doubles count for both", () => {
  const teamOf = new Map<number, "a" | "b">([[1, "a"], [2, "a"], [3, "b"], [4, "b"]]);
  const s = showdownStats([
    { playedAt: "2026-12-01", winners: [1], losers: [3], team: "a", gameType: "501" },
    { playedAt: "2026-12-02", winners: [1], losers: [4], team: "a", gameType: "501" },
    { playedAt: "2026-12-03", winners: [3, 4], losers: [1, 2], team: "b", gameType: "Doubles" },
  ], teamOf);
  assert.deepEqual(s.score, { a: 2, b: 1 });
  assert.equal(s.games, 3);
  const p1 = s.players.find(p => p.playerId === 1)!;
  assert.deepEqual([p1.played, p1.won, p1.lost, p1.bestRun], [3, 2, 1, 2]);
  assert.equal(s.players.find(p => p.playerId === 4)!.won, 1);
  assert.equal(s.awards[0].who, 1);
  assert.deepEqual(s.byGame, [{ gameType: "501", a: 2, b: 0 }, { gameType: "Doubles", a: 0, b: 1 }]);
});
