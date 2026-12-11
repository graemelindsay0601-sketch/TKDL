import { test } from "node:test";
import assert from "node:assert/strict";
import { getM501Config, nextTierRound, m501Pos, M501_BOSSES } from "../m501-ladder.ts";

test("tier bosses: round 4 after round 3 when switched on, otherwise the old ladder", () => {
  assert.deepEqual(nextTierRound(1, 3, true), { tier: 1, round: 4 });
  assert.deepEqual(nextTierRound(1, 4, true), { tier: 2, round: 1 });
  assert.deepEqual(nextTierRound(1, 3, false), { tier: 2, round: 1 });
  assert.deepEqual(nextTierRound(5, 4, true), { tier: 5, round: 4 });
  assert.deepEqual(nextTierRound(5, 3, false), { tier: 5, round: 3 });
  assert.ok(m501Pos(1, 4) < m501Pos(2, 1) && m501Pos(2, 1) > m501Pos(1, 3));
  const c = getM501Config(3, 4)!;
  assert.equal((c as any).boss.name, M501_BOSSES[2].name);
  assert.equal(c.legs, 7); assert.equal(c.legsNeeded, 4);
  assert.equal(getM501Config(2, 2)!.dartLimit, 45);
});

import { m501Points, isM501Modifier } from "../m501-ladder.ts";
test("Cup points: tier and round, bosses worth more, twists multiply", () => {
  assert.equal(m501Points(1, 1), 10);
  assert.equal(m501Points(3, 3), 40);
  assert.equal(m501Points(2, 4), 50);
  assert.equal(m501Points(1, 1, ["short"]), 13);
  assert.equal(m501Points(4, 2, ["short", "bigDoubles", "noT20"]), Math.round(45 * 1.25 * 1.25 * 1.5));
  assert.ok(isM501Modifier("noT20") && !isM501Modifier("cheat"));
});
