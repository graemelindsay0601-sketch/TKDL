import { test } from "node:test";
import assert from "node:assert/strict";
import { statsJson } from "../tournament-stats-json.ts";

test("statsJson keeps small stats whole, drops legs before cutting, never cuts mid-text", () => {
  assert.equal(statsJson(null), null);
  const small = { summary: { kind: "x01", rows: [] }, legs: [{ leg: 1, w: 0, v: [[0, 180, 321, 3]] }] };
  assert.deepEqual(JSON.parse(statsJson(small)!), small);
  const big = { summary: { kind: "x01" }, legs: Array.from({ length: 5000 }, (_, i) => ({ leg: i, w: 0, v: [[0, 100, 401, 3], [1, 100, 401, 3]] })) };
  const out = JSON.parse(statsJson(big)!);
  assert.deepEqual(out, { summary: { kind: "x01" } });
});
