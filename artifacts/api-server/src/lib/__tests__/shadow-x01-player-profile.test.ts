import { test } from "node:test";
import assert from "node:assert/strict";
import { buildX01PlayerProfile } from "../../shadow/x01-player-profile.ts";
import type { ActivitySnapshot, Observation, Participant } from "../../shadow/observation-types.ts";

const human: Participant = { key: "player:7", playerId: 7, slot: 0, provenance: "HUMAN" };
const npc: Participant = { key: "npc:shadow", playerId: null, slot: 1, provenance: "NPC" };
const dart = (ordinal: number, segment: number, multiplier: number, participantKey = human.key): Observation => ({
  participantKey, ordinal, unit: "DART",
  physicalHit: { segment, multiplier, value: segment === 0 ? 0 : segment === 25 ? (multiplier === 2 ? 50 : 25) : segment * multiplier },
  effectiveValue: null, intendedTarget: null, setIndex: 0, legIndex: 0, roundIndex: null,
  visitNumber: Math.floor(ordinal / 3) + 1, dartNumber: ordinal % 3 + 1,
  phase: "SCORED", preState: { opened: [true, true], turn: 0 }, postState: { opened: [true, true], turn: 0 }, occurredAt: null, quality: 4,
});
const activity = (sourceId: string, observations: Observation[], overrides: Partial<ActivitySnapshot> = {}): ActivitySnapshot => ({
  schemaVersion: 1, namespace: "CAREER_LIVE", sourceId, sourceRevision: 1, ownerPlayerId: 7,
  participants: [human, npc], aliases: [], gameFamily: "X01", gameVariant: "CAREER_LIVE",
  rulesVersion: "TKDL_X01_LIVE_V1", config: {}, status: "COMPLETED",
  occurredAt: null, completedAt: null, verification: "SERVER_VALIDATED_SELF_REPORTED",
  observations, ...overrides,
});

test("profile includes only verified, attributable human X01 darts", () => {
  const valid = activity("match-1", [
    dart(0, 20, 3), dart(1, 20, 1), dart(2, 0, 1),
    dart(3, 25, 2, npc.key),
  ]);
  const unverified = activity("match-2", [dart(0, 20, 3)], { verification: "UNVERIFIED" });
  const cricket = activity("match-3", [dart(0, 20, 3)], { gameFamily: "CRICKET" });
  const superseded = activity("match-4", [dart(0, 20, 3)], { status: "SUPERSEDED" });
  const otherOwner = activity("match-5", [dart(0, 20, 3)], { ownerPlayerId: 8 });
  const p = buildX01PlayerProfile([valid, unverified, cricket, superseded, otherOwner], 7);
  assert.equal(p.evidence.activityCount, 1);
  assert.equal(p.evidence.dartCount, 3);
  assert.deepEqual(p.scoring.distribution, [
    { segment: 0, multiplier: 1, count: 1 },
    { segment: 20, multiplier: 1, count: 1 },
    { segment: 20, multiplier: 3, count: 1 },
  ]);
  assert.equal(p.scoring.missRate.status, "MEASURED");
  if (p.scoring.missRate.status === "MEASURED") {
    assert.equal(p.scoring.missRate.value, 1 / 3);
    assert.equal(p.scoring.missRate.sampleSize, 3);
  }
  assert.deepEqual(p.evidence.qualityCounts, { 1: 0, 2: 0, 3: 0, 4: 3, 5: 0 });
});

test("higher source revision replaces the older snapshot; duplicate revisions do not double count", () => {
  const old = activity("match-1", [dart(0, 20, 3)], { sourceRevision: 1 });
  const corrected = activity("match-1", [dart(0, 5, 1), dart(1, 5, 1)], { sourceRevision: 2 });
  const p = buildX01PlayerProfile([old, corrected, corrected], 7);
  assert.equal(p.evidence.dartCount, 2);
  assert.equal(p.evidence.sourceWatermark[0].revision, 2);
  assert.deepEqual(p.scoring.distribution, [{ segment: 5, multiplier: 1, count: 2 }]);
});

