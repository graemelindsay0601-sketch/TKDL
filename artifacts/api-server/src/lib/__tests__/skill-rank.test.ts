import { test } from "node:test";
import assert from "node:assert/strict";
import { balanceTeams, bradleyTerry, skillRanks, snakeTeam } from "../skill-rank.ts";

test("snake order goes A, B, B, A, A, B, B, A", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(n => snakeTeam(n, "a")).join(""), "abbaabba");
  assert.deepEqual([1, 2, 3, 4].map(n => snakeTeam(n, "b")).join(""), "baab");
});

test("beating strong players counts more than beating weak ones", () => {
  // 1 beats 2 lots; 2 beats 3 lots; 4 beats 3 the same number of times as 2 does, but never plays 1.
  const r = [];
  for (let i = 0; i < 6; i++) r.push({ winnerId: 1, loserId: 2, daysAgo: 5 }, { winnerId: 2, loserId: 3, daysAgo: 5 }, { winnerId: 4, loserId: 3, daysAgo: 5 });
  r.push({ winnerId: 2, loserId: 1, daysAgo: 5 }, { winnerId: 3, loserId: 4, daysAgo: 5 }, { winnerId: 3, loserId: 2, daysAgo: 5 });
  const { strength } = bradleyTerry([1, 2, 3, 4], r);
  assert.ok(strength.get(1)! > strength.get(2)!);
  assert.ok(strength.get(2)! > strength.get(3)!);
  assert.ok(Number.isFinite(strength.get(1)!));
});

test("order of results doesn't matter, unlike Elo", () => {
  const a = [{ winnerId: 1, loserId: 2, daysAgo: 1 }, { winnerId: 2, loserId: 1, daysAgo: 1 }, { winnerId: 1, loserId: 2, daysAgo: 1 }];
  const x = bradleyTerry([1, 2], a).strength.get(1);
  const y = bradleyTerry([1, 2], [...a].reverse()).strength.get(1);
  assert.equal(x!.toFixed(9), y!.toFixed(9));
});

test("one lucky win doesn't make a new player top", () => {
  const r = [];
  for (let i = 0; i < 20; i++) r.push({ winnerId: 1, loserId: 2, daysAgo: 10 + i });
  for (let i = 0; i < 4; i++) r.push({ winnerId: 2, loserId: 1, daysAgo: 10 + i });
  r.push({ winnerId: 3, loserId: 1, daysAgo: 1 });
  const rows = skillRanks({ playerIds: [1, 2, 3], results: r });
  assert.equal(rows[0].playerId, 1);
});

test("Player Card ratings count too", () => {
  const rows = skillRanks({ playerIds: [1, 2], results: [], cardOverall: new Map([[1, 80], [2, 55]]) });
  assert.equal(rows[0].playerId, 1);
  assert.ok(rows[0].score > 50 && rows[1].score < 50);
});

test("sharing out keeps team sizes even and skill close", () => {
  const skill = new Map([[1, 90], [2, 85], [3, 70], [4, 60], [5, 50], [6, 40], [7, 30], [8, 20]]);
  // Captains 1 and 8 picked nobody: the strong captain's team should get the weaker players overall.
  const { a, b } = balanceTeams([1], [8], [2, 3, 4, 5, 6, 7], skill);
  assert.equal(a.length, 4); assert.equal(b.length, 4);
  const sum = (xs: number[]) => xs.reduce((t, id) => t + skill.get(id)!, 0);
  assert.ok(Math.abs(sum(a) - sum(b)) <= 10, `${sum(a)} v ${sum(b)}`);
  assert.ok(a.includes(1) && b.includes(8));
});

test("odd numbers: one team has one extra", () => {
  const skill = new Map([[1, 50], [2, 50], [3, 50], [4, 50], [5, 50]]);
  const { a, b } = balanceTeams([1, 2], [3], [4, 5], skill);
  assert.ok(Math.abs(a.length - b.length) === 1);
  assert.equal(a.length + b.length, 5);
});
