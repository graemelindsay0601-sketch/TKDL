import { test } from "node:test";
import assert from "node:assert/strict";
import { applyCricketVisit, newCricketState, undoCricket, mpr, type CricketState, type CricketSettings, type CricketDart } from "../online-cricket.ts";

const S: CricketSettings = { game: "cricket", legs: 1 };
const T = (seg: number): CricketDart => ({ seg, mult: 3 });
const SG = (seg: number): CricketDart => ({ seg, mult: 1 });
const MISS: CricketDart = { seg: 0, mult: 0 };
function go(st: CricketState, seat: 0 | 1, darts: CricketDart[], s = S): CricketState {
  const n = applyCricketVisit(st, s, seat, darts);
  if (typeof n === "string") throw new Error(n);
  return n;
}

test("treble closes, extra marks score while the other player is open", () => {
  let st = go(newCricketState(), 0, [T(20), T(20), MISS]);
  assert.equal(st.marks[0][0], 3); assert.equal(st.points[0], 60); assert.equal(st.turn, 1);
  st = go(st, 1, [T(20), MISS, MISS]); // Sean closes 20
  st = go(st, 0, [T(20), MISS, MISS]);
  assert.equal(st.points[0], 60, "no points once both have closed");
});

test("turns, wrong turn and bad darts refused", () => {
  const st = newCricketState();
  assert.equal(applyCricketVisit(st, S, 1, [MISS]), "not_your_turn");
  assert.equal(applyCricketVisit(st, S, 0, [{ seg: 25, mult: 3 }]), "bad_darts");
  assert.equal(applyCricketVisit(st, S, 0, [MISS, MISS, MISS, MISS]), "bad_darts");
});

test("numbers outside 15-20 are misses; bullseye is two marks", () => {
  const st = go(newCricketState(), 0, [{ seg: 5, mult: 3 }, { seg: 25, mult: 2 }, { seg: 25, mult: 1 }]);
  assert.equal(st.marks[0][6], 3); assert.equal(st.visits[0].marks, 3);
});

test("leg won by closing everything with at least as many points; darts after the winner don't count", () => {
  let st = newCricketState();
  for (const n of [20, 19, 18, 17, 16, 15]) { st = go(st, 0, [T(n), MISS, MISS]); st = go(st, 1, [MISS]); }
  st = go(st, 0, [{ seg: 25, mult: 2 }, { seg: 25, mult: 1 }, T(20)]);
  assert.equal(st.winner, 0);
  assert.equal(st.visits.at(-1)!.points, 0, "the treble 20 after the winning dart isn't scored");
});

test("closing everything while behind on points doesn't win", () => {
  let st = newCricketState();
  st = go(st, 0, [MISS]);
  st = go(st, 1, [T(20), T(20), MISS]); // Sean 60 ahead
  for (const n of [20, 19, 18, 17, 16, 15]) { st = go(st, 0, [T(n), MISS, MISS]); if (st.winner === null) st = go(st, 1, [MISS]); }
  st = go(st, 0, [{ seg: 25, mult: 2 }, { seg: 25, mult: 1 }, MISS]);
  assert.equal(st.winner, null);
});

test("best of 3 legs: new leg resets the board, other player throws first", () => {
  const s3: CricketSettings = { game: "cricket", legs: 3 };
  let st = newCricketState();
  for (const n of [20, 19, 18, 17, 16, 15]) { st = go(st, 0, [T(n)], s3); st = go(st, 1, [MISS], s3); }
  st = go(st, 0, [{ seg: 25, mult: 2 }, { seg: 25, mult: 1 }], s3);
  assert.deepEqual(st.legsWon, [1, 0]); assert.equal(st.leg, 2); assert.equal(st.turn, 1); assert.deepEqual(st.points, [0, 0]);
});

test("undo own last visit only", () => {
  let st = go(newCricketState(), 0, [T(20), SG(19)]);
  assert.equal(undoCricket(st, S, 1), "nothing_to_undo");
  const u = undoCricket(st, S, 0) as CricketState;
  assert.equal(u.visits.length, 0); assert.equal(u.turn, 0); assert.equal(u.marks[0][0], 0);
  st = go(st, 1, [MISS]);
  assert.equal(undoCricket(st, S, 0), "nothing_to_undo");
});

test("MPR", () => {
  let st = go(newCricketState(), 0, [T(20), T(19), MISS]);
  st = go(st, 1, [MISS]);
  st = go(st, 0, [SG(18), MISS, MISS]);
  assert.equal(mpr(st, 0), 3.5);
});
