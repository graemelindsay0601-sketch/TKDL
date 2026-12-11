import test from "node:test";
import assert from "node:assert/strict";
import { seasonAwards, seasonAwardUnlocks, awardTagId, SEASON_AWARD_REWARDS, AWARD_DEFS } from "../../shared/darts-rules/season-awards.ts";

let t = 0;
const M = (w: number, l: number, o: Partial<Parameters<typeof seasonAwards>[0]["matches"][number]> = {}) => ({
  winnerId: w, loserId: l, stake: 2, upset: false, eloChange: 10, playedAt: `2026-11-${String(10 + (t++ % 18)).padStart(2, "0")}T20:${String(t % 60).padStart(2, "0")}:00Z`,
  w180: 0, l180: 0, w100: 0, l100: 0, w140: 0, l140: 0, w170: 0, l170: 0, wCoA: null, wCoH: null, lCoA: null, lCoH: null, ...o });
const names = { 1: "Graeme", 2: "Jamie", 3: "Cavan", 4: "Ryan" };

test("season awards from a small season", () => {
  t = 0;
  const matches = [
    M(1, 2, { w180: 2, w100: 3, wCoA: 8, wCoH: 4 }), M(1, 3, { wCoA: 4, wCoH: 2 }), M(1, 4), M(2, 1, { upset: true, stake: 5 }),
    M(2, 3), M(2, 3), M(3, 2, { l180: 1 }), M(1, 2), M(1, 2), M(4, 3, { upset: true }),
  ];
  const a = seasonAwards({ matches, names, championId: 1 });
  const by = Object.fromEntries(a.map(x => [x.key, x]));
  assert.equal(by.champion.winners[0].name, "Graeme");
  assert.equal(by.wins.winners[0].playerId, 1); assert.equal(by.wins.winners[0].value, 5);
  assert.equal(by.maximums.winners[0].playerId, 1); assert.equal(by.maximums.winners[0].value, 2);
  assert.equal(by.checkout.winners[0].playerId, 1); assert.match(by.checkout.winners[0].stat, /50%/);
  // Jamie and Ryan both have one upset: joint winners
  assert.deepEqual(by.giant.winners.map(w => w.playerId).sort(), [2, 4]);
  assert.equal(by.rivalry.winners.length, 2);
  assert.deepEqual(by.rivalry.winners.map(w => w.playerId).sort(), [1, 2]);
  // The line names who leads, so it reads right on both cards
  for (const w of by.rivalry.winners) assert.equal(w.stat, "4 meetings · Graeme leads 3–1");
  assert.equal(by.wins.nominees[2].stat, "1 win");
  assert.ok(by.streak.winners[0].value >= 3);
  for (const x of a) assert.ok(x.nominees.length <= 3 && x.winners.length >= 1);
});

test("no champion, no awards without data", () => {
  assert.deepEqual(seasonAwards({ matches: [], names, championId: null }), []);
});

test("award rewards", () => {
  assert.deepEqual(seasonAwardUnlocks([], false), []);
  assert.deepEqual(seasonAwardUnlocks([], true), ["sticker-sa-nominated"]);
  const three = seasonAwardUnlocks(["wins", "wins", "giant"], true);
  assert.ok(three.includes(awardTagId("wins")) && three.includes("banner-sa-decorated") && !three.includes("frame-sa-hall-of-fame"));
  for (const r of SEASON_AWARD_REWARDS) assert.match(r.id, /-sa-/);
  assert.equal(SEASON_AWARD_REWARDS.length, AWARD_DEFS.length + 4);
});
