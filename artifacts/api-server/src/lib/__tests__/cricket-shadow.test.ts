import { test } from "node:test";
import assert from "node:assert/strict";
import { cricketProfile, CRICKET_READY_DARTS } from "../cricket-shadow.ts";

test("Cricket profile counts outcomes against the aimed number", () => {
  const p = cricketProfile([[20, 20, 3, 0], [20, 20, 1, 0], [20, 19, 1, 1], [20, 0, 1, 0], [19, 19, 2, 0], [25, 25, 2, 0], [25, 25, 1, 0], [25, 0, 1, 1]]);
  assert.deepEqual(p.numbers, { n: 5, treble: 1, double: 1, single: 1, other: 1, miss: 1 });
  assert.deepEqual(p.bull, { n: 3, inner: 1, outer: 1, other: 0, miss: 1 });
  assert.equal(p.darts, 8); assert.equal(p.pickedPct, 25); assert.equal(p.ready, false);
});

test("Cricket profile ignores bad entries and is ready at the threshold", () => {
  const p = cricketProfile([[0, -1, 0, 0], [99, 1, 1], "x" as any, [20, 30, 1]]);
  assert.equal(p.darts, 0);
  assert.equal(cricketProfile(Array.from({ length: CRICKET_READY_DARTS }, () => [20, 20, 1, 0] as [number, number, number, number])).ready, true);
});
