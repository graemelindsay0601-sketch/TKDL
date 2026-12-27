import { test } from "node:test";
import assert from "node:assert/strict";
import { tournamentStats, type PlayedNight } from "../tournament-stats.ts";

const legA = { leg: 1, w: 0 as const, f: "D20", v: [[0, 180, 321, 3], [1, 60, 441, 3], [0, 180, 141, 3], [1, 100, 341, 3], [0, 141, 0, 3]] as [0 | 1, number, number, number][] };
const legB = { leg: 2, w: 1 as const, v: [[0, 26, 475, 3], [1, 140, 361, 3], [0, 45, 430, 3], [1, 361, 0, 9]] as [0 | 1, number, number, number][] };
const nights: PlayedNight[] = [
  { sideA: "g", sideB: "r", winner: "g", stats: { legs: [legA, legB], summary: { rows: [{ label: "Checkouts", a: "1/2 · 50%", b: "1/1 · 100%" }] } } },
  { sideA: "g", sideB: "r", winner: "r", stats: null }, // played before darts were kept
];

test("only nights with darts count, and the page knows how many", () => {
  const s = tournamentStats(nights);
  assert.equal(s.nightsPlayed, 2); assert.equal(s.nightsWithDarts, 1);
  const g = s.players.find(p => p.entryId === "g")!;
  assert.equal(g.nights, 2); assert.equal(g.nightsWithDarts, 1);
  assert.equal(g.darts, 15); assert.equal(g.scored, 572); assert.equal(g.average, 114.4);
  assert.equal(g.s180, 2); assert.equal(g.tons, 3); assert.equal(g.highestCheckout, 141); assert.equal(g.bestLeg, 9);
  assert.equal(g.legsWon, 1); assert.equal(g.legsLost, 1); assert.deepEqual([g.checkoutHits, g.checkoutAttempts], [1, 2]);
});

test("awards go to the right player", () => {
  const s = tournamentStats(nights);
  const a = Object.fromEntries(s.awards.map(x => [x.key, x.entryId]));
  assert.equal(a.average, "g"); assert.equal(a.s180, "g"); assert.equal(a.checkout, "r"); assert.equal(a.bestLeg, "g");
});

test("no darts at all: no awards, no averages", () => {
  const s = tournamentStats([{ sideA: "g", sideB: "r", winner: "g", stats: null }]);
  assert.equal(s.awards.length, 0); assert.equal(s.nightsWithDarts, 0);
});

test("set play: each player's best set average, sets counted, Best set award", () => {
  const leg = (set: number, w: 0 | 1, a: number[], b: number[]) => ({ set, leg: 1, w, v: [...a.map(s => [0, s, 0, 3]), ...b.map(s => [1, s, 0, 3])] as [0 | 1, number, number, number][] });
  const s = tournamentStats([{ sideA: "A", sideB: "B", winner: "A", stats: { legs: [
    leg(1, 0, [60, 60], [45, 45]),           // set 1: A 60.0, B 45.0
    leg(2, 0, [100, 80], [40, 20]),          // set 2: A 90.0, B 30.0
    leg(2, 1, [20], [140]),                  // set 2 continued: A (200/9*3)=... B (200/9*3)
  ] } }]);
  const a = s.players.find(p => p.entryId === "A")!, b = s.players.find(p => p.entryId === "B")!;
  assert.equal(a.sets, 2); assert.equal(b.sets, 2);
  assert.equal(a.bestSetAverage, 66.7); // set 2: 200 in 9 darts
  assert.equal(b.bestSetAverage, 66.7); // set 2: 200 in 9 darts
  assert.ok(s.awards.some(w => w.key === "bestSet" && w.value === "66.7 avg"));
  const plain = tournamentStats([{ sideA: "A", sideB: "B", winner: "A", stats: { legs: [{ leg: 1, w: 0, v: [[0, 100, 0, 3], [1, 50, 0, 3]] }] } }]);
  assert.equal(plain.players[0].sets, 0);
  assert.ok(!plain.awards.some(w => w.key === "bestSet"));
});

test("best leg average: won legs only", () => {
  const s = tournamentStats(nights);
  const g = s.players.find(p => p.entryId === "g")!, r = s.players.find(p => p.entryId === "r")!;
  assert.equal(g.bestLegAverage, 167); // 501 in 9 darts
  assert.equal(r.bestLegAverage, 125.3); // 501 in 12; the lost leg's 80.0 doesn't count
  const a = s.awards.find(x => x.key === "bestLegAvg")!;
  assert.equal(a.entryId, "g"); assert.equal(a.value, "167.0 avg");
});
