import { test } from "node:test";
import assert from "node:assert/strict";
import { packRows, unpackRows } from "../../career/packed-rows-format.ts";

test("rows round-trip, nested JSON kept, missing and undefined become null", () => {
  const rows = [{ id: "a", n: 1, detail: { x: [1, 2] }, opt: undefined }, { id: "b", n: 2, extra: true }];
  const p = packRows(rows);
  assert.deepEqual(p.k, ["id", "n", "detail", "extra"]);
  assert.deepEqual(unpackRows(p), [{ id: "a", n: 1, detail: { x: [1, 2] }, extra: null }, { id: "b", n: 2, detail: null, extra: true }]);
  const many = Array.from({ length: 50 }, (_, i) => ({ participant_key: `npc-${i}`, position: i + 1, value_pence: 1000 * i, previous_position: null }));
  assert.ok(JSON.stringify(packRows(many)).length < JSON.stringify(many).length * 0.7);
  assert.deepEqual(packRows([]), { k: [], r: [] });
});
