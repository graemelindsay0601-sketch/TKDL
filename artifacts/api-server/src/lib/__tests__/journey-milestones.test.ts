import test from "node:test";
import assert from "node:assert/strict";
import { matchMilestones, type MilestoneMatch } from "../journey-milestones.ts";

let day = 0;
const m = (won: boolean, o: Partial<MilestoneMatch> = {}): MilestoneMatch => ({ winnerId: won ? 1 : 2, loserId: won ? 2 : 1, winnerName: won ? "Me" : "Sam", loserName: won ? "Sam" : "Me",
  gameType: "501", playedAt: new Date(2026, 0, ++day), eloChange: 16, winner180s: 0, loser180s: 0, winnerDarts: 27, ...o });
const titles = (ms: MilestoneMatch[]) => matchMilestones(1, ms).map(x => x.title);

test("first win, first 180 and match counts", () => {
  const t = titles([m(false), m(true), m(false, { loser180s: 1 }), ...Array(7).fill(0).map(() => m(false))]);
  assert.deepEqual(t, ["First league win", "First 180", "10th league match"]);
});

test("first win in another game, giant-killing, fast leg", () => {
  const t = titles([m(true), m(true, { gameType: "cricket" }), m(true, { eloChange: 26 }), m(true, { winnerDarts: 18 })]);
  assert.ok(t.includes("First Cricket win") && t.includes("First giant-killing") && t.includes("First 501 in 21 darts or fewer"));
  assert.equal(t.filter(x => x === "First giant-killing").length, 1);
});

test("winning runs and 180 totals", () => {
  const t = titles([...Array(10).fill(0).map(() => m(true, { winner180s: 1 }))]);
  assert.ok(t.includes("5-match winning run") && t.includes("10-match winning run") && t.includes("10 league 180s") && t.includes("10 league wins"));
  assert.ok(!titles([...Array(5).fill(0).map(() => m(true)), m(false), ...Array(5).fill(0).map(() => m(true))]).includes("10-match winning run"));
});
