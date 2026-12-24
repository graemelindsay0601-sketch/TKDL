import { test } from "node:test";
import assert from "node:assert/strict";
import { engineTable } from "../autoscore-table.ts";

const d = (segment: number, multiplier: number) => ({ segment, multiplier });
const g = (engine: string, segment: number, multiplier: number) => ({ engine, segment, multiplier, label: "", confidence: 1 });
test("engine table: right, right number wrong ring, missed, by angle; best first", () => {
  const t = engineTable([
    { confirmed: d(20, 3), guesses: [g("a", 20, 3), g("b", 20, 1)], angle: 40 },
    { confirmed: d(0, 1), guesses: [g("a", 0, 3), g("b", 5, 1)], angle: 40 },
    { confirmed: d(25, 2), guesses: [g("b", 25, 2)], angle: 10 },
  ]);
  assert.deepEqual(t.map(x => x.engine), ["a", "b"]);
  const a = t[0], b = t[1];
  assert.equal(a.darts, 3); assert.equal(a.right, 2); assert.equal(a.missed, 1);
  assert.equal(b.right, 1); assert.equal(b.numberRight, 2);
  assert.deepEqual(a.byAngle["25–50°"], { darts: 2, right: 2 });
  assert.deepEqual(b.byAngle["under 25°"], { darts: 1, right: 1 });
});
