import test from "node:test";
import assert from "node:assert/strict";
import { pickTarget, huntBlock, simulateBountyLeg, verdict } from "../shadow-bounty.ts";

test("the strongest Shadow carries the bounty; ties go to the longest-standing player", () => {
  assert.equal(pickTarget([{ playerId: 4, avg: 61 }, { playerId: 2, avg: 72.5 }, { playerId: 9, avg: 70 }])!.playerId, 2);
  assert.equal(pickTarget([{ playerId: 7, avg: 70 }, { playerId: 3, avg: 70 }])!.playerId, 3);
  assert.equal(pickTarget([{ playerId: 1, avg: NaN }]), null);
  assert.equal(pickTarget([]), null);
});

test("you can't hunt your own Shadow, or a bounty already claimed", () => {
  assert.equal(huntBlock(2, { targetId: 2, claimedBy: null }), "OWN_SHADOW");
  assert.equal(huntBlock(5, { targetId: 2, claimedBy: 7 }), "CLAIMED");
  assert.equal(huntBlock(5, { targetId: 2, claimedBy: null }), null);
});

test("a hunt is Ghost Run's race: the same seed gives the same leg, fewer darts wins", () => {
  const prof: any = { computedAvg: 75, thin: true, scoringDist: [], doubles: {}, trebles: {} };
  const a = simulateBountyLeg(prof, "bounty:2026-11-30:5:2026-12-04"), b = simulateBountyLeg(prof, "bounty:2026-11-30:5:2026-12-04");
  assert.deepEqual(a, b);
  assert.equal(verdict(a.darts - 1, a), "BEAT");
  assert.equal(verdict(a.darts, a), a.finished ? "TIED" : "BEAT");
});
