import test from "node:test";
import assert from "node:assert/strict";
import { breakdownLines } from "../raid-breakdown.ts";

// The same values the server uses (RAID_DAMAGE); the server sends them as `rules`.
const rules = [
  { key: "leagueMatch", label: "", damage: 400 }, { key: "leagueWin", label: "", damage: 150 }, { key: "perMax", label: "", damage: 100 },
  { key: "bossWin", label: "", damage: 250 }, { key: "bossLoss", label: "", damage: 60 }, { key: "eventWin", label: "", damage: 300 }, { key: "eventLoss", label: "", damage: 60 },
];

test("the lines add up to the player's damage and skip things they haven't done", () => {
  // 3 matches (2 won, 1x 180), 1 boss win, 2 event losses = 1200 + 300 + 100 + 250 + 120
  const b = { damage: 1970, leagueMatches: 3, leagueWins: 2, maxes: 1, bossWins: 1, bossLosses: 0, eventWins: 0, eventLosses: 2 };
  const lines = breakdownLines(b, rules);
  assert.equal(lines.reduce((n, l) => n + l.total, 0), b.damage);
  assert.deepEqual(lines.map(l => l.label), ["League matches played", "League wins", "180s in league matches", "Boss Battle won", "Daily/Weekly Boss losses"]);
  assert.deepEqual(lines[0], { label: "League matches played", count: 3, each: 400, total: 1200 });
});

test("nothing done, no lines", () => {
  assert.deepEqual(breakdownLines({ damage: 0, leagueMatches: 0, leagueWins: 0, maxes: 0, bossWins: 0, bossLosses: 0, eventWins: 0, eventLosses: 0 }, rules), []);
});
