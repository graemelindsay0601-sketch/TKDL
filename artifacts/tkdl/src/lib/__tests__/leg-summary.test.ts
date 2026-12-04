import test from "node:test";
import assert from "node:assert/strict";
import { legSummary } from "../leg-summary.ts";
import type { LegLog } from "../stats-types.ts";

/** A leg where `winner` finishes in `wDarts` and the other player throws `lDarts`. */
function leg(winner: 0 | 1, wDarts: number, lDarts: number): LegLog {
  const visits: LegLog["visits"] = [];
  const add = (p: 0 | 1, n: number) => { for (let left = n; left > 0; left -= 3) visits.push({ p, score: 0, left: 0, darts: Array(Math.min(3, left)).fill(20) }); };
  add(winner, wDarts); add((1 - winner) as 0 | 1, lDarts);
  return { winner, start: [501, 501], visits };
}

test("a 3-0 in 67 darts reads as three legs, not one 67-dart game", () => {
  // Graeme (p0) wins three legs in 21, 24 and 22 darts (67 total); Sean throws 21, 21, 21.
  const s = legSummary([leg(0, 21, 21), leg(0, 24, 21), leg(0, 22, 21)])!;
  assert.equal(s.legs, 3);
  assert.deepEqual(s.legsWon, [3, 0]);
  assert.deepEqual(s.dartsPerLegWon, [22.3, null]);
  assert.deepEqual(s.bestLeg, [21, null]);
});

test("only darts in legs a player won count towards their per-leg figures", () => {
  const s = legSummary([leg(0, 15, 12), leg(1, 18, 15), leg(0, 20, 18)])!;
  assert.deepEqual(s.legsWon, [2, 1]);
  assert.deepEqual(s.dartsPerLegWon, [17.5, 18]);
  assert.deepEqual(s.bestLeg, [15, 18]);
});

test("no leg log, no summary", () => { assert.equal(legSummary(undefined), null); assert.equal(legSummary([]), null); });


test("sets are counted when the scorer recorded them", () => {
  const set = (n: number, l: ReturnType<typeof leg>) => ({ ...l, set: n });
  const s = legSummary([set(1, leg(0, 18, 15)), set(1, leg(0, 18, 15)), set(1, leg(0, 18, 15)), set(2, leg(1, 18, 15)), set(2, leg(1, 18, 15)), set(2, leg(1, 18, 15)), set(3, leg(0, 18, 15)), set(3, leg(0, 18, 15)), set(3, leg(0, 18, 15))])!;
  assert.deepEqual(s.setsWon, [2, 1]);
  assert.equal(legSummary([leg(0, 18, 15), leg(0, 18, 15)])!.setsWon, null);
});
