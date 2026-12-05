import { test } from "node:test";
import assert from "node:assert/strict";
import { h2hDepth, type DepthLeg, type DepthVisit } from "../h2h-depth.ts";

// A 501 leg: the starter throws first; `w` wins with a finishing visit of `out`.
const leg = (w: "W" | "L", starter: "W" | "L", out = 40): DepthLeg => {
  const other: "W" | "L" = starter === "W" ? "L" : "W";
  const visits: DepthVisit[] = [{ by: starter, score: 180, left: 321, n: 3 }, { by: other, score: 100, left: 401, n: 3 }, { by: w, score: out, left: 0, n: 3 }];
  return { winner: w, starter, visits };
};

test("legs, throw, deciders and the first leg are counted from each player's side", () => {
  // Match 1: Ann (1) beats Bob (2) 3-2, from 0-2 down. Match 2: Bob beats Ann 2-0.
  const d = h2hDepth(1, 2, [
    { matchId: 1, winnerId: 1, loserId: 2, legs: [leg("L", "W"), leg("L", "L"), leg("W", "W", 121), leg("W", "L"), leg("W", "W")] },
    { matchId: 2, winnerId: 2, loserId: 1, legs: [leg("W", "W"), leg("W", "L")] },
    { matchId: 3, winnerId: 1, loserId: 2, legs: [] },
  ]);
  assert.equal(d.scoredMatches, 2); assert.equal(d.legsPlayed, 7); assert.equal(d.deciders, 1);
  assert.equal(d.p1.legsWon, 3); assert.equal(d.p2.legsWon, 4);
  assert.equal(d.p1.deciders, 1); assert.equal(d.p2.deciders, 0);
  // Ann threw first in legs 1,3,5 of match 1 (held 2 of 3) and leg 2 of match 2 (lost it).
  assert.equal(d.p1.held, 4); assert.equal(d.p1.holds, 2);
  assert.equal(d.p1.broken, 3); assert.equal(d.p1.breaks, 1);
  assert.equal(d.p1.bestCheckout, 121);
  assert.deepEqual(d.firstLegDecided, { won: 1, of: 2 });
  assert.ok(d.p1.oneEighties + d.p2.oneEighties === 7);
});

test("pairs with no scorer legs come back empty, not wrong", () => {
  const d = h2hDepth(1, 2, [{ matchId: 1, winnerId: 1, loserId: 2, legs: [] }]);
  assert.equal(d.scoredMatches, 0); assert.equal(d.p1.average, null); assert.equal(d.p2.fastestLeg, null);
});
