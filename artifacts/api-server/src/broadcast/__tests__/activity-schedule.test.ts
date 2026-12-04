import { test } from "node:test";
import assert from "node:assert/strict";
import { decideActivityEdition } from "../activity-schedule.ts";

const cfg = { quietMinutes: 20, maxWaitMinutes: 90 };
const at = (hhmm: string) => new Date(`2026-12-04T${hhmm}:00Z`);

test("no new results: no new show", () => {
  const d = decideActivityEdition(at("12:00"), [], cfg);
  assert.equal(d.due, false); assert.equal(d.reason, "NO_NEW_RESULTS");
});

test("waits while a break is still going, then goes 20 minutes after the last result", () => {
  const played = [at("10:05"), at("10:12")];
  const early = decideActivityEdition(at("10:25"), played, cfg);
  assert.equal(early.due, false); assert.equal(early.reason, "STILL_PLAYING");
  assert.deepEqual(early.due === false && early.dueAt, at("10:32"));
  const d = decideActivityEdition(at("10:32"), played, cfg);
  assert.equal(d.due, true); assert.equal(d.due && d.reason, "QUIET"); assert.equal(d.unaired, 2);
});

test("matches that keep coming still get a show 90 minutes after the first one", () => {
  const played = [at("09:00"), at("09:15"), at("09:40"), at("10:05"), at("10:25")];
  const d = decideActivityEdition(at("10:30"), played, cfg);
  assert.equal(d.due, true); assert.equal(d.due && d.reason, "MAX_WAIT");
});

test("the slot key follows the newest result, so a skipped attempt is retried after the next match", () => {
  const a = decideActivityEdition(at("11:00"), [at("10:05")], cfg);
  const b = decideActivityEdition(at("11:30"), [at("10:05"), at("11:05")], cfg);
  assert.ok(a.due && b.due);
  assert.notEqual(a.due && a.slotKey, b.due && b.slotKey);
  assert.equal(a.due && a.slotKey, "2026-12-04:activity:2026-12-04T10:05:00Z");
});

test("a result stamped in the future can't hold the show back: the 90-minute cap still applies", () => {
  const played = [at("11:30"), new Date("2027-01-01T00:00:00Z")];
  // the skewed result always looks like it just finished, so it's never "quiet"...
  assert.equal(decideActivityEdition(at("12:30"), played, cfg).due, false);
  // ...but 90 minutes after the first unaired result the show is made anyway
  const d = decideActivityEdition(at("13:00"), played, cfg);
  assert.equal(d.due, true); assert.equal(d.due && d.reason, "MAX_WAIT");
});
