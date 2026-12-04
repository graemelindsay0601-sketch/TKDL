import test from "node:test";
import assert from "node:assert/strict";
import { roundRobin, revealTimes, standings, validScore } from "../shadow-mirror.ts";

test("every pair meets exactly once, nobody twice in a round", () => {
  for (const n of [2, 5, 6, 9]) {
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    const rounds = roundRobin(ids);
    const seen = new Set<string>();
    for (const r of rounds) {
      const inRound = r.flat();
      assert.equal(new Set(inRound).size, inRound.length, "nobody twice in a round");
      for (const [a, b] of r) { const k = [a, b].sort((x, y) => x - y).join(":"); assert.ok(!seen.has(k), `repeat ${k}`); seen.add(k); }
    }
    assert.equal(seen.size, (n * (n - 1)) / 2);
  }
  assert.deepEqual(roundRobin([7]), []);
});

test("rounds are revealed evenly through the rest of the month", () => {
  const from = new Date("2026-12-04T12:00:00Z"), to = new Date("2027-01-01T00:00:00Z");
  const t = revealTimes(3, from, to);
  assert.equal(t.length, 3);
  assert.ok(t[0] > from && t[2] < to && t[0] < t[1] && t[1] < t[2]);
});

test("the table: 2 points a win, then leg difference", () => {
  const s = standings([1, 2, 3], [{ a: 1, b: 2, legsA: 2, legsB: 0 }, { a: 2, b: 3, legsA: 2, legsB: 1 }, { a: 3, b: 1, legsA: 2, legsB: 1 }]);
  assert.deepEqual(s.map(x => [x.playerId, x.points, x.legsFor - x.legsAgainst]), [[1, 2, 1], [3, 2, 0], [2, 2, -1]]);
  assert.equal(s[0].played, 2);
});

test("only a finished best-of-three counts", () => {
  assert.ok(validScore(2, 1)); assert.ok(validScore(0, 2));
  assert.ok(!validScore(2, 2)); assert.ok(!validScore(1, 1)); assert.ok(!validScore(3, 0));
});
