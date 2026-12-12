import { test } from "node:test";
import assert from "node:assert/strict";
import { winningVisit, detectBigMoment } from "../story-detectors-filler.ts";

test("winning visit is the trailing checkout darts ending on a double", () => {
  const s = (seg: number, mult: number, phase = "scoring") => ({ seg, mult, val: seg * mult, phase });
  assert.deepEqual(winningVisit([s(20, 3), s(20, 3), s(20, 1), s(20, 3, "checkout"), s(17, 3, "checkout"), s(5, 2, "checkout")]),
    [{ seg: 20, mult: 3, val: 60 }, { seg: 17, mult: 3, val: 51 }, { seg: 5, mult: 2, val: 10 }]);
  assert.equal(winningVisit([s(20, 3), s(20, 1)]), null); // doesn't end on a double
  assert.deepEqual(winningVisit([s(20, 3), s(16, 2, "checkout")]), [{ seg: 16, mult: 2, val: 32 }]);
  assert.deepEqual(winningVisit([{ seg: 25, mult: 2, val: 50, phase: "checkout" }]), [{ seg: 25, mult: 2, val: 50 }]);
  const c = detectBigMoment({ matchId: 1, playerId: 2, opponentId: 3, momentKind: "BIG_FINISH", finish: 121, maximums: 0, darts: [] });
  assert.equal(c.storyType, "BIG_MOMENT"); assert.deepEqual(c.subjectKeys, ["singles:2", "singles:3"]);
});
