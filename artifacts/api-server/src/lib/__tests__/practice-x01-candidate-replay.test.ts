import { test } from "node:test";
import assert from "node:assert/strict";
import { replayPracticeX01Candidate } from "../../shadow/practice-x01-candidate-replay.ts";

const candidate = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  capture: "ORDERED_SCORER_LOG",
  verification: "UNVERIFIED",
  firstThrower: 0,
  format: {
    startingScore: 2, inRule: "STRAIGHT", outRule: "DOUBLE",
    unit: "LEGS", bestOfLegs: 1,
  },
  darts: [{ segment: 1, multiplier: 2, value: 2 }],
  ...overrides,
});

test("canonical replay accepts a legal completed X01 match and derives the winner", () => {
  const result = replayPracticeX01Candidate(candidate());
  assert.equal(result.winner, 0);
  assert.equal(result.finalState.complete, true);
  assert.equal(result.darts.length, 1);
  assert.equal(result.darts[0].thrower, 0);
  assert.equal(result.darts[0].outcome, "MATCH_WON");
  assert.deepEqual(result.darts[0].preState.scores, [2, 2]);
  assert.deepEqual(result.darts[0].postState.scores, [0, 2]);
});

test("candidate cannot assert its own verification or add unrecognised fields", () => {
  assert.throws(() => replayPracticeX01Candidate(candidate({ verification: "SERVER_VALIDATED_SELF_REPORTED" })));
  assert.throws(() => replayPracticeX01Candidate(candidate({ forgedPlayerId: 7 })));
});

test("malformed dart values and impossible X01 rules are rejected", () => {
  assert.throws(() => replayPracticeX01Candidate(candidate({
    darts: [{ segment: 20, multiplier: 3, value: 61 }],
  })));
  assert.throws(() => replayPracticeX01Candidate(candidate({
    format: { startingScore: 1, inRule: "STRAIGHT", outRule: "DOUBLE", unit: "LEGS", bestOfLegs: 1 },
  })));
});

test("a legal but unfinished stream is not promoted as a completed Practice match", () => {
  assert.throws(() => replayPracticeX01Candidate(candidate({
    format: { startingScore: 501, inRule: "STRAIGHT", outRule: "DOUBLE", unit: "LEGS", bestOfLegs: 1 },
    darts: [{ segment: 20, multiplier: 3, value: 60 }],
  })), /complete match/);
});

test("canonical replay rejects darts after the match has already finished", () => {
  assert.throws(() => replayPracticeX01Candidate(candidate({
    darts: [
      { segment: 1, multiplier: 2, value: 2 },
      { segment: 0, multiplier: 1, value: 0 },
    ],
  })), /already complete/);
});


test("replay derives bust rollback and hands the next visit to the other thrower", () => {
  const result = replayPracticeX01Candidate(candidate({
    format: { startingScore: 40, inRule: "STRAIGHT", outRule: "DOUBLE", unit: "LEGS", bestOfLegs: 1 },
    darts: [
      { segment: 20, multiplier: 1, value: 20 },
      { segment: 20, multiplier: 1, value: 20 },
      { segment: 1, multiplier: 2, value: 2 },
      { segment: 0, multiplier: 1, value: 0 },
      { segment: 0, multiplier: 1, value: 0 },
      { segment: 20, multiplier: 2, value: 40 },
    ],
  }));
  assert.equal(result.darts[1].outcome, "BUST");
  assert.deepEqual(result.darts[1].postState.scores, [40, 40]);
  assert.equal(result.darts[2].thrower, 1);
  assert.equal(result.darts[5].thrower, 0);
  assert.equal(result.winner, 0);
});

test("replay derives double-in opening and a double-in checkout", () => {
  const result = replayPracticeX01Candidate(candidate({
    format: { startingScore: 2, inRule: "DOUBLE", outRule: "DOUBLE", unit: "LEGS", bestOfLegs: 1 },
    darts: [{ segment: 1, multiplier: 2, value: 2 }],
  }));
  assert.equal(result.darts[0].outcome, "MATCH_WON");
  assert.deepEqual(result.darts[0].postState.opened, [true, false]);
  assert.equal(result.winner, 0);
});

test("replay derives alternating set starters and the match winner", () => {
  const result = replayPracticeX01Candidate(candidate({
    format: { startingScore: 2, inRule: "STRAIGHT", outRule: "DOUBLE", unit: "SETS", bestOfSets: 3, bestOfLegsPerSet: 1 },
    darts: [
      { segment: 1, multiplier: 2, value: 2 },
      { segment: 1, multiplier: 2, value: 2 },
      { segment: 1, multiplier: 2, value: 2 },
    ],
  }));
  assert.deepEqual(result.darts.map(d => d.thrower), [0, 1, 0]);
  assert.deepEqual(result.finalState.sets, [2, 1]);
  assert.equal(result.winner, 0);
  assert.equal(result.finalState.complete, true);
});
