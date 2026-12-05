import test from "node:test";
import assert from "node:assert/strict";
import { legFacts, fastest, biggestCheckout, type StoredLeg } from "../leg-records.ts";

const v = (by: "W" | "L", score: number, left: number, n = 3, bust = false) => ({ by, score, left, n, ...(bust ? { bust: true } : {}) });
// 501: W wins leg 1 in 15 darts with a 121 finish; L wins leg 2 in 12 darts (bust on the way), W wins leg 3.
const legs: StoredLeg[] = [
  { winner: "W", visits: [v("W", 140, 361), v("L", 60, 441), v("W", 100, 261), v("L", 60, 381), v("W", 140, 121), v("L", 45, 336), v("W", 0, 121, 3, true), v("L", 60, 276), v("W", 121, 0, 3)] },
  { winner: "L", visits: [v("L", 180, 321), v("W", 60, 441), v("L", 180, 141), v("W", 100, 341), v("L", 0, 141, 1, true), v("W", 60, 281), v("L", 141, 0, 3)] },
  { winner: "W", visits: [v("W", 100, 401), v("L", 60, 441), v("W", 100, 301), v("L", 60, 381), v("W", 100, 201), v("L", 60, 321), v("W", 100, 101), v("L", 60, 261), v("W", 61, 40), v("L", 60, 201), v("W", 40, 0, 1)] },
];
const facts = legFacts({ matchId: 9, winnerId: 1, loserId: 2, at: "2026-12-01T12:00:00Z" }, legs);

test("one fact per leg won, with the leg winner's darts, start and finishing visit", () => {
  assert.deepEqual(facts.map(f => [f.leg, f.playerId, f.opponentId, f.start, f.darts, f.checkout]),
    [[1, 1, 2, 501, 15, 121], [2, 2, 1, 501, 10, 141], [3, 1, 2, 501, 16, 40]]);
});

test("records are per leg: fewest darts and the biggest finish in any leg", () => {
  assert.equal(fastest(facts, 501)!.darts, 10);
  assert.equal(fastest(facts, 501)!.playerId, 2, "a leg the match loser won counts for them");
  assert.equal(fastest(facts, 301), null);
  assert.equal(biggestCheckout(facts)!.checkout, 141);
});

test("an unfinished or impossible leg isn't a record", () => {
  const open = legFacts({ matchId: 1, winnerId: 1, loserId: 2, at: "x" }, [{ winner: "W", visits: [v("W", 180, 321)] }]);
  assert.deepEqual(open, []);
  const silly = legFacts({ matchId: 2, winnerId: 1, loserId: 2, at: "x" }, [{ winner: "W", visits: [v("W", 180, 321), v("W", 180, 141), v("W", 141, 0, 2)] }]);
  assert.equal(silly[0].darts, 8);
  assert.equal(fastest(silly, 501), null, "8 darts from 501 can't happen");
});
