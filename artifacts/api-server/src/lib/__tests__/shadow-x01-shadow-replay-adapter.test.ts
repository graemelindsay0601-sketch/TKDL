import { test } from "node:test";
import assert from "node:assert/strict";
import { adaptX01ProfileForShadowReplay } from "../../shadow/x01-shadow-replay-adapter.ts";
import { buildX01PlayerProfile } from "../../shadow/x01-player-profile.ts";
import { planShadowX01Visit } from "../../shared/darts-rules/shadow.ts";
import { planBotX01Visit } from "../../shared/darts-rules/bot.ts";
import type { Dart } from "../../shared/darts-rules/x01.ts";
import type { ActivitySnapshot, Observation, Participant } from "../../shadow/observation-types.ts";

const player: Participant = { key: "player:7", playerId: 7, slot: 0, provenance: "HUMAN" };
function snapshot(count: number, sourceId = "fixture"): ActivitySnapshot {
  const observations: Observation[] = Array.from({ length: count }, (_, ordinal) => ({
    participantKey: player.key, ordinal, unit: "DART",
    physicalHit: { segment: ordinal % 2 ? 19 : 20, multiplier: ordinal % 2 ? 1 : 3, value: ordinal % 2 ? 19 : 60 },
    effectiveValue: null, intendedTarget: null, setIndex: 0, legIndex: 0,
    roundIndex: null, visitNumber: Math.floor(ordinal / 3) + 1,
    dartNumber: ordinal % 3 + 1, phase: ordinal % 3 === 2 ? "VISIT_END" : "SCORED",
    preState: { opened: [true, true], turn: 0 }, postState: { opened: [true, true], turn: 0 }, occurredAt: null, quality: 4,
  }));
  return {
    schemaVersion: 1, namespace: "CAREER_LIVE", sourceId, sourceRevision: 1,
    ownerPlayerId: 7, participants: [player], aliases: [], gameFamily: "X01",
    gameVariant: "CAREER_LIVE", rulesVersion: "TKDL_X01_LIVE_V1", config: {},
    status: "COMPLETED", occurredAt: null, completedAt: null,
    verification: "SERVER_VALIDATED_SELF_REPORTED", observations,
  };
}

test("adapter refuses to replay fewer than 100 scoring darts", () => {
  const profile = buildX01PlayerProfile([snapshot(33, "a"), snapshot(33, "b"), snapshot(33, "c")], 7);
  const adapted = adaptX01ProfileForShadowReplay(profile);
  assert.equal(adapted.status, "NOT_READY");
  if (adapted.status === "NOT_READY") {
    assert.equal(adapted.availableDarts, 99);
    assert.equal(adapted.requiredDarts, 100);
  }
});

test("adapter rejects a large replay sample concentrated in a single activity", () => {
  const profile = buildX01PlayerProfile([snapshot(102, "single-match")], 7);
  const adapted = adaptX01ProfileForShadowReplay(profile);
  assert.equal(profile.scoring.replayDistribution.status, "MEASURED");
  assert.equal(profile.scoring.replayActivityCount, 1);
  assert.equal(adapted.status, "NOT_READY");
  if (adapted.status === "NOT_READY") {
    assert.equal(adapted.availableDarts, 102);
    assert.equal(adapted.reason, "INSUFFICIENT_INDEPENDENT_REPLAY_ACTIVITIES");
  }
});

test("adapter rejects 99 replay darts even when spread across three activities", () => {
  const profile = buildX01PlayerProfile([snapshot(33, "a"), snapshot(33, "b"), snapshot(33, "c")], 7);
  const adapted = adaptX01ProfileForShadowReplay(profile);
  assert.equal(adapted.status, "NOT_READY");
  if (adapted.status === "NOT_READY") {
    assert.equal(adapted.availableDarts, 99);
    assert.equal(adapted.reason, "INSUFFICIENT_REPLAY_SAFE_SCORING_DARTS");
  }
});

test("adapter exposes measured scoring outcomes only and leaves checkout to skill fallback", () => {
  const profile = buildX01PlayerProfile([snapshot(36, "a"), snapshot(36, "b"), snapshot(30, "c")], 7);
  const adapted = adaptX01ProfileForShadowReplay(profile);
  assert.equal(adapted.status, "READY");
  if (adapted.status === "READY") {
    assert.equal(adapted.replayDarts, 102);
    assert.equal(profile.scoring.replayActivityCount, 3);
    assert.equal(adapted.profile.scoringDist?.reduce((sum, dart) => sum + dart.n, 0), 102);
    assert.ok(adapted.profile.scoringDist);
    assert.deepEqual(
      [...adapted.profile.scoringDist].sort((a, b) => a.seg - b.seg || a.mult - b.mult),
      [
        { seg: 19, mult: 1, n: 51 },
        { seg: 20, mult: 3, n: 51 },
      ],
    );
    assert.equal(adapted.profile.doubleAttempts, 0);
    assert.deepEqual(adapted.profile.doubleRates, {});
    assert.equal(adapted.profile.pressureDoubleHitPct, null);
    assert.equal(adapted.profile.primarySeg, 20, "neutral placeholder; no target is inferred");
    assert.equal(adapted.profile.thin, false);
  }
});


