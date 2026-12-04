import test from "node:test";
import assert from "node:assert/strict";
import { sessionTrust } from "../../shadow/practice-x01-confirmation.ts";
import { allowedActions } from "../../shadow/practice-evidence-admin.ts";

const q = (excluded: boolean) => ({ status: "REPLAY_VALID", excluded, attribution: { selected: [7, 9] as [number, number], submittedByPlayerId: 7 } });

test("an admin exclusion takes a confirmed session to NONE for both players", () => {
  const both = [{ playerId: 7, response: "CONFIRMED" as const }, { playerId: 9, response: "CONFIRMED" as const }];
  assert.deepEqual(sessionTrust(q(false), both).slots.map(s => s.level), ["PARTICIPANT_CONFIRMED", "PARTICIPANT_CONFIRMED"]);
  const t = sessionTrust(q(true), both);
  assert.equal(t.excluded, true);
  assert.deepEqual(t.slots.map(s => s.level), ["NONE", "NONE"]);
});

test("restoring an exclusion gives back exactly the trust the answers earned", () => {
  const answers = [{ playerId: 9, response: "CONFIRMED" as const }];
  assert.deepEqual(sessionTrust(q(false), answers).slots.map(s => s.level), ["ACCOUNT_LINKED", "PARTICIPANT_CONFIRMED"]);
});

test("only a disputed session can be excluded or re-opened, and only an excluded one restored", () => {
  assert.deepEqual(allowedActions({ disputed: false, excluded: false }), []);
  assert.deepEqual(allowedActions({ disputed: true, excluded: false }), ["EXCLUDE", "REOPEN"]);
  assert.deepEqual(allowedActions({ disputed: true, excluded: true }), ["RESTORE"]);
  assert.deepEqual(allowedActions({ disputed: false, excluded: true }), ["RESTORE"]);
});
