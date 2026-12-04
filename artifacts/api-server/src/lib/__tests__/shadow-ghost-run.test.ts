import test from "node:test";
import assert from "node:assert/strict";
import { checkRun, londonDay, simulateGhostLeg, verdict } from "../shadow-ghost-run.ts";

const club = { primarySeg: 20, treblePct: 0.12, singlePct: 0.6, doubleHitPct: 0.22, computedAvg: 55, thin: true };

test("the ghost's leg is the same for the same seed and different for another day", () => {
  const a = simulateGhostLeg(club, "5:2026-12-04"), b = simulateGhostLeg(club, "5:2026-12-04"), c = simulateGhostLeg(club, "5:2026-12-05");
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.visits, c.visits);
});

test("a ghost leg is a legal 501 double-out leg that adds up", () => {
  for (let s = 0; s < 60; s++) {
    const g = simulateGhostLeg(club, `seed-${s}`);
    let left = 501, darts = 0;
    for (const v of g.visits) {
      darts += v.darts.length;
      const sum = v.darts.reduce((n, d) => n + d.val, 0);
      if (v.bust) assert.equal(v.score, 0); else { assert.equal(v.score, sum); left -= v.score; }
      assert.equal(v.left, left);
    }
    assert.equal(g.darts, darts);
    if (g.finished) { const last = g.visits.at(-1)!; assert.equal(last.left, 0); assert.equal(last.checkout, true); assert.equal(last.darts.at(-1)!.mult, 2); }
  }
});

test("a believable leg passes the check and counts its darts", () => {
  assert.deepEqual(checkRun([100, 100, 100, 100, 61, 0, 40], 1), { ok: true, darts: 19 });
  assert.deepEqual(checkRun([180, 180, 141], 3), { ok: true, darts: 9 });
});

test("impossible legs are refused", () => {
  assert.equal(checkRun([180, 180, 140], 3).ok, false);           // doesn't reach 0
  assert.equal(checkRun([179, 180, 142], 3).ok, false);           // 179 isn't possible
  assert.equal(checkRun([180, 180, 100, 41], 1).ok, false);       // 41 isn't a one-dart finish
  assert.equal(checkRun([180, 151, 170], 2).ok, false);           // 170 needs three darts
  assert.equal(checkRun([180, 162, 159], 3).ok, false);           // 159 isn't a finish
  assert.equal(checkRun([180, 180, 140, 1], 1).ok, false);        // 140 would leave 1: a bust, enter 0
  assert.equal(checkRun([], 3).ok, false);
  assert.equal(checkRun([501], 4).ok, false);
});

test("fewer darts beats the ghost; a ghost that never finished is beaten by any finish", () => {
  assert.equal(verdict(18, { darts: 21, finished: true }), "BEAT");
  assert.equal(verdict(21, { darts: 21, finished: true }), "TIED");
  assert.equal(verdict(24, { darts: 21, finished: true }), "LOST");
  assert.equal(verdict(60, { darts: 180, finished: false }), "BEAT");
});

test("the day rolls over at London midnight", () => {
  assert.equal(londonDay(new Date("2026-07-01T23:30:00Z")), "2026-07-02"); // BST
  assert.equal(londonDay(new Date("2026-12-04T23:30:00Z")), "2026-12-04"); // GMT
});