test("adapted profile produces repeatable scoring visits with a seeded RNG", () => {
  const profile = buildX01PlayerProfile([snapshot(42, "a"), snapshot(42, "b"), snapshot(42, "c")], 7);
  const adapted = adaptX01ProfileForShadowReplay(profile);
  assert.equal(adapted.status, "READY");
  if (adapted.status !== "READY") return;
  const seeded = (seed: number) => () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const first = planShadowX01Visit(501, adapted.profile, { doubleOut: true, rng: seeded(12345) });
  const second = planShadowX01Visit(501, adapted.profile, { doubleOut: true, rng: seeded(12345) });
  assert.deepEqual(first, second);
  assert.ok(first.every(d =>
    (d.segment === 20 && d.multiplier === 3) || (d.segment === 19 && d.multiplier === 1)
  ));
});

test("checkout behaviour uses the supplied skill tier until measured double evidence exists", () => {
  const profile = buildX01PlayerProfile([snapshot(40, "a"), snapshot(40, "b"), snapshot(40, "c")], 7);
  const adapted = adaptX01ProfileForShadowReplay(profile);
  assert.equal(adapted.status, "READY");
  if (adapted.status !== "READY") return;

  const skillByTier = [
    { name: "beginner", skill: { avg: 26, sd: 18, checkoutPct: 0.05, hitAcc: 0.14 }, expectedDouble: false },
    { name: "amateur", skill: { avg: 45, sd: 15, checkoutPct: 0.18, hitAcc: 0.28 }, expectedDouble: false },
    { name: "club", skill: { avg: 62, sd: 12, checkoutPct: 0.34, hitAcc: 0.45 }, expectedDouble: true },
    { name: "county", skill: { avg: 80, sd: 9, checkoutPct: 0.52, hitAcc: 0.62 }, expectedDouble: true },
    { name: "pro", skill: { avg: 95, sd: 7, checkoutPct: 0.70, hitAcc: 0.78 }, expectedDouble: true },
    { name: "elite", skill: { avg: 108, sd: 5, checkoutPct: 0.82, hitAcc: 0.88 }, expectedDouble: true },
  ] as const;

  for (const tier of skillByTier) {
    const firstDart: Dart = planShadowX01Visit(32, adapted.profile, {
      doubleOut: true,
      skill: tier.skill,
      rng: () => 0.1,
    })[0];
    assert.equal(firstDart.multiplier === 2 && firstDart.segment === 16, tier.expectedDouble, tier.name);
  }
});

