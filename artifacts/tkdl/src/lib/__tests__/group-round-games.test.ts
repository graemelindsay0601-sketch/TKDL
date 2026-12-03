import test from "node:test";
import assert from "node:assert/strict";
import { roundGameFor, roundWinner, groupCapable } from "../group-game-rules.ts";

const D = (segment: number, multiplier: 1 | 2 | 3) => ({ segment, multiplier, value: segment === 25 ? (multiplier === 2 ? 50 : 25) : segment * multiplier, label: "" });
const M = { segment: 0, multiplier: 1 as const, value: 0, label: "Miss" };
const P = (score: number, last = 0) => ({ score, last });

test("halve-it: hits add face value, a blank visit halves", () => {
  const g = roundGameFor("halve_it", "HalveIt")!;
  assert.equal(g.rounds, 8);
  assert.equal(g.visit(P(40), [D(20, 3), M, D(20, 1)], 0).player.score, 120);
  assert.equal(g.visit(P(41), [D(5, 1), M, M], 0).player.score, 20);
  assert.equal(g.visit(P(10), [D(7, 2), M, M], 2).player.score, 24); // any double round
  assert.equal(g.visit(P(10), [D(25, 2), M, M], 4).player.score, 60);  // bull round
});

test("bermuda: round 12 counts either bull as 25", () => {
  const g = roundGameFor("bermuda_triangle", "HalveIt")!;
  assert.equal(g.rounds, 13);
  assert.equal(g.visit(P(0), [D(25, 2), D(25, 1), M], 11).player.score, 50);
  assert.equal(g.visit(P(100), [D(25, 1), M, M], 12).player.score, 50); // needs the bullseye: halved
});

test("bob's 27: each double scores, a blank visit costs the double", () => {
  const g = roundGameFor("bobs_27", "HalveIt")!;
  assert.equal(g.start, 27);
  assert.equal(g.visit(P(27), [D(1, 2), D(1, 2), M], 0).player.score, 31);
  assert.equal(g.visit(P(27), [D(1, 1), M, M], 0).player.score, 25);
  assert.equal(g.visit(P(5), [M, M, M], 9).player.score, -15);
});

test("shanghai: scores the round number and a S+D+T wins outright", () => {
  const g = roundGameFor("shanghai", "Sequence", { type: "shanghai", rounds: 7 })!;
  assert.equal(g.rounds, 7);
  const r = g.visit(P(0), [D(3, 1), D(3, 2), D(3, 3)], 2);
  assert.equal(r.player.score, 18);
  assert.ok(r.instantWin);
  assert.equal(g.visit(P(0), [D(3, 3), D(3, 3), D(4, 1)], 2).instantWin, undefined);
  assert.equal(roundGameFor("shanghai_20", "Sequence", { type: "shanghai", rounds: 20 })!.rounds, 20);
});

test("count-up family", () => {
  const race = roundGameFor("count_up", "CountUp", { target: 501 })!;
  assert.equal(race.rounds, 0); assert.equal(race.target, 501);
  assert.equal(race.visit(P(0), [D(20, 3), D(20, 3), D(20, 3)], 0).player.score, 180);
  const noBlack = roundGameFor("no_black", "CountUp", { noOuterBull: true, target: 301 })!;
  assert.equal(noBlack.visit(P(0), [D(25, 1), D(25, 2), M], 0).player.score, 50);
  const bulls = roundGameFor("bull_rush", "CountUp", { target: 5, bullsOnly: true })!;
  assert.equal(bulls.visit(P(0), [D(25, 1), D(25, 2), D(20, 1)], 0).player.score, 2);
  const acc = roundGameFor("accumulator", "CountUp", { accumulate: true })!;
  assert.deepEqual(acc.visit(P(0), [D(20, 1), M, M], 0).player, { score: 20, last: 20 });
  assert.deepEqual(acc.visit(P(20, 20), [D(20, 1), M, M], 1).player, { score: 10, last: 20 }); // must beat, not equal
  assert.deepEqual(acc.visit(P(20, 20), [D(20, 1), D(1, 1), M], 1).player, { score: 41, last: 21 });
  assert.equal(roundGameFor("high_score", "CountUp", { rounds: 3, dartsPerRound: 3 })!.rounds, 3);
});

test("golf: strokes = the dart that hits the hole, 4 for a blank, lowest wins", () => {
  const g = roundGameFor("golf_darts", "Custom", { holes: 9 })!;
  assert.ok(g.lowWins); assert.equal(g.rounds, 9);
  assert.ok(g.endsVisit!(D(1, 1), 0));
  assert.equal(g.visit(P(0), [M, D(1, 3)], 0).player.score, 2);
  assert.equal(g.visit(P(0), [M, M, M], 0).player.score, 4);
  assert.equal(roundGameFor("golf_darts_18", "Custom", { holes: 18 })!.rounds, 18);
  assert.equal(roundWinner([30, 22, 22, 40], true), 1);
});

test("baseball: runs are the multiplier on the inning's number", () => {
  const g = roundGameFor("baseball", "Custom", { innings: 9 })!;
  assert.equal(g.visit(P(0), [D(4, 3), D(4, 1), D(5, 3)], 3).player.score, 4);
  assert.equal(roundWinner([4, 9, 9]), 1);
});

test("the round games are group-capable", () => {
  for (const [key, engine] of [["halve_it", "HalveIt"], ["bobs_27", "HalveIt"], ["shanghai", "Sequence"], ["count_up", "CountUp"], ["golf_darts", "Custom"], ["baseball", "Custom"]])
    assert.ok(groupCapable({ key, engine }), key);
  assert.equal(groupCapable({ key: "straight_line", engine: "Sequence" }), false);
  assert.equal(roundGameFor("mystery", "Custom"), null);
});
