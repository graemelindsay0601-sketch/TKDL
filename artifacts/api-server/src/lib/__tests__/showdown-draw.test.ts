import { test } from "node:test";
import assert from "node:assert/strict";
import { drawFairTeams } from "../skill-rank.ts";

const seeded = (seed: number) => { let x = (seed * 2654435761) % 4294967296; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; };
const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const skill = new Map(ids.map((id, i) => [id, 30 + i * 5]));
const sum = (xs: number[]) => xs.reduce((t, id) => t + (skill.get(id) ?? 50), 0);

test("everyone is on exactly one team, sizes equal", () => {
  const t = drawFairTeams(ids, skill, { random: seeded(1) });
  assert.equal(t.a.length, 6); assert.equal(t.b.length, 6);
  assert.deepEqual([...t.a, ...t.b].sort((x, y) => x - y), ids);
});

test("odd numbers: one apart", () => {
  const t = drawFairTeams(ids.slice(0, 11), skill, { random: seeded(2) });
  assert.equal(Math.abs(t.a.length - t.b.length), 1);
});

test("teams stay even on skill", () => {
  for (let seed = 1; seed < 30; seed++) {
    const t = drawFairTeams(ids, skill, { random: seeded(seed) });
    const total = sum(ids);
    assert.ok(Math.abs(sum(t.a) - sum(t.b)) <= total * 0.03 + 1, `seed ${seed}`);
  }
});

test("random: different draws give different teams", () => {
  const keys = new Set<string>();
  for (let seed = 1; seed < 30; seed++) { const t = drawFairTeams(ids, skill, { random: seeded(seed) }); keys.add([...t.a].sort((x, y) => x - y).join(",") < [...t.b].sort((x, y) => x - y).join(",") ? [...t.a].sort((x, y) => x - y).join(",") : [...t.b].sort((x, y) => x - y).join(",")); }
  assert.ok(keys.size >= 5, `only ${keys.size} different splits`);
});

test("splits up last month's team-mates where it can", () => {
  const lastMonth = { a: [1, 2, 3, 4, 5, 6], b: [7, 8, 9, 10, 11, 12] };
  const flat = new Map(ids.map(id => [id, 50]));
  for (let seed = 1; seed < 10; seed++) {
    const t = drawFairTeams(ids, flat, { lastMonth, random: seeded(seed) });
    const together = t.a.filter(id => id <= 6).length;
    assert.ok(together >= 2 && together <= 4, `seed ${seed}: ${together} of last month's team A still together`);
  }
});

test("rerolls vary: no player pair is always together", () => {
  const lastMonth = { a: [1, 3, 5, 7, 9, 11], b: [2, 4, 6, 8, 10, 12] };
  const together = new Map<string, number>();
  const runs = 40;
  for (let seed = 1; seed <= runs; seed++) {
    const t = drawFairTeams(ids, skill, { lastMonth, random: seeded(seed * 7) });
    for (const team of [t.a, t.b]) for (const x of team) for (const y of team) if (x < y) together.set(`${x}-${y}`, (together.get(`${x}-${y}`) ?? 0) + 1);
  }
  const always = [...together.entries()].filter(([, n]) => n === runs);
  assert.equal(always.length, 0, `always together: ${always.map(([k]) => k).join(" ")}`);
});

test("a reroll never repeats the split just shown", () => {
  const first = drawFairTeams(ids, skill, { random: seeded(5) });
  for (let seed = 1; seed < 20; seed++) {
    const t = drawFairTeams(ids, skill, { avoid: first, random: seeded(seed) });
    const sameA = [...t.a].sort().join() === [...first.a].sort().join() || [...t.a].sort().join() === [...first.b].sort().join();
    assert.ok(!sameA, `seed ${seed}`);
  }
});

test("more than 20 players still works", () => {
  const big = Array.from({ length: 24 }, (_, i) => i + 1);
  const t = drawFairTeams(big, new Map(big.map(id => [id, 40 + (id % 7) * 5])), { random: seeded(3) });
  assert.equal(t.a.length + t.b.length, 24); assert.equal(t.a.length, 12);
});
