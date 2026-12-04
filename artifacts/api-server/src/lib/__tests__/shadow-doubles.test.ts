import test from "node:test";
import assert from "node:assert/strict";
import { checkDoublesResult } from "../shadow-doubles.ts";

const ok = new Set([2, 3, 4, 5]);
test("a finished doubles result is kept", () => {
  assert.equal(checkDoublesResult(1, { partnerId: 2, opponentIds: [3, 4], bestOf: 3, legsFor: 2, legsAgainst: 1 }, ok), null);
  assert.equal(checkDoublesResult(1, { partnerId: 2, opponentIds: [3, 4], bestOf: 1, legsFor: 0, legsAgainst: 1 }, ok), null);
});
test("four different players, all with a playable Shadow", () => {
  assert.equal(checkDoublesResult(1, { partnerId: 2, opponentIds: [2, 4], bestOf: 3, legsFor: 2, legsAgainst: 0 }, ok), "Four different players");
  assert.equal(checkDoublesResult(1, { partnerId: 1, opponentIds: [3, 4], bestOf: 3, legsFor: 2, legsAgainst: 0 }, ok), "Four different players");
  assert.equal(checkDoublesResult(1, { partnerId: 2, opponentIds: [3, 9], bestOf: 3, legsFor: 2, legsAgainst: 0 }, ok), "One of those Shadows isn't available");
});
test("the score has to be a finished match of that length", () => {
  assert.equal(checkDoublesResult(1, { partnerId: 2, opponentIds: [3, 4], bestOf: 3, legsFor: 2, legsAgainst: 2 }, ok), "That score doesn't add up");
  assert.equal(checkDoublesResult(1, { partnerId: 2, opponentIds: [3, 4], bestOf: 5, legsFor: 2, legsAgainst: 1 }, ok), "That score doesn't add up");
  assert.equal(checkDoublesResult(1, { partnerId: 2, opponentIds: [3, 4], bestOf: 7, legsFor: 4, legsAgainst: 1 }, ok), "Best of 1, 3 or 5 legs");
});
