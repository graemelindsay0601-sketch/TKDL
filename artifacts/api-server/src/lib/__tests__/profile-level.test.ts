import test from "node:test";
import assert from "node:assert/strict";
import {
  levelState, xpForLevel, stepXp, XP_PER_PRESTIGE, MAX_LEVEL, MAX_PRESTIGE, levelUnlocks, LEVEL_REWARDS, PRESTIGE_REWARDS,
  xpBreakdown, ALL_LEVEL_REWARDS, LEVEL_EARNED_BY,
} from "../../shared/darts-rules/profile-level.ts";

test("level curve: steps grow, 50 is a long way off", () => {
  assert.equal(stepXp(1), 200);
  assert.equal(stepXp(2), 212);
  assert.equal(xpForLevel(1), 0);
  assert.equal(xpForLevel(2), 200);
  assert.equal(XP_PER_PRESTIGE, xpForLevel(50));
  assert.equal(XP_PER_PRESTIGE, 23912);
});

test("levelState: level, progress and prestige", () => {
  assert.deepEqual(levelState(0, 0), { xp: 0, prestige: 0, level: 1, into: 0, need: 200, canPrestige: false, maxed: false });
  const s = levelState(450, 0);
  assert.equal(s.level, 3); assert.equal(s.into, 38); assert.equal(s.need, 224);
  const top = levelState(XP_PER_PRESTIGE + 500, 0);
  assert.equal(top.level, MAX_LEVEL); assert.equal(top.need, 0); assert.equal(top.into, 500); assert.ok(top.canPrestige);
  // after a prestige the same XP counts from the start of the next run
  const p1 = levelState(XP_PER_PRESTIGE + 500, 1);
  assert.equal(p1.prestige, 1); assert.equal(p1.level, 3);
  const max = levelState(XP_PER_PRESTIGE * 11, MAX_PRESTIGE);
  assert.ok(max.maxed); assert.equal(max.canPrestige, false);
});

test("XP breakdown adds up every source", () => {
  const b = xpBreakdown({ league: 10, wins: 6, upsets: 1, practice: 4, daily: 2, achievements: 90, mastery: 225, team: 50 });
  assert.equal(b.total, 300 + 120 + 10 + 40 + 50 + 90 + 225 + 50);
});

test("rewards: level ladder, prestige ladder, all exclusive", () => {
  assert.deepEqual(levelUnlocks(1, 0), []);
  assert.deepEqual(levelUnlocks(5, 0), ["sticker-pl-on-the-board", "tag-pl-regular"]);
  assert.equal(levelUnlocks(50, 0).length, LEVEL_REWARDS.length);
  // a prestiged player keeps every level reward even back at level 1
  assert.equal(levelUnlocks(1, 1).length, LEVEL_REWARDS.length + 1);
  assert.equal(levelUnlocks(1, 10).length, LEVEL_REWARDS.length + PRESTIGE_REWARDS.length);
  for (const r of ALL_LEVEL_REWARDS) { assert.match(r.id, /-pl-/); assert.ok(LEVEL_EARNED_BY[r.id]); }
  assert.equal(new Set(ALL_LEVEL_REWARDS.map(r => r.id)).size, ALL_LEVEL_REWARDS.length);
});
