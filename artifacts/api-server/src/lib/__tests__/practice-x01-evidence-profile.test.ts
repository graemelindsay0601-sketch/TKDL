import { test } from "node:test";
import assert from "node:assert/strict";
import { replayPracticeX01Candidate } from "../../shadow/practice-x01-candidate-replay.ts";
import { practiceSnapshotForPlayer, summarizeProfile, PRACTICE_EVIDENCE_NAMESPACE } from "../../shadow/practice-x01-evidence-profile.ts";
import { buildX01PlayerProfile } from "../../shadow/x01-player-profile.ts";

const S = (segment: number, multiplier = 1) => ({ segment, multiplier, value: segment * multiplier });
// 101 straight-in double-out, single leg. P1: T20 S1 S20 (81 → 20 left), P2: three misses, P1: D10.
const candidate = {
  schemaVersion: 1, capture: "ORDERED_SCORER_LOG", verification: "UNVERIFIED", firstThrower: 0,
  format: { startingScore: 101, inRule: "STRAIGHT", outRule: "DOUBLE", unit: "LEGS", bestOfLegs: 1 },
  darts: [S(20, 3), S(1), S(20), S(0), S(0), S(0), S(10, 2)],
};
const replay = replayPracticeX01Candidate(candidate);

test("only the confirmed player's own darts go into their snapshot", () => {
  const a = practiceSnapshotForPlayer(7, replay, 0, [1, 2], "2026-12-03T12:00:00.000Z");
  assert.equal(a.namespace, PRACTICE_EVIDENCE_NAMESPACE);
  assert.equal(a.ownerPlayerId, 1);
  assert.equal(a.observations.length, 4);
  assert.ok(a.observations.every(o => o.participantKey === "player:1"));
  const b = practiceSnapshotForPlayer(7, replay, 1, [1, 2], null);
  assert.equal(b.ownerPlayerId, 2);
  assert.deepEqual(b.observations.map(o => o.physicalHit?.segment), [0, 0, 0]);
});

test("the profile builder accepts the snapshot and keeps the checkout visit out of replay scoring", () => {
  const p = buildX01PlayerProfile([practiceSnapshotForPlayer(7, replay, 0, [1, 2], null)], 1);
  assert.equal(p.evidence.dartCount, 4);
  const s = summarizeProfile(p);
  assert.equal(s.replaySafeDarts, 3); // T20, S1, S20 — not the finishing D10 visit
  assert.equal(s.threeDartScoringAverage, 81);
  assert.equal(s.missRate, 0);
});

test("a player's profile ignores snapshots owned by someone else", () => {
  const p = buildX01PlayerProfile([practiceSnapshotForPlayer(7, replay, 1, [1, 2], null)], 1);
  assert.equal(p.evidence.dartCount, 0);
});

test("round-limit cork darts are left out", () => {
  // 1-round limit: both players score 3, then a cork decides it (P1 inner bull, P2 miss).
  const cork = replayPracticeX01Candidate({ ...candidate,
    format: { ...candidate.format, roundLimit: 1 },
    darts: [S(1), S(1), S(1), S(1), S(1), S(1), S(25, 2), S(0)] });
  assert.equal(cork.winner, 0);
  assert.equal(cork.darts.filter(d => d.visitNumber === null).length, 2);
  const snap = practiceSnapshotForPlayer(8, cork, 0, [1, 2], null);
  assert.equal(snap.observations.length, 3);
  assert.ok(snap.observations.every(o => o.physicalHit?.segment === 1));
});
