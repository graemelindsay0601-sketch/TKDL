import test from "node:test";
import assert from "node:assert/strict";
import { readableGameType } from "../../shared/darts-rules/game-type-label.ts";

test("game codes read as words", () => {
  assert.equal(readableGameType("team_ffa_round_the_clock"), "Round the clock free-for-all");
  assert.equal(readableGameType("team_301_doubles"), "301 doubles team match");
  assert.equal(readableGameType("multi_killer"), "Killer free-for-all");
  assert.equal(readableGameType("killer_4player"), "Killer (4 players)");
  assert.equal(readableGameType("x01_handicap"), "Handicap X01");
  assert.equal(readableGameType("301_double_out"), "301 double out");
  assert.equal(readableGameType("gauntlet"), "Gauntlet");
  assert.equal(readableGameType("501"), "501");
  assert.equal(readableGameType("Round the clock"), "Round the clock");
  assert.equal(readableGameType(""), "");
});