test("same-revision duplicates are idempotent but conflicting same-revision snapshots are rejected", () => {
  const first = activity("same-revision", [dart(0, 20, 3)]);
  const identical = structuredClone(first);
  const profile = buildX01PlayerProfile([first, identical], 7);
  assert.equal(profile.evidence.dartCount, 1);

  const conflicting = activity("same-revision", [dart(0, 5, 1)]);
  assert.throws(
    () => buildX01PlayerProfile([first, conflicting], 7),
    /Conflicting snapshots share the same source revision/,
  );
  assert.throws(
    () => buildX01PlayerProfile([conflicting, first], 7),
    /Conflicting snapshots share the same source revision/,
    "reversing input order must not silently select a different evidence payload",
  );
});

test("unknown dimensions stay unknown instead of inferring intent, pressure or checkout attempts", () => {
  const p = buildX01PlayerProfile([activity("match-1", [dart(0, 16, 1), dart(1, 20, 3)])], 7);
  assert.equal(p.finishing.doubleAttemptRate.status, "UNKNOWN");
  assert.equal(p.finishing.perDoubleRates.status, "UNKNOWN");
  assert.equal(p.consistency.status, "UNKNOWN");
  assert.equal(p.pressure.status, "UNKNOWN");
  assert.equal(p.targetPreference.status, "UNKNOWN");
});

test("empty profile has no fabricated average or default scoring sample", () => {
  const p = buildX01PlayerProfile([], 7, new Date("2026-12-02T10:00:00.000Z"));
  assert.equal(p.generatedAt, "2026-12-02T10:00:00.000Z");
  assert.equal(p.evidence.dartCount, 0);
  assert.equal(p.scoring.missRate.status, "UNKNOWN");
  assert.equal(p.scoring.missRate.reason, "NO_ELIGIBLE_X01_DARTS");
  assert.equal(p.evidence.confidence, "LOW");
});

test("invalid player IDs and invalid generation dates are rejected", () => {
  assert.throws(() => buildX01PlayerProfile([], 0), /Invalid player ID/);
  assert.throws(() => buildX01PlayerProfile([], 7, new Date("invalid")), /Invalid generation timestamp/);
});


test("replay distribution excludes entire bust visits, checkout darts and unopened darts", () => {
  const bustA = { ...dart(0, 20, 3), visitNumber: 1, phase: "SCORED" };
  const bustB = { ...dart(1, 5, 1), visitNumber: 1, phase: "BUST" };
  const safe = { ...dart(2, 19, 3), visitNumber: 2, phase: "SCORED" };
  const safeEnd = { ...dart(3, 19, 1), visitNumber: 2, phase: "VISIT_END" };
  const checkoutSetupA = { ...dart(4, 20, 3), visitNumber: 3, phase: "SCORED" };
  const checkoutSetupB = { ...dart(5, 19, 1), visitNumber: 3, phase: "SCORED" };
  const checkout = { ...dart(6, 16, 2), visitNumber: 3, phase: "LEG_WON" };
  const unopened = { ...dart(7, 20, 1), visitNumber: 4, phase: "UNOPENED" };
  const p = buildX01PlayerProfile([activity("match-context", [
    bustA, bustB, safe, safeEnd, checkoutSetupA, checkoutSetupB, checkout, unopened,
    { ...dart(8, 20, 3), visitNumber: 5, phase: "SCORED" },
    { ...dart(9, 19, 1), visitNumber: 5, phase: "OPENED" },
  ])], 7);
  assert.equal(p.evidence.dartCount, 10, "all ten verified physical hits remain in the general evidence view");
  assert.equal(p.scoring.replayDistribution.status, "MEASURED");
  if (p.scoring.replayDistribution.status === "MEASURED") {
    assert.equal(p.scoring.replayDistribution.sampleSize, 2);
    assert.deepEqual(p.scoring.replayDistribution.value, [
      { segment: 19, multiplier: 1, count: 1 },
      { segment: 19, multiplier: 3, count: 1 },
    ]);
  }
});


