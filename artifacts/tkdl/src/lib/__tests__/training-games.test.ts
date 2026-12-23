import test from "node:test";
import assert from "node:assert/strict";
import { replayTraining, nextThrower, twoThirdsTargets, matchplayTargets, scoreText, shadowLog } from "../training-games.ts";

const d = (segment: number, multiplier: 1 | 2 | 3 = 1) => ({ segment, multiplier, value: segment === 25 ? (multiplier === 2 ? 50 : 25) : segment * multiplier, label: "" });
const miss = () => ({ segment: 0, multiplier: 1 as const, value: 0, label: "Miss" });

test("Two Thirds: two hits pass (round ends early), one hit costs a life, three lives", () => {
  const seed = 7, t = twoThirdsTargets(seed);
  assert.equal(t.length, 21); assert.equal(new Set(t).size, 21);
  let s = replayTraining("two_thirds", [d(t[0], 2), d(t[0], 2)], seed);
  assert.equal(s.score, 1); assert.equal(s.rounds.length, 1); assert.equal(s.lives, 3);
  assert.equal(s.target, t[1] === 25 ? "Bull" : `D${t[1]}`);
  s = replayTraining("two_thirds", [d(t[0], 2), d(t[0], 2), d(t[1], 2), miss(), miss()], seed);
  assert.equal(s.score, 1); assert.equal(s.lives, 2);
  const nine = Array.from({ length: 9 }, miss);
  s = replayTraining("two_thirds", nine, seed);
  assert.equal(s.done, true); assert.equal(s.lives, 0); assert.equal(s.score, 0);
  // Misses alone never end a round early (the "Next player" button fills a visit with misses).
  s = replayTraining("two_thirds", [miss(), miss()], seed);
  assert.equal(s.rounds.length, 0); assert.equal(s.roundDarts.length, 2);
});

test("Big Fish: bull doubles the first two darts, 25 adds half, T20 T20 Bull is 240", () => {
  let s = replayTraining("big_fish", [d(20, 3), d(20, 3), d(25, 2)], 1);
  assert.equal(s.score, 240); assert.equal(s.rounds[0].note, "BIG_FISH");
  s = replayTraining("big_fish", [d(20, 3), d(20, 1), d(25, 1)], 1);
  assert.equal(s.score, 120);
  s = replayTraining("big_fish", [d(20, 3), d(5), d(1)], 1);
  assert.equal(s.score, 65);
  const all = Array.from({ length: 30 }, () => d(20));
  s = replayTraining("big_fish", all, 1);
  assert.equal(s.done, true); assert.equal(s.score, 400);
});

test("Doubles Lock: D20 by the single and D10, a bust fails it, then D19", () => {
  let s = replayTraining("doubles_lock", [d(20), d(10, 2)], 1);
  assert.equal(s.score, 1); assert.equal(s.target, "D19"); assert.equal(s.remaining, 38);
  s = replayTraining("doubles_lock", [d(20), d(20)], 1); // 40 - 20 - 20 = 0 on a single: bust
  assert.equal(s.score, 0); assert.equal(s.rounds[0].note, "MISSED"); assert.equal(s.target, "D19");
  s = replayTraining("doubles_lock", [miss(), miss(), miss()], 1);
  assert.equal(s.rounds.length, 1); assert.equal(s.score, 0);
  s = replayTraining("doubles_lock", Array.from({ length: 63 }, miss), 1);
  assert.equal(s.done, true); assert.equal(s.rounds.length, 21);
});

test("Catch 40: 3 points in 2 darts, 2 in 3, 1 in the second visit, bust ends the visit", () => {
  let s = replayTraining("catch_40", [d(11, 3), d(14, 2)], 1); // 61 = T11 D14
  assert.equal(s.score, 3); assert.equal(s.target, "62");
  s = replayTraining("catch_40", [d(1), d(20), d(20, 2)], 1);
  assert.equal(s.score, 2);
  s = replayTraining("catch_40", [d(20, 3)], 1); // 61 - T20 leaves 1: bust, visit 1 over, back to 61
  assert.equal(s.rounds.length, 0); assert.equal(s.remaining, 61); assert.equal(s.visit, 2); assert.equal(s.visitDarts.length, 0);
  s = replayTraining("catch_40", [d(1), miss(), miss(), d(20), d(20, 2)], 1);
  assert.equal(s.score, 1);
  s = replayTraining("catch_40", Array.from({ length: 6 }, miss), 1);
  assert.equal(s.rounds.length, 1); assert.equal(s.score, 0); assert.equal(s.target, "62");
});

test("121: a finish moves up one, a miss stays on the same number", () => {
  let s = replayTraining("nine_dart_121", [d(20, 3), d(11, 3), d(14, 2)], 1);
  assert.equal(s.score, 1); assert.equal(s.target, "122"); assert.equal(s.best, 121);
  s = replayTraining("nine_dart_121", Array.from({ length: 9 }, miss), 1);
  assert.equal(s.score, 0); assert.equal(s.target, "121"); assert.equal(s.rounds.length, 1);
  assert.match(scoreText("nine_dart_121", replayTraining("nine_dart_121", [d(20, 3), d(11, 3), d(14, 2)], 1)), /1 finish \(best 121\)/);
});

test("Matchplay Checkouts: same seeded finishes, 2 then 1 point", () => {
  const t = matchplayTargets(42);
  assert.deepEqual(t, matchplayTargets(42));
  assert.ok(t.every(x => x >= 61 && x <= 120));
  const s = replayTraining("matchplay_checkouts", [...Array.from({ length: 6 }, miss)], 42);
  assert.equal(s.rounds.length, 1); assert.equal(s.score, 0);
});

test("turns: fewest rounds first, done players skipped", () => {
  const a = replayTraining("big_fish", [d(20), d(20), d(20)], 1), b = replayTraining("big_fish", [], 1);
  assert.equal(nextThrower([a, b]), 1);
  assert.equal(nextThrower([b, b]), 0);
  const done = replayTraining("big_fish", Array.from({ length: 30 }, miss), 1);
  assert.equal(nextThrower([done, done]), -1);
  assert.equal(nextThrower([done, a]), 1);
});

test("shadow log tags what Two Thirds and Big Fish aimed at", () => {
  const t = twoThirdsTargets(3);
  const log = shadowLog("two_thirds", replayTraining("two_thirds", [d(t[0], 2), d(t[0], 2)], 3));
  assert.equal(log.length, 2); assert.equal(log[0].aim, t[0] === 25 ? "DB" : `D${t[0]}`);
  const bf = shadowLog("big_fish", replayTraining("big_fish", [d(20, 3), d(20, 3), d(25, 2)], 1));
  assert.deepEqual(bf.map(x => x.aim), ["T20", "T20", "DB"]);
});
