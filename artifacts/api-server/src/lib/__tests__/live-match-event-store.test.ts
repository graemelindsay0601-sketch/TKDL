import test from "node:test";
import assert from "node:assert/strict";
import { LiveMatchVersionConflict } from "../../services/live-match-event-store.ts";

test("live event version conflict exposes the current snapshot version", () => {
  const error = new LiveMatchVersionConflict(7);
  assert.equal(error.name, "LiveMatchVersionConflict");
  assert.equal(error.currentVersion, 7);
});

test("live event version conflict is explicit and safe to surface as a reload response", () => {
  assert.throws(() => { throw new LiveMatchVersionConflict(2); }, /reload the latest snapshot/);
});
