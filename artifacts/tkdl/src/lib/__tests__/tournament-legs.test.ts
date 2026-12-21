import { test } from "node:test";
import assert from "node:assert/strict";
import { legsFromDetail, roundName } from "../../features/tournaments/api.ts";

test("leg scores come from the scorer's result line, winner first", () => {
  assert.deepEqual(legsFromDetail("3–1 legs", 1), { legsA: 1, legsB: 3 });
  assert.deepEqual(legsFromDetail("2–1 in games · 501: Ann", 0), { legsA: 2, legsB: 1 });
  assert.deepEqual(legsFromDetail(undefined, 0), { legsA: 1, legsB: 0 });
  assert.deepEqual(legsFromDetail("Cut-Throat — lowest score wins", 1), { legsA: 0, legsB: 1 });
});

test("round names count back from the final", () => {
  assert.deepEqual([1, 2, 3].map(r => roundName(r, 3)), ["Quarter-finals", "Semi-finals", "Final"]);
});