test("large seeded replay sample preserves the measured scoring distribution", () => {
  const profile = buildX01PlayerProfile([snapshot(40, "a"), snapshot(40, "b"), snapshot(40, "c")], 7);
  const adapted = adaptX01ProfileForShadowReplay(profile);
  assert.equal(adapted.status, "READY");
  if (adapted.status !== "READY") return;

  let seed = 8675309;
  const rng = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const counts = new Map<string, number>();
  const visits = 2_000;
  for (let i = 0; i < visits; i++) {
    const darts = planShadowX01Visit(501, adapted.profile, { doubleOut: true, rng });
    for (const dart of darts) {
      const key = `${dart.segment}x${dart.multiplier}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  const total = visits * 3;
  const treble20 = counts.get("20x3") ?? 0;
  const single19 = counts.get("19x1") ?? 0;
  assert.equal(treble20 + single19, total, "planner must only replay observed scoring outcomes");
  assert.ok(Math.abs(treble20 / total - 0.5) < 0.025, "T20 replay frequency should track measured 50%");
  assert.ok(Math.abs(single19 / total - 0.5) < 0.025, "S19 replay frequency should track measured 50%");
});



test("checkout simulation covers representative starts across all six skill tiers", () => {
  const profile = buildX01PlayerProfile([snapshot(40, "a"), snapshot(40, "b"), snapshot(40, "c")], 7);
  const adapted = adaptX01ProfileForShadowReplay(profile);
  assert.equal(adapted.status, "READY");
  if (adapted.status !== "READY") return;

  const tiers = [
    { name: "beginner", skill: { avg: 26, sd: 18, checkoutPct: 0.05, hitAcc: 0.14 } },
    { name: "amateur", skill: { avg: 45, sd: 15, checkoutPct: 0.18, hitAcc: 0.28 } },
    { name: "club", skill: { avg: 62, sd: 12, checkoutPct: 0.34, hitAcc: 0.45 } },
    { name: "county", skill: { avg: 80, sd: 9, checkoutPct: 0.52, hitAcc: 0.62 } },
    { name: "pro", skill: { avg: 95, sd: 7, checkoutPct: 0.70, hitAcc: 0.78 } },
    { name: "elite", skill: { avg: 108, sd: 5, checkoutPct: 0.82, hitAcc: 0.88 } },
  ] as const;
  const starts = [501, 301, 170, 110, 64, 40, 32, 24];
  let seed = 20261202;
  const rng = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };

  for (const tier of tiers) {
    for (const start of starts) {
      for (let visit = 0; visit < 100; visit++) {
        const darts = planShadowX01Visit(start, adapted.profile, {
          doubleOut: true, skill: tier.skill, rng,
        });
        assert.equal(darts.length, 3, `${tier.name} at ${start} must return a full visit`);
        let remaining = start;
        let terminal = false;
        for (const dart of darts) {
          assert.ok(Number.isInteger(dart.segment) && dart.segment >= 0 && dart.segment <= 25);
          assert.ok([1, 2, 3].includes(dart.multiplier));
          if (terminal) {
            assert.equal(dart.value, 0, "no scoring darts may follow a bust or checkout");
            continue;
          }
          const after = remaining - dart.value;
          const bust = after < 0 || after === 1 || (after === 0 && dart.multiplier !== 2);
          const checkout = after === 0 && dart.multiplier === 2;
          if (bust || checkout) terminal = true;
          else remaining = after;
        }
      }
    }
  }

  const checkoutRates = tiers.map(tier => {
    let finishes = 0;
    for (let visit = 0; visit < 1500; visit++) {
      const darts = planShadowX01Visit(32, adapted.profile, {
        doubleOut: true, skill: tier.skill, rng,
      });
      let remaining = 32;
      for (const dart of darts) {
        const after = remaining - dart.value;
        if (after < 0 || after === 1 || (after === 0 && dart.multiplier !== 2)) break;
        if (after === 0 && dart.multiplier === 2) {
          finishes++;
          break;
        }
        remaining = after;
      }
    }
    return finishes / 1500;
  });
  for (let i = 1; i < checkoutRates.length; i++) {
    assert.ok(checkoutRates[i] > checkoutRates[i - 1],
      `checkout success should increase by skill tier: ${checkoutRates.join(", ")}`);
  }
});


test("replay scoring is measured against the legacy skill-tier baseline", () => {
  const profile = buildX01PlayerProfile([snapshot(42, "a"), snapshot(42, "b"), snapshot(42, "c")], 7);
  const adapted = adaptX01ProfileForShadowReplay(profile);
  assert.equal(adapted.status, "READY");
  if (adapted.status !== "READY") return;

  const tiers = [
    { name: "beginner", skill: { avg: 26, sd: 18, checkoutPct: 0.05, hitAcc: 0.14 } },
    { name: "amateur", skill: { avg: 45, sd: 15, checkoutPct: 0.18, hitAcc: 0.28 } },
    { name: "club", skill: { avg: 62, sd: 12, checkoutPct: 0.34, hitAcc: 0.45 } },
    { name: "county", skill: { avg: 80, sd: 9, checkoutPct: 0.52, hitAcc: 0.62 } },
    { name: "pro", skill: { avg: 95, sd: 7, checkoutPct: 0.70, hitAcc: 0.78 } },
    { name: "elite", skill: { avg: 108, sd: 5, checkoutPct: 0.82, hitAcc: 0.88 } },
  ] as const;
  const visits = 2500;
  const seeded = (initial: number) => {
    let seed = initial;
    return () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
  };

  for (let i = 0; i < tiers.length; i++) {
    const tier = tiers[i]!;
    let baselineTotal = 0;
    let replayTotal = 0;
    // Keep one continuous seeded stream per simulation. Re-seeding every visit
    // with adjacent integers biases the first few LCG outputs and the sample.
    const baselineRng = seeded(1000 + i);
    const replayRng = seeded(900000 + i);
    for (let visit = 0; visit < visits; visit++) {
      const baseline = planBotX01Visit(501, tier.skill, { doubleOut: true, rng: baselineRng });
      const replay = planShadowX01Visit(501, adapted.profile, {
        doubleOut: true, skill: tier.skill, rng: replayRng,
      });
      baselineTotal += baseline.reduce((sum, dart) => sum + dart.value, 0);
      replayTotal += replay.reduce((sum, dart) => sum + dart.value, 0);
    }

    const baselineAverage = baselineTotal / visits;
    const replayAverage = replayTotal / visits;
    assert.ok(Math.abs(baselineAverage - tier.skill.avg) < 2.5,
      `legacy baseline should track configured visit average for ${tier.name}: ${baselineAverage}`);
    assert.ok(Math.abs(replayAverage - 118.5) < 1.5,
      `measured replay should track the fixture's 118.5 visit average for ${tier.name}: ${replayAverage}`);
    if (i > 0) {
      assert.ok(replayAverage > 0, "replay must remain active at every skill tier");
    }
  }
});