test("replay excludes a completed visit that never opened the X01 leg", () => {
  const closedUnopenedVisit = activity("unopened-visit", [
    { ...dart(0, 20, 1), visitNumber: 1, phase: "UNOPENED",
      preState: { opened: [false, true], turn: 0 }, postState: { opened: [false, true], turn: 0 } },
    { ...dart(1, 5, 1), visitNumber: 1, phase: "UNOPENED",
      preState: { opened: [false, true], turn: 0 }, postState: { opened: [false, true], turn: 0 } },
    { ...dart(2, 1, 1), visitNumber: 1, phase: "VISIT_END",
      preState: { opened: [false, true], turn: 0 }, postState: { opened: [false, true], turn: 0 } },
  ]);
  const profile = buildX01PlayerProfile([closedUnopenedVisit], 7);
  assert.equal(profile.evidence.dartCount, 3, "physical hits remain in the general evidence view");
  assert.equal(profile.scoring.replayDistribution.status, "UNKNOWN",
    "the terminal VISIT_END marker must not make an unopened visit replay-safe");
});

test("replay excludes an unfinished visit that could still be rolled back by a later bust", () => {
  const partial = activity("in-progress", [
    { ...dart(0, 20, 3), visitNumber: 9, phase: "SCORED" },
    { ...dart(1, 19, 1), visitNumber: 9, phase: "OPENED" },
  ], { status: "IN_PROGRESS" });
  const profile = buildX01PlayerProfile([partial], 7);
  assert.equal(profile.evidence.dartCount, 2, "physical observations remain visible");
  assert.equal(profile.scoring.replayDistribution.status, "UNKNOWN",
    "an open visit is not yet safe to sample for replay");
});

test("replay includes a scoring visit closed by the X01 round limit", () => {
  const profile = buildX01PlayerProfile([activity("round-limit", [
    { ...dart(0, 20, 3), visitNumber: 4, phase: "SCORED" },
    { ...dart(1, 19, 1), visitNumber: 4, phase: "ROUND_LIMIT" },
  ])], 7);
  assert.equal(profile.scoring.replayDistribution.status, "MEASURED");
  if (profile.scoring.replayDistribution.status === "MEASURED") {
    assert.equal(profile.scoring.replayDistribution.sampleSize, 2,
      "the terminal scoring dart remains part of the closed visit");
  }
});

test("replay confidence counts only activities that contribute replay-safe darts", () => {
  const replaySource = activity("replay-source", Array.from({ length: 102 }, (_, i) => ({
    ...dart(i, 20, 3), phase: i % 3 === 2 ? "VISIT_END" : "SCORED",
  })));
  const bustActivity = (sourceId: string) => activity(sourceId, [
    { ...dart(0, 20, 3), visitNumber: 1, phase: "SCORED" },
    { ...dart(1, 19, 1), visitNumber: 1, phase: "SCORED" },
    { ...dart(2, 5, 1), visitNumber: 1, phase: "BUST" },
  ]);
  const profile = buildX01PlayerProfile([replaySource, bustActivity("bust-a"), bustActivity("bust-b")], 7);
  assert.equal(profile.evidence.activityCount, 3);
  assert.equal(profile.scoring.replayActivityCount, 1);
  assert.equal(profile.scoring.replayDistribution.status, "MEASURED");
  if (profile.scoring.replayDistribution.status === "MEASURED") {
    assert.equal(profile.scoring.replayDistribution.sampleSize, 102);
    assert.equal(profile.scoring.replayDistribution.confidence, "LOW",
      "activities with only busted visits must not inflate replay confidence");
  }
});
