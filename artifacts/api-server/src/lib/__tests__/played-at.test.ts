import assert from "node:assert/strict";
import test from "node:test";
import { playedAtOf } from "../played-at.ts";
import { cleanThrows } from "../practice-session-view.ts";
const now = Date.UTC(2026, 11, 30, 12), H = 3600_000;
test("a late game keeps its date; anything unbelievable is just now", () => {
  assert.equal(playedAtOf(now - 5 * H, now)?.getTime(), now - 5 * H);
  for (const ms of [undefined, now, now - 5000, now + H, now - 15 * 24 * H, 1]) assert.equal(playedAtOf(ms, now), null);
});
test("party darts: good ones kept, malformed ones dropped", () => {
  assert.equal(cleanThrows([[0, [[20, 3], [0, 0]]], [7, [[25, 2]]]])?.length, 2);
  for (const bad of [null, [], [[16, [[20, 1]]]], [[0, []]], [[0, [[26, 1]]]], [[0, [[20, 4]]]], [[0, [[1, 1], [1, 1], [1, 1], [1, 1]]]], [["0", [[1, 1]]]]]) assert.equal(cleanThrows(bad), null);
});
