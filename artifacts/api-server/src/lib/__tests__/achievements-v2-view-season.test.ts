import { test } from "node:test";
import assert from "node:assert/strict";
import { toView } from "../achievements-v2/view.ts";

test("season goals: League goals show the Singles season even when Shift Wars' season is newer", () => {
  // December has three running seasons: Singles 41, Doubles 40, Shift Wars 42.
  const states = [
    { kind: "SEASON", area: "LEAGUE", key: "season-wins", points: 0, perSeason: [{ seasonId: 38, value: 7, completed: 1 }, { seasonId: 41, value: 3, completed: 0 }] },
    { kind: "SEASON", area: "TEAMS", key: "season-dept-matches", points: 0, perSeason: [{ seasonId: 42, value: 3, completed: 0 }] },
  ] as never;
  const v = toView(states, [41, 40, 42]);
  const goal = (area: string, key: string) => v.areas.find(a => a.area === area)!.seasonGoals.find(g => g.key === key)!;
  assert.equal(goal("LEAGUE", "season-wins").value, 3, "this month's Singles wins, not last month's and not 0");
  assert.equal(goal("TEAMS", "season-dept-matches").value, 3);
  assert.equal(goal("LEAGUE", "season-wins").seasonsCompleted, 1);
});
