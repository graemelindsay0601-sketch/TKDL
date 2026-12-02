import test from "node:test";
import assert from "node:assert/strict";
import { pairStory, rivalryMoments, type PairSnap } from "../../shared/darts-rules/rivalry-story.ts";
import { rivalryPointsTable, grudgeNextStep, RP_WIN, RP_LOSS } from "../../shared/darts-rules/grudge.ts";
import { rivalRewardsOn, RIVAL_REWARDS } from "../../shared/darts-rules/rival-series.ts";

const m = (id: number, w: number, l: number, extra: Partial<{ winnerDarts: number; stake: number; upset: boolean; eloChange: number; gameType: string }> = {}) =>
  ({ id, playedAt: new Date(2026, 0, id).toISOString(), winnerId: w, loserId: l, winnerDarts: null, stake: 0, upset: false, eloChange: 0, gameType: "501", ...extra });

test("pair story: runs, lead changes, biggest wins, by game", () => {
  const s = pairStory([m(1, 1, 2), m(2, 1, 2, { winnerDarts: 18, stake: 20 }), m(3, 2, 1), m(4, 2, 1, { gameType: "cricket" }), m(5, 2, 1, { winnerDarts: 15, upset: true }), m(6, 1, 2, { winnerDarts: 21 })], 1, 2);
  assert.equal(s.a.wins, 3); assert.equal(s.b.wins, 3);
  assert.equal(s.a.longestRun, 2); assert.equal(s.b.longestRun, 3);
  assert.deepEqual(s.current, { id: 1, length: 1 });
  assert.equal(s.leadChanges, 1);
  assert.deepEqual(s.biggestLead, { id: 1, by: 2 });
  assert.equal(s.a.quickestWin?.value, 18); assert.equal(s.b.quickestWin?.value, 15);
  assert.equal(s.a.biggestStake?.value, 20); assert.equal(s.b.upsets, 1);
  assert.deepEqual(s.byGame.find(g => g.gameType === "cricket"), { gameType: "cricket", a: 0, b: 1 });
});

const snap = (o: Partial<PairSnap>): PairSnap => ({ leader: 1, aWins: 5, bWins: 3, streakId: 1, streak: 1, level: "rivals", meetings: 8, ...o });
test("moments: flip, snapped streak, level up; nothing without a new meeting or a first sighting", () => {
  assert.deepEqual(rivalryMoments(undefined, snap({})), []);
  assert.deepEqual(rivalryMoments(snap({}), snap({})), []);
  assert.deepEqual(rivalryMoments(snap({ leader: 1, meetings: 8 }), snap({ leader: 2, meetings: 9 })), [{ kind: "flip", newLeader: 2, was: 1 }]);
  assert.deepEqual(rivalryMoments(snap({ streakId: 1, streak: 4 }), snap({ streakId: 2, streak: 1, meetings: 9 })), [{ kind: "snap", breaker: 2, victim: 1, ended: 4 }]);
  assert.deepEqual(rivalryMoments(snap({ streakId: 1, streak: 2 }), snap({ streakId: 2, streak: 1, meetings: 9 })), []);
  assert.deepEqual(rivalryMoments(snap({ level: "rivals" }), snap({ level: "bitter", meetings: 9 })), [{ kind: "level", level: "bitter" }]);
});

test("grudges: rivalry points table and whose move it is", () => {
  const t = rivalryPointsTable([
    { challengerId: 1, rivalId: 2, winnerId: 1, status: "confirmed" }, { challengerId: 1, rivalId: 3, winnerId: 3, status: "confirmed" },
    { challengerId: 2, rivalId: 3, winnerId: 2, status: "reported" },
  ]);
  assert.deepEqual(t.map(r => [r.playerId, r.points]), [[1, RP_WIN + RP_LOSS], [3, RP_WIN], [2, RP_LOSS]]);
  const g = { status: "reported" as const, challengerId: 1, rivalId: 2, reportedBy: 1 };
  assert.equal(grudgeNextStep(g, 1), "waiting-confirm"); assert.equal(grudgeNextStep(g, 2), "confirm"); assert.equal(grudgeNextStep(g, 3), null);
  assert.equal(grudgeNextStep({ ...g, status: "pending", reportedBy: null }, 2), "answer");
});

test("rival unlock ladder: exclusive ids, one track each", () => {
  assert.ok(RIVAL_REWARDS.every(r => /-rv-/.test(r.id)));
  assert.deepEqual(rivalRewardsOn("series", 5), ["tag-rv-rival-slayer", "frame-rv-grudge", "banner-rv-blood-feud"]);
  assert.deepEqual(rivalRewardsOn("grudge", 1), ["sticker-rv-settled"]);
  assert.deepEqual(rivalRewardsOn("level", 3), ["sticker-rv-crossed", "tag-rv-arch-rival"]);
});
