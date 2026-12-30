import test from "node:test";
import assert from "node:assert/strict";
import { championOf, sameTime } from "../season-leagues.ts";

const s = (id: number, startDate: string, endDate: string | null) => ({ id, name: `S${id}`, startDate, endDate, isActive: !endDate });
test("the same month in another league, not the one that ends the day it starts", () => {
  const doubles = [s(1, "2026-10-01", "2026-11-01"), s(2, "2026-11-01", "2026-12-01"), s(3, "2026-12-01", null)];
  assert.equal(sameTime(s(9, "2026-11-01", "2026-11-30"), doubles, "2026-12-30")?.id, 2);
  assert.equal(sameTime(s(9, "2026-12-01", null), doubles, "2026-12-30")?.id, 3);
  assert.equal(sameTime(s(9, "2026-12-01", null), doubles, "2026-12-01")?.id, 3, "even on the first day");
  assert.equal(sameTime(s(9, "2026-05-01", "2026-05-31"), doubles, "2026-12-30"), null, "Singles was running before Doubles was");
});
test("no champion for a team season that's still going, or that nobody played", () => {
  assert.equal(championOf({ championName: "A & B", isActive: false, totalMatches: 4 }, "doubles"), "A & B");
  assert.equal(championOf({ championName: "A & B", isActive: false, totalMatches: 0 }, "doubles"), null);
  assert.equal(championOf({ championName: "Sean", isActive: false, totalMatches: 0 }, "singles"), "Sean");
});
