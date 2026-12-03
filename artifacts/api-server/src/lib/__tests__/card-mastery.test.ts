import test from "node:test";
import assert from "node:assert/strict";
import { masteryUnlocks, MASTERY_REWARDS, finishId } from "../../shared/darts-rules/card-mastery.ts";
import { unlockedThemes, PROFILE_THEMES } from "../../shared/darts-rules/profile-themes.ts";

test("card mastery: finishes stack up to the peak band; deck rewards need all four", () => {
  assert.deepEqual(masteryUnlocks({ "501": 59 }), []);
  assert.deepEqual(masteryUnlocks({ "501": 72 }), [finishId("501", "silver"), finishId("501", "gold")]);
  const gold = masteryUnlocks({ "501": 70, "301": 71, CRICKET: 75, ATW: 70 });
  assert.ok(gold.includes("frame-cm-full-deck")); assert.ok(!gold.includes("banner-cm-elite-deck"));
  assert.ok(masteryUnlocks({ "501": 80, "301": 81, CRICKET: 85, ATW: 80 }).includes("banner-cm-elite-deck"));
  assert.equal(MASTERY_REWARDS.length, 14);
  assert.ok(MASTERY_REWARDS.every(r => /-cm-/.test(r.id)));
});

test("themes: 16 in total, starter themes are easy, peaks keep form themes", () => {
  assert.equal(PROFILE_THEMES.length, 16);
  const base = { bestCardOverall: 0, champion: false, longestWinStreak: 0, bossesBeaten: 0, ownedCosmetics: [] as string[] };
  assert.deepEqual(unlockedThemes(base), ["match-night"]);
  const t = unlockedThemes({ ...base, leagueGames: 12, practiceGames: 30, league180s: 1, bestCheckout: 104, cardPeaks: [72, 65, 70, 71] });
  for (const id of ["chalk", "arcade", "maximum", "big-fish", "frostbite", "golden-hour"]) assert.ok(t.includes(id as never), id);
  assert.ok(!t.includes("full-deck")); assert.ok(!t.includes("centurion"));
  assert.ok(unlockedThemes({ ...base, cardPeaks: [70, 70, 70, 70] }).includes("full-deck"));
  assert.ok(unlockedThemes({ ...base, grudgeWins: 5 }).includes("blood-feud"));
});
