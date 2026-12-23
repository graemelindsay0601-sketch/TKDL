import { test } from "node:test";
import assert from "node:assert/strict";

// The awake-time rule from lib/db-awake.ts, checked on its own (that file needs the database to load).
const SUSPEND = 5 * 60_000;
function spells(queryTimes: number[]) {
  let start = 0, last = 0, ms = 0, wakes = 0;
  for (const t of queryTimes) { if (!last || t - last > SUSPEND) { if (last) ms += last + SUSPEND - start; start = t; wakes++; } last = t; }
  if (last) ms += last + SUSPEND - start;
  return { minutes: ms / 60_000, wakes };
}
const T0 = Date.UTC(2026, 11, 23, 9); // real times are never 0, which the rule reads as "no query yet"
const min = (m: number) => T0 + m * 60_000;

test("queries closer than 5 minutes keep one spell going; it ends 5 minutes after the last", () => {
  assert.deepEqual(spells([min(0), min(1), min(4), min(8)]), { minutes: 13, wakes: 1 });
});
test("a gap over 5 minutes means the database paused and woke again", () => {
  assert.deepEqual(spells([min(0), min(20)]), { minutes: 10, wakes: 2 });
});
test("the old every-minute jobs kept it awake the whole time", () => {
  const times = Array.from({ length: 60 }, (_, i) => min(i));
  assert.deepEqual(spells(times), { minutes: 64, wakes: 1 });
});
