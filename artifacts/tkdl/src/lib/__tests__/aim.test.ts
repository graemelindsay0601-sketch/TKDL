import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAim, aimLabel, autoAim } from "../aim.ts";

test("targets parse and print the same way", () => {
  for (const t of ["T20", "D16", "S5", "25", "DB"]) assert.equal(aimLabel(parseAim(t)!), t);
  assert.deepEqual(parseAim("5"), { seg: 5, mult: 1 });
  assert.equal(parseAim("T21"), null);
});

const R = { 141: "T20 T15 D18", 40: "D20", 50: "DB", 41: "S1 D20" };

test("auto aim: T20 when scoring, the route's next dart on a finish", () => {
  assert.equal(autoAim(501, true, R), "T20");
  assert.equal(autoAim(141, true, R), "T20");
  assert.equal(autoAim(40, true, R), "D20");
  assert.equal(autoAim(50, true, R), "DB");
  assert.equal(autoAim(41, true, R), "S1");
  assert.equal(autoAim(40, false, R), "T20");
});
