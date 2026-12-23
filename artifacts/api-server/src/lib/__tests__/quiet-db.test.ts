import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIVE_MS, isActive, isBackgroundRequest, noteActivity, resetQuietState, skippedJobs, whenActive } from "../quiet-db.ts";
import { isPushDue, notePushDue, setPushDue } from "../push-due.ts";

test("jobs skip while nobody is using the app, and are remembered once by name", () => {
  resetQuietState();
  let runs = 0;
  const job = whenActive("tick", () => { runs++; });
  job(); job();
  assert.equal(runs, 0);
  assert.deepEqual(skippedJobs(), ["tick"]);
});

test("jobs run while the app is in use", () => {
  resetQuietState();
  noteActivity();
  let runs = 0;
  whenActive("tick", () => { runs++; })();
  assert.equal(runs, 1);
  assert.equal(isActive(), true);
  assert.equal(isActive(Date.now() + ACTIVE_MS + 1), false);
});

test("health checks, the wake-up page and the keep-awake ping don't count as use", () => {
  assert.equal(isBackgroundRequest("/api/healthz", "tkdl-keep-awake"), true);
  assert.equal(isBackgroundRequest("/api/healthz", "Mozilla/5.0"), true);
  assert.equal(isBackgroundRequest("/api/startup", "Mozilla/5.0"), true);
  assert.equal(isBackgroundRequest("/api/backup/auto", "curl/8.5"), true);
  assert.equal(isBackgroundRequest("/api/players", "curl/8.5.0"), true);
  assert.equal(isBackgroundRequest("/api/players", "Mozilla/5.0 (iPad)"), false);
  assert.equal(isBackgroundRequest("/api/healthzone", "Mozilla/5.0"), false);
});

test("the push job wakes the database only when something is due", () => {
  setPushDue(null);
  assert.equal(isPushDue(), false);
  notePushDue(Date.now() + 60_000);
  assert.equal(isPushDue(), false);
  notePushDue(Date.now() - 1);
  assert.equal(isPushDue(), true, "the earliest due time wins");
  setPushDue(null);
});
