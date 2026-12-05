import { test } from "node:test";
import assert from "node:assert/strict";
import { readinessReport, ineligibleCopies, PROMOTION_CORPUS } from "../../shadow/promotion-readiness.ts";
import type { ActivitySnapshot, Observation, Participant } from "../../shadow/observation-types.ts";

const player: Participant = { key: "player:7", playerId: 7, slot: 0, provenance: "HUMAN" };
function snapshot(count: number, sourceId: string, namespace = "CAREER_LIVE"): ActivitySnapshot {
  const observations: Observation[] = Array.from({ length: count }, (_, ordinal) => ({
    participantKey: player.key, ordinal, unit: "DART",
    physicalHit: { segment: ordinal % 2 ? 19 : 20, multiplier: ordinal % 2 ? 1 : 3, value: ordinal % 2 ? 19 : 60 },
    effectiveValue: null, intendedTarget: null, setIndex: 0, legIndex: 0, roundIndex: null, visitNumber: Math.floor(ordinal / 3) + 1,
    dartNumber: ordinal % 3 + 1, phase: ordinal % 3 === 2 ? "VISIT_END" : "SCORED",
    preState: { opened: [true, true], turn: 0 }, postState: { opened: [true, true], turn: 0 }, occurredAt: null, quality: 4,
  }));
  return { schemaVersion: 1, namespace, sourceId, sourceRevision: 1, ownerPlayerId: 7, participants: [player], aliases: [], gameFamily: "X01",
    gameVariant: "CAREER_LIVE", rulesVersion: "TKDL_X01_LIVE_V1", config: {}, status: "COMPLETED", occurredAt: null,
    completedAt: `2026-11-0${sourceId.length % 9 + 1}T12:00:00Z`, verification: "SERVER_VALIDATED_SELF_REPORTED", observations };
}
const baseline: any = { computedAvg: 60, thin: true, scoringDist: [], doubleRates: {}, checkoutSegs: [16, 8], doubleHitPct: 0.3, primarySeg: 20, treblePct: 0.2, singlePct: 0.6 };
const ready = [snapshot(45, "a"), snapshot(45, "bb"), snapshot(45, "ccc")];

test("a player with enough clean evidence passes every automatic gate; CI and approval stay manual", () => {
  const r = readinessReport({ playerId: 7, snapshots: ready, withheldSourceIds: [], baselineProfile: baseline });
  const by = Object.fromEntries(r.gates.map(g => [g.key, g.status]));
  assert.deepEqual(by, { EVIDENCE: "PASS", DETERMINISTIC: "PASS", ELIGIBLE_ONLY: "PASS", CORRECTIONS: "PASS", EXCLUSIONS: "PASS",
    DENOMINATORS: "PASS", CORPUS: "PASS", CI: "MANUAL", APPROVAL: "MANUAL" });
  assert.equal(r.overall, "READY_FOR_REVIEW");
  assert.equal(r.corpus.length, PROMOTION_CORPUS.length);
  assert.equal(r.profile.dartCount, 135);
});

test("the report itself is repeatable", () => {
  const a = readinessReport({ playerId: 7, snapshots: ready, withheldSourceIds: [], baselineProfile: baseline });
  const b = readinessReport({ playerId: 7, snapshots: [...ready].reverse(), withheldSourceIds: [], baselineProfile: baseline });
  assert.deepEqual(a, b);
});

test("not enough evidence: not ready, and the corpus isn't run", () => {
  const r = readinessReport({ playerId: 7, snapshots: [snapshot(33, "a"), snapshot(33, "bb"), snapshot(33, "ccc")], withheldSourceIds: [], baselineProfile: baseline });
  assert.equal(r.gates.find(g => g.key === "EVIDENCE")!.status, "FAIL");
  assert.equal(r.gates.find(g => g.key === "CORPUS")!.status, "NOT_RUN");
  assert.equal(r.overall, "NOT_READY");
  assert.deepEqual(r.corpus, []);
});

test("a withheld Practice session that reaches the evidence fails the exclusions gate", () => {
  const leaked = snapshot(45, "practice-session/42", "PRACTICE_X01_CONFIRMED_EXPERIMENTAL");
  const r = readinessReport({ playerId: 7, snapshots: [...ready, leaked], withheldSourceIds: ["practice-session/42", "practice-session/43"], baselineProfile: baseline });
  const g = r.gates.find(x => x.key === "EXCLUSIONS")!;
  assert.equal(g.status, "FAIL"); assert.match(g.detail, /practice-session\/42/);
  assert.equal(r.overall, "NOT_READY");
});

test("never-count copies cover every non-human provenance, unverified, Cricket and superseded", () => {
  const c = ineligibleCopies(ready[0], 7);
  assert.equal(c.length, 8);
  assert.equal(new Set(c.map(x => x.sourceId)).size, 8);
  assert.ok(c.every(x => x.sourceId !== ready[0].sourceId));
  assert.equal(ready[0].participants[0].provenance, "HUMAN", "the original isn't touched");
});

test("with no games, the checks that need games say not run instead of passing", () => {
  const r = readinessReport({ playerId: 7, snapshots: [], withheldSourceIds: [], baselineProfile: baseline });
  const by = Object.fromEntries(r.gates.map(g => [g.key, g.status]));
  for (const k of ["DETERMINISTIC", "ELIGIBLE_ONLY", "CORRECTIONS", "CORPUS"]) assert.equal(by[k], "NOT_RUN", k);
  assert.equal(r.overall, "NOT_READY");
});
