import { test } from "node:test";
import assert from "node:assert/strict";
import { runX01TestingComparison, X01_TESTING_TIERS } from "../../shadow/x01-testing-simulation.ts";
import type { ShadowDarts } from "../../shared/darts-rules/shadow.ts";

const profile: ShadowDarts = {
  primarySeg: 20,
  treblePct: 0,
  singlePct: 0,
  doubleHitPct: 0.08,
  computedAvg: 0,
  scoringDist: [
    { seg: 20, mult: 3, n: 50 },
    { seg: 19, mult: 1, n: 50 },
  ],
  doubleRates: {},
  doubleRateAttempts: {},
  doubleRateHits: {},
  doubleAttempts: 0,
  doubleHits: 0,
  pressureDoubleHitPct: null,
  thin: false,
};

const experimentalProfile: ShadowDarts = {
  ...profile,
  scoringDist: [{ seg: 20, mult: 3, n: 100 }],
};

test("Testing Grounds comparison is deterministic for the same seed and tier", () => {
  const input = { baselineProfile: profile, experimentalProfile: profile, skill: X01_TESTING_TIERS.club, seed: "testing-fixture", matches: 3 };
  const first = runX01TestingComparison(input);
  assert.deepEqual(first, runX01TestingComparison(input));
  assert.deepEqual(first.baseline, first.experimental, "identical profiles and paired random streams should produce identical results");
});

test("Testing Grounds compares baseline and experimental models without persistence", () => {
  const result = runX01TestingComparison({
    baselineProfile: profile, experimentalProfile, skill: X01_TESTING_TIERS.amateur, seed: "baseline-v-experimental", matches: 2,
  });
  assert.equal(result.baseline.matches, 2);
  assert.equal(result.experimental.matches, 2);
  assert.ok(result.baseline.winRate >= 0 && result.baseline.winRate <= 100);
  assert.ok(result.experimental.winRate >= 0 && result.experimental.winRate <= 100);
  assert.ok(result.baseline.threeDartAverage >= 0);
  assert.ok(result.experimental.threeDartAverage >= 0);
  assert.match(result.note, /finishing is the player.s own/i);
});

test("Testing Grounds rejects invalid match counts and seeds", () => {
  assert.throws(() => runX01TestingComparison({
    baselineProfile: profile, experimentalProfile: profile, skill: X01_TESTING_TIERS.beginner, seed: "seed", matches: 0,
  }), /between 1 and 100/);
  assert.throws(() => runX01TestingComparison({
    baselineProfile: profile, experimentalProfile: profile, skill: X01_TESTING_TIERS.beginner, seed: "", matches: 1,
  }), /seed/);
});

test("all six skill tiers are defined for controlled comparison", () => {
  assert.deepEqual(Object.keys(X01_TESTING_TIERS), [
    "beginner", "amateur", "club", "county", "pro", "elite",
  ]);
});

test("the Shadow under test finishes at its own level, not the opponent's", async () => {
  const { testingTierForAverage } = await import("../../shadow/x01-testing-simulation.ts");
  assert.equal(testingTierForAverage(44.9), "beginner");
  assert.equal(testingTierForAverage(65), "club");
  assert.equal(testingTierForAverage(95), "pro");
});
