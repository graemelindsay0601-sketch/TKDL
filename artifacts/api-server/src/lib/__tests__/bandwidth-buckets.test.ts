import { test } from "node:test";
import assert from "node:assert/strict";
import { routeBucket } from "../bandwidth-buckets.ts";

test("paths are grouped so ids and file hashes don't split them", () => {
  assert.equal(routeBucket("/api/career/saves/b76f36ab-76da-44e9-bc66-a0323659cd97/calendar?scope=WORLD"), "/api/career/saves/:id/calendar");
  assert.equal(routeBucket("/api/players/12/stats"), "/api/players/:id/stats");
  assert.equal(routeBucket("/api/matches", "POST"), "POST /api/matches");
  assert.equal(routeBucket("/assets/index-DIpaAsT8.js"), "[app code] /assets/*.js");
  assert.equal(routeBucket("/achievements-v2/gold.png"), "[images] /achievements-v2");
  assert.equal(routeBucket("/career/abc/calendar"), "[pages] index.html");
});
