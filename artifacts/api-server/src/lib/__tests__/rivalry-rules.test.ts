import test from "node:test";
import assert from "node:assert/strict";
import { rivalryOf, type PairFacts } from "../../shared/darts-rules/rivalry-rules.ts";

const mk = (results: ("a" | "b")[], daysSinceLast = 2): PairFacts => ({ aWins: results.filter(r => r === "a").length, bWins: results.filter(r => r === "b").length, results, daysSinceLast });
const alt = (n: number) => Array.from({ length: n }, (_, i) => (i % 2 ? "a" : "b") as "a" | "b");

test("needs 3 meetings", () => {
  assert.equal(rivalryOf(mk(["a", "b"])), null);
  assert.equal(rivalryOf(mk(["a", "b", "a"]))!.level, "sparring");
});

test("levels climb with meetings and closeness", () => {
  assert.equal(rivalryOf(mk(alt(6)))!.level, "rivals");
  assert.equal(rivalryOf(mk(alt(14)))!.level, "bitter");
  assert.equal(rivalryOf(mk(alt(30)))!.level, "arch");
  const oneSided = mk([...Array(27).fill("a"), "b", "b", "b"]);
  assert.equal(rivalryOf(oneSided)!.level, "sparring", "a 90% one-way record isn't a rivalry");
});

test("old rivalries cool down", () => {
  const hot = rivalryOf(mk(alt(30), 1))!, cold = rivalryOf(mk(alt(30), 90))!;
  assert.ok(hot.heat > cold.heat);
  assert.notEqual(cold.level, "arch");
});

test("streaks and lead changes", () => {
  const r = rivalryOf(mk(["b", "b", "b", "a", "a", "a", "b"]))!;
  assert.deepEqual(r.streak, { who: "b", length: 3 });
  assert.ok(r.leadChanges >= 1);
  assert.ok(rivalryOf(mk(alt(20)))!.leadChanges > rivalryOf(mk([...Array(10).fill("a"), ...Array(10).fill("b")]))!.leadChanges - 1);
});

test("heat stays 0-100", () => {
  for (const f of [mk(alt(200), 0), mk(["a", "a", "a"], 999)]) { const h = rivalryOf(f)!.heat; assert.ok(h >= 0 && h <= 100, String(h)); }
});
