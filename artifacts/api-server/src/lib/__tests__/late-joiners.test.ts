import { test } from "node:test";
import assert from "node:assert/strict";
import { pointsFromLateJoiners } from "../late-joiners-calc.ts";

test("1v1: points won or lost against a late joiner come off the title race", () => {
  const late = new Set([9]);
  const adj = pointsFromLateJoiners(late, [
    { winnerId: 1, loserId: 9, stake: 10 },  // Graeme beat the late joiner: +10 doesn't count
    { winnerId: 9, loserId: 2, stake: 5 },   // Sean lost 5 to the late joiner: give it back
    { winnerId: 1, loserId: 2, stake: 7 },   // normal game: counts
  ], []);
  assert.equal(adj.get(1), 10);
  assert.equal(adj.get(2), -5);
  assert.equal(adj.has(9), false, "late joiners aren't in the title race at all");
});

test("team matches: only when a late joiner was on the other side", () => {
  const late = new Set([9]);
  const adj = pointsFromLateJoiners(late, [], [
    { matchId: 1, playerId: 1, team: "winner", pointsDelta: 4 },
    { matchId: 1, playerId: 9, team: "winner", pointsDelta: 4 },   // same side as Graeme: Graeme's points still count
    { matchId: 1, playerId: 2, team: "loser", pointsDelta: -4 },
    { matchId: 1, playerId: 3, team: "loser", pointsDelta: -4 },
  ]);
  assert.equal(adj.has(1), false);
  assert.equal(adj.get(2), -4);
  assert.equal(adj.get(3), -4);
});

test("no late joiners: nothing changes", () => {
  assert.equal(pointsFromLateJoiners(new Set(), [{ winnerId: 1, loserId: 2, stake: 5 }], []).size, 0);
});
