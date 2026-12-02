import { test } from "node:test";
import assert from "node:assert/strict";
import { botX01Visit, BOT_LEVELS, type ShadowProfile } from "../bot-engine.ts";

const base: ShadowProfile = { playerId: 1, playerName: "G", primarySeg: 20, treblePct: 0.2, singlePct: 0.5, checkoutSegs: [16], doubleHitPct: 0.3, computedAvg: 60, totalDarts: 500 };

test("a v2 shadow replays its own scoring darts", () => {
  // Only ever threw T19 and S5 when scoring: every scoring dart must be one of those.
  const p: ShadowProfile = { ...base, scoringDist: [{ seg: 19, mult: 3, n: 50 }, { seg: 5, mult: 1, n: 50 }] };
  for (let i = 0; i < 200; i++) {
    for (const d of botX01Visit(501, true, { ...BOT_LEVELS.club, shadowProfile: p })) {
      assert.ok((d.segment === 19 && d.multiplier === 3) || (d.segment === 5 && d.multiplier === 1), JSON.stringify(d));
    }
  }
});

test("pressure finishing uses the league rate", () => {
  const p: ShadowProfile = { ...base, doubleRates: { "16": 0 }, pressureDoubleHitPct: 1, scoringDist: [{ seg: 20, mult: 1, n: 100 }] };
  const cfg = { ...BOT_LEVELS.club, shadowProfile: p };
  // 32 left: aims D16. Calm: never hits (rate 0 on D16). Under pressure: always hits.
  for (let i = 0; i < 50; i++) assert.ok(!botX01Visit(32, true, cfg).some(d => d.segment === 16 && d.multiplier === 2));
  for (let i = 0; i < 50; i++) assert.ok(botX01Visit(32, true, cfg, { pressure: true }).some(d => d.segment === 16 && d.multiplier === 2));
});

test("a thin shadow plays like a standard bot at the player's average", () => {
  const p: ShadowProfile = { ...base, thin: true, computedAvg: 90 };
  let pts = 0;
  for (let i = 0; i < 400; i++) pts += botX01Visit(501, true, { ...BOT_LEVELS.beginner, shadowProfile: p }).reduce((s, d) => s + d.value, 0);
  assert.ok(pts / 400 > 60, `avg ${pts / 400}`);
});

test("checkout route is recalculated after a missed double instead of wasting darts", () => {
  const p: ShadowProfile = {
    ...base,
    doubleHitPct: 0,
    doubleAttempts: 20,
    doubleRates: { "16": 0, "8": 1 },
    doubleRateAttempts: { "16": 12, "8": 12 },
    doubleRateHits: { "16": 0, "8": 12 },
    scoringDist: [{ seg: 20, mult: 1, n: 100 }],
  };
  const rolls = [0.9, 0.1, 0.1];
  const rng = () => rolls.shift() ?? 0.1;
  const darts = botX01Visit(32, true, { ...BOT_LEVELS.club, shadowProfile: p }, { rng });
  assert.deepEqual(darts.slice(0, 2).map(d => [d.segment, d.multiplier]), [[16, 1], [8, 2]]);
});

test("sparse per-double history is smoothed towards the overall rate", () => {
  const p: ShadowProfile = {
    ...base, doubleHitPct: 0.5, doubleAttempts: 40,
    doubleRateAttempts: { "16": 1 }, doubleRateHits: { "16": 0 },
    scoringDist: [{ seg: 20, mult: 1, n: 100 }],
  };
  // One recorded miss must not turn D16 into a guaranteed zero-probability double.
  const rolls = [0.2];
  const rng = () => rolls.shift() ?? 0.2;
  const darts = botX01Visit(32, true, { ...BOT_LEVELS.club, shadowProfile: p }, { rng });
  assert.equal(darts[0].multiplier, 2);
});

test("missing double history falls back to the player's skill level", () => {
  const p: ShadowProfile = { ...base, doubleHitPct: 0.18, doubleAttempts: 0, doubleRates: {}, scoringDist: [{ seg: 20, mult: 1, n: 100 }] };
  const beginner = botX01Visit(32, true, { ...BOT_LEVELS.beginner, shadowProfile: p }, { rng: () => 0.1 });
  const elite = botX01Visit(32, true, { ...BOT_LEVELS.elite, shadowProfile: p }, { rng: () => 0.1 });
  assert.equal(beginner[0].multiplier, 1, "beginner fallback should miss D16 at this roll");
  assert.equal(elite[0].multiplier, 2, "elite fallback should hit D16 at the same roll");
});

test("D1 remains a valid finish only when two points are left", () => {
  const p: ShadowProfile = { ...base, doubleHitPct: 1, doubleAttempts: 20, doubleRates: { "1": 1 }, doubleRateAttempts: { "1": 12 }, doubleRateHits: { "1": 12 } };
  const darts = botX01Visit(2, true, { ...BOT_LEVELS.club, shadowProfile: p }, { rng: () => 0.1 });
  assert.deepEqual([darts[0].segment, darts[0].multiplier, darts[0].value], [1, 2, 2]);
});

test("a single-bed miss from D1 that leaves one busts the visit", () => {
  const p: ShadowProfile = { ...base, doubleHitPct: 0, doubleAttempts: 20, doubleRates: { "1": 0 }, doubleRateAttempts: { "1": 12 }, doubleRateHits: { "1": 0 } };
  const darts = botX01Visit(2, true, { ...BOT_LEVELS.club, shadowProfile: p }, { rng: () => 0.1 });
  assert.deepEqual([darts[0].segment, darts[0].multiplier], [1, 1]);
});

test("a 31 finish starts with S1 then replans to D15", () => {
  const p: ShadowProfile = { ...base, doubleHitPct: 1, doubleAttempts: 20, doubleRates: { "15": 1 }, doubleRateAttempts: { "15": 12 }, doubleRateHits: { "15": 12 } };
  const rolls = [0.1];
  const darts = botX01Visit(31, true, { ...BOT_LEVELS.club, shadowProfile: p }, { rng: () => rolls.shift() ?? 0.1 });
  assert.deepEqual(darts.slice(0, 2).map(d => [d.segment, d.multiplier]), [[1, 1], [15, 2]]);
});

test("player average selects the existing Shadow skill fallback tier", async () => {
  const { botLevelForAverage } = await import("../bot-engine.ts");
  assert.equal(botLevelForAverage(30), "beginner");
  assert.equal(botLevelForAverage(50), "amateur");
  assert.equal(botLevelForAverage(70), "club");
  assert.equal(botLevelForAverage(85), "county");
  assert.equal(botLevelForAverage(100), "pro");
  assert.equal(botLevelForAverage(112), "elite");
});

test("partial overall checkout history is shrunk towards the skill baseline", () => {
  const p: ShadowProfile = {
    ...base, doubleHitPct: 0, doubleAttempts: 1, doubleHits: 0,
    doubleRateAttempts: { "16": 1 }, doubleRateHits: { "16": 0 },
    scoringDist: [{ seg: 20, mult: 1, n: 100 }],
  };
  // One miss is weak evidence: the club baseline keeps the double possible.
  const darts = botX01Visit(32, true, { ...BOT_LEVELS.club, shadowProfile: p }, { rng: () => 0.1 });
  assert.equal(darts[0].multiplier, 2);
});
