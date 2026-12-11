import { test } from "node:test";
import assert from "node:assert/strict";
import { cricketShadowCheck, realMarks, seeded } from "../cricket-shadow-check.ts";
import { getBotConfig, type CricketProfile } from "../bot-engine.ts";

const prof: CricketProfile = { darts: 300, ready: true, pickedPct: 0,
  numbers: { n: 240, treble: 50, double: 20, single: 100, other: 20, miss: 50 }, bull: { n: 60, inner: 6, outer: 18, other: 6, miss: 30 } };

test("the check is repeatable and the Shadow's marks per dart stay close to the player's", () => {
  const a = cricketShadowCheck(prof, getBotConfig("club")), b = cricketShadowCheck(prof, getBotConfig("club"));
  assert.deepEqual(a, b, "same seed, same result");
  assert.equal(realMarks(prof).marksPerDartNumbers, 1.29);
  assert.ok(Math.abs(a.shadow.marksPerDartNumbers - a.real.marksPerDartNumbers) < 0.12, JSON.stringify(a));
  assert.ok(a.shadow.roundsToClose > 3 && a.shadow.roundsToClose < 30);
  assert.notEqual(seeded("x")(), seeded("y")());
});
