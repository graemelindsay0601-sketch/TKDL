import test from "node:test";
import assert from "node:assert/strict";
import { sessionTrust } from "../../shadow/practice-x01-confirmation.ts";

const q = (status: string, submittedBy: number | null) => ({ status, attribution: { selected: [7, 9] as [number, number], submittedByPlayerId: submittedBy } });

test("replay-valid but signed out: both players stay at level 1", () => {
  const t = sessionTrust(q("REPLAY_VALID", null), []);
  assert.deepEqual(t.slots.map(s => s.level), ["REPLAY_VALID", "REPLAY_VALID"]);
  assert.equal(t.disputed, false);
});

test("the submitter's own slot is account-linked; the opponent is not", () => {
  const t = sessionTrust(q("REPLAY_VALID", 7), []);
  assert.deepEqual(t.slots.map(s => s.level), ["ACCOUNT_LINKED", "REPLAY_VALID"]);
});

test("each player confirming lifts only their own slot", () => {
  const t = sessionTrust(q("REPLAY_VALID", 7), [{ playerId: 9, response: "CONFIRMED" }]);
  assert.deepEqual(t.slots.map(s => s.level), ["ACCOUNT_LINKED", "PARTICIPANT_CONFIRMED"]);
  const both = sessionTrust(q("REPLAY_VALID", 7), [{ playerId: 9, response: "CONFIRMED" }, { playerId: 7, response: "CONFIRMED" }]);
  assert.deepEqual(both.slots.map(s => s.level), ["PARTICIPANT_CONFIRMED", "PARTICIPANT_CONFIRMED"]);
});

test("a dispute from either player drops the whole session to NONE", () => {
  const t = sessionTrust(q("REPLAY_VALID", 7), [{ playerId: 7, response: "CONFIRMED" }, { playerId: 9, response: "DISPUTED" }]);
  assert.equal(t.disputed, true);
  assert.deepEqual(t.disputedBy, [9]);
  assert.deepEqual(t.slots.map(s => s.level), ["NONE", "NONE"]);
});

test("responses from anyone else are ignored, and rejected sessions never gain trust", () => {
  const t = sessionTrust(q("REPLAY_VALID", null), [{ playerId: 99, response: "DISPUTED" }, { playerId: 98, response: "CONFIRMED" }]);
  assert.equal(t.disputed, false);
  assert.deepEqual(t.slots.map(s => s.level), ["REPLAY_VALID", "REPLAY_VALID"]);
  const r = sessionTrust(q("REJECTED", 7), [{ playerId: 7, response: "CONFIRMED" }]);
  assert.deepEqual(r.slots.map(s => s.level), ["NONE", "NONE"]);
});
