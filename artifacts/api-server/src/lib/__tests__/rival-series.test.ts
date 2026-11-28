import test from "node:test";
import assert from "node:assert/strict";
import { seriesOutcome, rivalRewardsFor, SERIES_TARGET } from "../../shared/darts-rules/rival-series.ts";

test("first to the target takes the series", () => {
  assert.deepEqual(seriesOutcome({ challengerWins: SERIES_TARGET, rivalWins: 1 }, false), { done: true, winner: "challenger" });
  assert.deepEqual(seriesOutcome({ challengerWins: 0, rivalWins: SERIES_TARGET }, false), { done: true, winner: "rival" });
  assert.deepEqual(seriesOutcome({ challengerWins: 1, rivalWins: 1 }, false), { done: false, winner: null });
});

test("season end settles on the lead, level is a draw", () => {
  assert.deepEqual(seriesOutcome({ challengerWins: 1, rivalWins: 0 }, true), { done: true, winner: "challenger" });
  assert.deepEqual(seriesOutcome({ challengerWins: 1, rivalWins: 1 }, true), { done: true, winner: null });
  assert.deepEqual(seriesOutcome({ challengerWins: 0, rivalWins: 0 }, true), { done: true, winner: null });
});

test("rewards by series won", () => {
  assert.deepEqual(rivalRewardsFor(0), []);
  assert.deepEqual(rivalRewardsFor(1), ["tag-rv-rival-slayer"]);
  assert.deepEqual(rivalRewardsFor(3), ["tag-rv-rival-slayer", "frame-rv-grudge"]);
});
