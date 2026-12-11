import test from "node:test";
import assert from "node:assert/strict";
import { buildRoundRobinSchedule, buildSingleEliminationOpeningRound } from "../tournament-scheduling.ts";

test("round robin gives every pair exactly once with an even field", () => {
  const rounds = buildRoundRobinSchedule(["a", "b", "c", "d"].map((id, i) => ({ id, seed: i + 1 })));
  assert.equal(rounds.length, 3);
  const pairs = rounds.flatMap(round => round.map(match => [match.sideA, match.sideB].sort().join(":")));
  assert.equal(pairs.length, 6);
  assert.equal(new Set(pairs).size, 6);
});

test("round robin gives every entry one bye with an odd field", () => {
  const rounds = buildRoundRobinSchedule(["a", "b", "c", "d", "e"].map((id, i) => ({ id, seed: i + 1 })));
  assert.equal(rounds.length, 5);
  assert.equal(rounds.reduce((n, round) => n + round.length, 0), 10);
  const appearances = new Map<string, number>();
  for (const match of rounds.flat()) {
    appearances.set(match.sideA, (appearances.get(match.sideA) ?? 0) + 1);
    appearances.set(match.sideB, (appearances.get(match.sideB) ?? 0) + 1);
  }
  for (const id of ["a", "b", "c", "d", "e"]) assert.equal(appearances.get(id), 4);
});

test("single elimination creates explicit byes without inventing entrants", () => {
  const fixtures = buildSingleEliminationOpeningRound(["a", "b", "c", "d", "e"].map((id, i) => ({ id, seed: i + 1 })));
  assert.equal(fixtures.length, 4);
  assert.equal(fixtures.filter(f => f.byeWinner !== null).length, 3);
  assert.deepEqual(new Set(fixtures.flatMap(f => [f.sideA, f.sideB]).filter(Boolean)), new Set(["a", "b", "c", "d", "e"]));
});

test("scheduling rejects too few or duplicate entries", () => {
  assert.throws(() => buildRoundRobinSchedule([{ id: "a" }]));
  assert.throws(() => buildSingleEliminationOpeningRound([{ id: "a" }, { id: "a" }]));
});
