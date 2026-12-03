import test from "node:test";
import assert from "node:assert/strict";
import { rankingPoints, tourRank, orderOfMerit, koRoundName } from "../tour-ranking.ts";

test("ranking points scale by tier and difficulty", () => {
  assert.equal(rankingPoints(1, "amateur"), 10);
  assert.equal(rankingPoints(1, "elite"), 45);
  assert.equal(rankingPoints(6, "elite"), 540);
  assert.equal(rankingPoints(4, "club"), 83);
});

test("tour ranks", () => {
  assert.equal(tourRank(0).title, "Pub Hopeful");
  assert.equal(tourRank(40).title, "Pub Regular");
  assert.equal(tourRank(399).toNext, 1);
  assert.equal(tourRank(99999).title, "Legend of the Oche");
  assert.equal(tourRank(99999).next, null);
});

test("order of merit", () => {
  const rows = [
    { player_id: 1, player_name: "Graeme", tour_id: 1, tier: 1, difficulty: "amateur" },
    { player_id: 1, player_name: "Graeme", tour_id: 1, tier: 1, difficulty: "club" },
    { player_id: 2, player_name: "Jamie", tour_id: 9, tier: 3, difficulty: "amateur" },
  ];
  const m = orderOfMerit(rows);
  assert.equal(m[0].name, "Jamie"); assert.equal(m[0].points, 35);
  assert.equal(m[1].points, 25); assert.equal(m[1].trophies, 2);
});

test("knockout round names", () => {
  assert.equal(koRoundName(8, 1), "Quarter-final");
  assert.equal(koRoundName(8, 3), "The Final");
  assert.equal(koRoundName(16, 1), "Round 1");
});
