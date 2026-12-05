import { test } from "node:test";
import assert from "node:assert/strict";
import { newGauntlet, nextStep, pickGame, finishGame, gauntletWinner, gauntletDetail, gamesWon } from "../gauntlet.ts";

test("bull-up winner picks and throws first, then the pick passes across, then the last game is forced", () => {
  let s = newGauntlet(1); // player 2 won the bull-up
  let step = nextStep(s);
  assert.equal(step.kind, "pick");
  assert.deepEqual(step.kind === "pick" && [step.picker, step.options], [1, ["501", "atw", "cricket"]]);
  s = pickGame(s, "cricket");
  assert.deepEqual(nextStep(s), { kind: "play", gameNo: 0, game: "cricket", thrower: 1 });
  s = finishGame(s, 0);
  step = nextStep(s);
  assert.deepEqual(step, { kind: "pick", gameNo: 1, picker: 0, options: ["501", "atw"] });
  s = pickGame(s, "501");
  assert.deepEqual(nextStep(s), { kind: "play", gameNo: 1, game: "501", thrower: 0 });
  s = finishGame(s, 1);
  // 1-1: the last game starts by itself and the throw goes back to the bull-up winner.
  assert.deepEqual(nextStep(s), { kind: "play", gameNo: 2, game: "atw", thrower: 1 });
  s = finishGame(s, 1);
  assert.deepEqual(nextStep(s), { kind: "over", winner: 1 });
  assert.deepEqual(gamesWon(s), [1, 2]);
  assert.equal(gauntletDetail(s, ["Ann", "Bob"]), "2–1 in games · Cricket: Ann, 501: Bob, Around the World: Bob");
});

test("2-0 ends the match without a third game", () => {
  let s = newGauntlet(0);
  s = finishGame(pickGame(s, "501"), 0);
  s = finishGame(pickGame(s, "atw"), 0);
  assert.equal(gauntletWinner(s), 0);
  assert.equal(nextStep(s).kind, "over");
  assert.equal(gauntletDetail(s, ["Ann", "Bob"]), "2–0 in games · 501: Ann, Around the World: Ann");
});

test("can't pick a game twice, or finish a game that hasn't started", () => {
  let s = newGauntlet(0);
  assert.equal(finishGame(s, 0), s);
  s = finishGame(pickGame(s, "501"), 1);
  assert.equal(pickGame(s, "501"), s);
  assert.equal(nextStep(s).kind, "pick");
});
