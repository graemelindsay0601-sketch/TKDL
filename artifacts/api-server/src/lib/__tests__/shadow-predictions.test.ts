import test from "node:test";
import assert from "node:assert/strict";
import { forecast, topPairs, called, confidence } from "../shadow-predictions.ts";

const prof = (avg: number): any => ({ computedAvg: avg, thin: true, scoringDist: [], doubleRates: {}, checkoutSegs: [16, 8], doubleHitPct: 0.3 });

test("a forecast is repeatable and favours the stronger Shadow", () => {
  const f1 = forecast(prof(75), prof(45), "w1:1:2", 80), f2 = forecast(prof(75), prof(45), "w1:1:2", 80);
  assert.deepEqual(f1, f2);
  assert.equal(f1.pick, "A");
  assert.ok(f1.pA > 0.6, `stronger side should win most: ${f1.pA}`);
  assert.match(f1.likely, /^2–[01]$/);
  assert.ok(confidence(f1) >= 60);
  const flip = forecast(prof(45), prof(75), "w1:1:2", 80);
  assert.equal(flip.pick, "B");
});

test("the pairings that keep happening come first; ineligible players are left out", () => {
  const m = [
    { a: 1, b: 2, at: "2026-11-01" }, { a: 2, b: 1, at: "2026-11-20" }, { a: 1, b: 2, at: "2026-11-10" },
    { a: 3, b: 4, at: "2026-11-25" }, { a: 4, b: 3, at: "2026-11-02" },
    { a: 1, b: 3, at: "2026-11-28" }, { a: 5, b: 1, at: "2026-11-29" }, { a: 5, b: 1, at: "2026-11-30" },
  ];
  assert.deepEqual(topPairs(m, new Set([1, 2, 3, 4])), [{ a: 1, b: 2, n: 3 }, { a: 3, b: 4, n: 2 }, { a: 1, b: 3, n: 1 }]);
  assert.equal(topPairs(m, new Set([1, 2, 3, 4]), 1).length, 1);
});

test("a forecast is right when the pick wins for real", () => {
  assert.equal(called(1, 1), true);
  assert.equal(called(1, 2), false);
});
