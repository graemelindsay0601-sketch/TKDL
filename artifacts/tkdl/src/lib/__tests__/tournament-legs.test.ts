import { test } from "node:test";
import assert from "node:assert/strict";
import { compactLegs, groupBySet, legLine, summariseMatch } from "../../features/tournaments/match-stats.ts";

const log = [
  { winner: 0, set: 1, legInSet: 1, starter: 0, finish: "D18", start: [501, 501], visits: [{ p: 0, score: 180, left: 321, darts: [60, 60, 60] }, { p: 1, score: 60, left: 441, darts: [20, 20, 20] }, { p: 0, score: 321, left: 0, darts: [60, 60] }] },
  { winner: 1, set: 1, legInSet: 2, starter: 1, start: [501, 501], visits: [{ p: 1, score: 100, left: 401, darts: [1, 2, 3] }] },
  { winner: 0, set: 2, legInSet: 1, starter: 0, start: [501, 501], visits: [] },
];

test("compactLegs keeps set, leg, winner, starter, finish and each visit", () => {
  const c = compactLegs(log)!;
  assert.equal(c.length, 3);
  assert.deepEqual(c[0], { set: 1, leg: 1, w: 0, s: 0, f: "D18", v: [[0, 180, 321, 3], [1, 60, 441, 3], [0, 321, 0, 2]] });
  assert.equal(compactLegs([]), undefined);
  assert.equal(compactLegs(undefined), undefined);
});

test("groupBySet scores each set", () => {
  const g = groupBySet(compactLegs(log)!);
  assert.equal(g.length, 2);
  assert.deepEqual(g[0].score, [1, 1]);
  assert.deepEqual(g[1].score, [1, 0]);
});

test("legLine: darts and average for one player in a leg", () => {
  const l = compactLegs(log)![0];
  assert.deepEqual(legLine(l, 0), { darts: 5, avg: (501 / 5) * 3 });
});

test("summariseMatch: X01 rows, nothing for unknown games", () => {
  const s = summariseMatch({ p1Darts: 9, p1Score: 501, p2Darts: 6, p2Score: 60, p1_180s: 2 })!;
  assert.equal(s.kind, "x01");
  assert.equal(s.rows[0].a, "167.0");
  assert.equal(summariseMatch({ sessionData: { mode: "killer" } }), null);
});
