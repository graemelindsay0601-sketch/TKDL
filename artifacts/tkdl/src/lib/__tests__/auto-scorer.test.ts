import { test } from "node:test";
import assert from "node:assert/strict";
import { toDart } from "../../features/autoscorer/feed.ts";

test("board readings become the scorer's darts", () => {
  assert.deepEqual(toDart(20, 3), { segment: 20, multiplier: 3, value: 60, label: "T20" });
  assert.deepEqual(toDart(16, 2), { segment: 16, multiplier: 2, value: 32, label: "D16" });
  assert.deepEqual(toDart(5, 1), { segment: 5, multiplier: 1, value: 5, label: "5" });
  assert.deepEqual(toDart(25, 2), { segment: 25, multiplier: 2, value: 50, label: "DB" });
  assert.deepEqual(toDart(25, 1), { segment: 25, multiplier: 1, value: 25, label: "Bull" });
  assert.equal(toDart(0, 0).label, "Miss");
  assert.equal(toDart(17, 0).label, "Miss"); // a bounce-out reads as 0
  assert.equal(toDart(21, 1).label, "Miss"); // nothing off the board scores
});
