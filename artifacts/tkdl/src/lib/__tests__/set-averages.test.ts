import test from "node:test";
import assert from "node:assert/strict";
import { setAverage, setAverageRows } from "../../features/tournaments/match-stats.ts";

test("set averages: one row per set, each side's 3-dart average", () => {
  const legs = [
    { set: 1, leg: 1, w: 0 as const, v: [[0, 60, 441, 3], [1, 45, 456, 3], [0, 60, 381, 3]] as [0 | 1, number, number, number][] },
    { set: 2, leg: 1, w: 1 as const, v: [[0, 100, 401, 3], [1, 140, 361, 3]] as [0 | 1, number, number, number][] },
  ];
  assert.equal(setAverage(legs.slice(0, 1), 0), 60);
  const rows = setAverageRows(legs);
  assert.deepEqual(rows.map(r => [r.label, r.a, r.b]), [["Set 1 average", "60.0", "45.0"], ["Set 2 average", "100.0", "140.0"]]);
  assert.deepEqual(setAverageRows([{ leg: 1, w: 0, v: [] }]), []); // not set play: no rows
});
