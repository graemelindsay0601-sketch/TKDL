import { test } from "node:test";
import assert from "node:assert/strict";
import { assessPracticeX01Session, type PracticeSessionRow } from "../../shadow/practice-x01-quarantine.ts";

// A 2-start, double-out, best of 3 legs. P1 starts leg 1 and wins it with D1; P2 starts leg 2 and
// wins with D1; P1 starts leg 3: P1 busts (S2), P2 misses, P1 hits D1.
const candidate = {
  schemaVersion: 1, capture: "ORDERED_SCORER_LOG", verification: "UNVERIFIED", firstThrower: 0,
  format: { startingScore: 2, inRule: "STRAIGHT", outRule: "DOUBLE", unit: "LEGS", bestOfLegs: 3 },
  darts: [
    { segment: 1, multiplier: 2, value: 2 },
    { segment: 1, multiplier: 2, value: 2 },
    { segment: 2, multiplier: 1, value: 2 },
    { segment: 0, multiplier: 1, value: 0 }, { segment: 0, multiplier: 1, value: 0 }, { segment: 0, multiplier: 1, value: 0 },
    { segment: 1, multiplier: 2, value: 2 },
  ],
};
const row = (o: Partial<PracticeSessionRow> = {}): PracticeSessionRow => ({
  id: 41, player1Id: 1, player2Id: 2, gameTypeKey: "501_double_out", winnerIdx: 0, p1Darts: 3, p2Darts: 4,
  sessionData: { x01EvidenceCandidate: candidate, x01EvidenceSubmission: { accountPlayerId: 1, receivedAt: "2026-12-03T12:00:00Z" } }, ...o,
});

test("a legal match whose winner matches the saved session is REPLAY_VALID (trust level 1 only)", () => {
  const a = assessPracticeX01Session(row());
  assert.equal(a.status, "REPLAY_VALID"); assert.equal(a.trustLevel, "REPLAY_VALID"); assert.equal(a.reason, null);
  assert.deepEqual(a.summary?.darts, [3, 4]);
  assert.deepEqual(a.summary && "legs" in a.summary ? a.summary.legs : null, [2, 1]);
  assert.equal(a.summary?.winner, 0);
  assert.equal(a.attribution.method, "CLIENT_SELECTED");
  assert.equal(a.attribution.submitterIsParticipant, true);
  assert.deepEqual(a.warnings, []);
  assert.match(a.candidateHash ?? "", /^[0-9a-f]{64}$/);
});

test("the hash ignores key order, so a jsonb round trip doesn't look like a new candidate", () => {
  const reordered = { darts: candidate.darts, format: candidate.format, firstThrower: 0, verification: "UNVERIFIED", capture: "ORDERED_SCORER_LOG", schemaVersion: 1 };
  assert.equal(assessPracticeX01Session(row({ sessionData: { x01EvidenceCandidate: reordered } })).candidateHash, assessPracticeX01Session(row()).candidateHash);
});

test("winner disagreement with the saved session rejects the candidate", () => {
  const a = assessPracticeX01Session(row({ winnerIdx: 1 }));
  assert.equal(a.status, "REJECTED"); assert.equal(a.reason, "WINNER_MISMATCH"); assert.equal(a.trustLevel, "NONE");
  assert.equal(assessPracticeX01Session(row({ winnerIdx: null })).reason, "WINNER_MISSING");
});

test("bot matches, missing players and the same player twice are rejected before replay", () => {
  assert.equal(assessPracticeX01Session(row({ player2Id: null })).reason, "NOT_TWO_HUMAN_PLAYERS");
  assert.equal(assessPracticeX01Session(row({ player1Id: null })).reason, "NOT_TWO_HUMAN_PLAYERS");
  assert.equal(assessPracticeX01Session(row({ player2Id: 1 })).reason, "SAME_PLAYER_TWICE");
  assert.equal(assessPracticeX01Session(row({ sessionData: {} })).reason, "NO_CANDIDATE");
});

test("an illegal or unfinished stream is rejected with the replay's reason", () => {
  const a = assessPracticeX01Session(row({ sessionData: { x01EvidenceCandidate: { ...candidate, darts: candidate.darts.slice(0, 2) } } }));
  assert.equal(a.status, "REJECTED"); assert.equal(a.reason, "REPLAY_FAILED"); assert.match(a.detail ?? "", /complete match/);
  assert.equal(assessPracticeX01Session(row({ sessionData: { x01EvidenceCandidate: { ...candidate, verification: "BOARD_VERIFIED" } } })).reason, "REPLAY_FAILED");
});

test("summary disagreements are kept as warnings, and an unlinked submission is flagged, not promoted", () => {
  const a = assessPracticeX01Session(row({ p1Darts: 9, sessionData: { x01EvidenceCandidate: candidate } }));
  assert.equal(a.status, "REPLAY_VALID");
  assert.deepEqual(a.warnings, ["P1 darts: saved 9, replay 3", "Not submitted from either player's account"]);
  assert.equal(a.attribution.submittedByPlayerId, null);
  const other = assessPracticeX01Session(row({ sessionData: { x01EvidenceCandidate: candidate, x01EvidenceSubmission: { accountPlayerId: 7 } } }));
  assert.equal(other.attribution.submitterIsParticipant, false);
});
