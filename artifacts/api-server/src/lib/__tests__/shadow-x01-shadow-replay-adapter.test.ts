import { test } from "node:test";
import assert from "node:assert/strict";
import { adaptX01ProfileForShadowReplay } from "../../shadow/x01-shadow-replay-adapter.ts";
import { buildX01PlayerProfile } from "../../shadow/x01-player-profile.ts";
import { planShadowX01Visit } from "../../shared/darts-rules/shadow.ts";
import type { ActivitySnapshot, Observation, Participant } from "../../shadow/observation-types.ts";

const player: Participant = { key: "player:7", playerId: 7, slot: 0, provenance: "HUMAN" };
function snapshot(count: number): ActivitySnapshot {
  const observations: Observation[] = Array.from({ length: count }, (_, ordinal) => ({
    participantKey: player.key, ordinal, unit: "DART",
    physicalHit: { segment: ordinal % 2 ? 19 : 20, multiplier: ordinal % 2 ? 1 : 3, value: ordinal % 2 ? 19 : 60 },
    effectiveValue: null, intendedTarget: null, setIndex: 0, legIndex: 0,
    roundIndex: null, visitNumber: Math.floor(ordinal / 3) + 1,
    dartNumber: ordinal % 3 + 1, phase: ordinal % 3 === 2 ? "VISIT_END" : "SCORED",
    preState: {}, postState: {}, occurredAt: null, quality: 4,
  }));
  return {
    schemaVersion: 1, namespace: "CAREER_LIVE", sourceId: "fixture", sourceRevision: 1,
    ownerPlayerId: 7, participants: [player], aliases: [], gameFamily: "X01",
    gameVariant: "CAREER_LIVE", rulesVersion: "TKDL_X01_LIVE_V1", config: {},
    status: "COMPLETED", occurredAt: null, completedAt: null,
    verification: "SERVER_VALIDATED_SELF_REPORTED", observations,
  };
}

test("adapter refuses to replay fewer than 60 scoring darts", () => {
  const profile = buildX01PlayerProfile([snapshot(59)], 7);
  const adapted = adaptX01ProfileForShadowReplay(profile);
  assert.equal(adapted.status, "NOT_READY");
  if (adapted.status === "NOT_READY") {
    assert.equal(adapted.availableDarts, 59);
    assert.equal(adapted.requiredDarts, 60);
  }
});

test("adapter exposes measured scoring outcomes only and leaves checkout to skill fallback", () => {
  const profile = buildX01PlayerProfile([snapshot(60)], 7);
  const adapted = adaptX01ProfileForShadowReplay(profile);
  assert.equal(adapted.status, "READY");
  if (adapted.status === "READY") {
    assert.equal(adapted.replayDarts, 60);
    assert.ok(adapted.profile.scoringDist);
    assert.deepEqual(
      [...adapted.profile.scoringDist].sort((a, b) => a.seg - b.seg || a.mult - b.mult),
      [
        { seg: 19, mult: 1, n: 30 },
        { seg: 20, mult: 3, n: 30 },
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
  const profile = buildX01PlayerProfile([snapshot(90)], 7);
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
