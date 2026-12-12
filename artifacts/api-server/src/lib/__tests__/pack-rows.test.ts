import { test } from "node:test";
import assert from "node:assert/strict";
import { packRows, unpackRows } from "../../shared/darts-rules/pack.ts";

test("packRows round-trips and shares repeated sub-objects", () => {
  const venue = { key: "v1", city: "Glasgow" };
  const rows = [
    { id: "a", venue, n: 1, extra: null }, { id: "b", venue: { ...venue }, n: 2 },
    { id: "c", venue: { key: "v2", city: "Ayr" }, n: 3, extra: { x: [1, 2] } },
  ];
  const p = packRows(rows, ["venue", "extra"]);
  assert.equal(p.dict.venue.length, 2);
  assert.deepEqual(unpackRows(p), rows);
  assert.ok(JSON.stringify(p).length < JSON.stringify(rows).length + 60);
});
