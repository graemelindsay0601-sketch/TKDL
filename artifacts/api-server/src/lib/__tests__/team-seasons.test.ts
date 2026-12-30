import test from "node:test";
import assert from "node:assert/strict";
import { buildMatches, orderTeams, type RawSide } from "../team-seasons.ts";

const team = (name: string, points: number, elo: number | null = null, out = false) => ({ id: 1, name, points, wins: 0, losses: 0, elo, out, champion: false, players: [] });
const side = (kind: string, match_id: number, day: number, team_id: number, won: boolean, points: number | null = null): RawSide =>
  ({ kind, match_id, played_at: `2026-12-0${day}T20:00:00Z`, game_type: "501", stake: 5, team_id, team_name: `T${team_id}`, won, points });

test("the table: points, then rating, then name, with anyone knocked out at the bottom", () => {
  assert.deepEqual(orderTeams([team("Out", 90, 1500, true), team("B", 30, 1000), team("A", 30, 1100), team("C", 40, 900)]).map(t => [t.position, t.name]), [[1, "C"], [2, "A"], [3, "B"], [4, "Out"]]);
  assert.deepEqual(orderTeams([team("Tills", 100), team("Nights", 100)]).map(t => t.name), ["Nights", "Tills"]);
});
test("all three kinds of match come back whole, newest first, even when their ids clash", () => {
  const m = buildMatches([
    side("match", 1, 1, 10, true), side("match", 1, 1, 11, false),
    side("combined", 1, 2, 10, false, -10), side("combined", 1, 2, 11, true, 5), side("combined", 1, 2, 12, true, 5),
    side("multi", 1, 3, 12, true, 10), side("multi", 1, 3, 10, false, -5), side("multi", 1, 3, 11, false, -5),
  ], [{ match_kind: "match", match_id: 1, team_id: 10, name: "Sean" }, { match_kind: "match", match_id: 1, team_id: 10, name: "Graeme" }]);
  assert.deepEqual(m.map(x => [x.id, x.winners.map(w => w.name), x.losers.map(l => l.name)]), [["multi-1", ["T12"], ["T10", "T11"]], ["combined-1", ["T11", "T12"], ["T10"]], ["match-1", ["T10"], ["T11"]]]);
  assert.deepEqual([m[2].winners[0].players, m[1].winners[0].players, m[1].losers[0].points], [["Sean", "Graeme"], [], -10]);
});
