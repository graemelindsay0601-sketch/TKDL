import { test } from "node:test";
import assert from "node:assert/strict";
import { rankChangeText } from "../../services/rank-change-text.ts";

test("climbing says climbed, falling says slipped", () => {
  assert.equal(rankChangeText(5, 3).body, "You climbed to #3 (2 places)");
  assert.equal(rankChangeText(3, 4).body, "You slipped to #4");
  assert.equal(rankChangeText(2, 1, { who: "Your department", where: "Shift Wars" }).body, "Your department climbed to #1 in Shift Wars");
  assert.equal(rankChangeText(2, 1).title, "🎉 Rank Up!");
});
