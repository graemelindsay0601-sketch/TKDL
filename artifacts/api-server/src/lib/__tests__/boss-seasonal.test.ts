import { test } from "node:test";
import assert from "node:assert/strict";
import { seasonalOn, SEASONAL_UNLOCKS } from "../../shared/darts-rules/boss-seasonal.ts";

test("seasonal boss windows", () => {
  assert.equal(seasonalOn("2026-11-30"), null);
  const a = seasonalOn("2026-12-01")!; assert.equal(a.boss.id, "krampus"); assert.equal(a.period, "krampus-2026"); assert.equal(a.endsOn, "2027-01-07");
  const b = seasonalOn("2027-01-06")!; assert.equal(b.period, "krampus-2026");
  assert.equal(seasonalOn("2027-01-07"), null);
  assert.equal(seasonalOn("2027-10-31")!.period, "jack-o-lantern-2027");
  assert.equal(seasonalOn("2027-02-14")!.boss.id, "cupid");
  assert.equal(seasonalOn("2027-02-15"), null);
  for (const x of SEASONAL_UNLOCKS) assert.match(x.id, /-bs-/);
});
