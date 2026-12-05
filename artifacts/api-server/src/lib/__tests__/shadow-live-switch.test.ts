import { test } from "node:test";
import assert from "node:assert/strict";
import { liveProfile, LIVE_MODEL } from "../../shadow/live-switch.ts";

const legacy = {
  era: "current", computedAvg: 58.2, primarySeg: 19, treblePct: 0.1, singlePct: 0.7, thin: true,
  scoringDist: [{ seg: 19, mult: 1, n: 40 }],
  doubleRates: { D16: 0.3 }, doubleRateAttempts: { D16: 20 }, doubleRateHits: { D16: 6 }, doubleAttempts: 50, doubleHits: 12, doubleHitPct: 0.24,
  pressureDoubleHitPct: 0.2, checkoutSegs: [16, 8],
};
const experimental = { primarySeg: 20, treblePct: 0, singlePct: 0, doubleHitPct: 0.08, computedAvg: 0, thin: false,
  scoringDist: [{ seg: 20, mult: 3, n: 30 }, { seg: 20, mult: 1, n: 50 }, { seg: 5, mult: 1, n: 15 }, { seg: 0, mult: 0, n: 5 }] };

test("scoring comes from the measured experimental darts", () => {
  const p = liveProfile(legacy, experimental);
  assert.deepEqual(p.scoringDist, experimental.scoringDist);
  assert.equal(p.primarySeg, 20);
  assert.equal(p.treblePct, 0.3);
  assert.equal(p.singlePct, 0.65);
  assert.equal(p.thin, false);
  assert.equal(p.liveModel, LIVE_MODEL);
});

test("finishing and the shown average stay the player's own, never the experimental placeholders", () => {
  const p = liveProfile(legacy, experimental);
  for (const k of ["doubleRates", "doubleRateAttempts", "doubleRateHits", "doubleAttempts", "doubleHits", "doubleHitPct", "pressureDoubleHitPct", "checkoutSegs", "computedAvg", "era"] as const)
    assert.deepEqual(p[k], legacy[k], k);
  assert.notEqual(p.doubleHitPct, experimental.doubleHitPct);
});

test("the existing profile isn't changed", () => {
  const before = structuredClone(legacy);
  liveProfile(legacy, experimental);
  assert.deepEqual(legacy, before);
});
