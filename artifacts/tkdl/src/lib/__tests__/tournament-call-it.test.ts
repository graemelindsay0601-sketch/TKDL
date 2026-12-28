import { test } from "node:test";
import assert from "node:assert/strict";
import { standingOf, callResult } from "../../features/tournaments/call-it.ts";

test("legs: the one ahead wins with the score as it stands", () => {
  const c = standingOf({ setPlay: false, sets: [0, 0], legs: [1, 3] });
  assert.equal(c.leader, 1);
  assert.deepEqual(callResult(c, 1), { detail: "3–1 legs · called early", legsA: 1, legsB: 3 });
});

test("level on legs: players pick, no score saved", () => {
  const c = standingOf({ setPlay: false, sets: [0, 0], legs: [2, 2] });
  assert.equal(c.leader, null);
  assert.deepEqual(callResult(c, 0), { detail: "Called early at 2–2 legs", legsA: null, legsB: null });
});

test("sets: ahead on sets wins; level on sets goes to the one ahead in this set", () => {
  const a = standingOf({ setPlay: true, sets: [2, 1], legs: [0, 2] });
  assert.equal(a.leader, 0);
  assert.deepEqual(callResult(a, 0), { detail: "2–1 sets · called early", legsA: 2, legsB: 1 });
  const b = standingOf({ setPlay: true, sets: [1, 1], legs: [0, 2] });
  assert.equal(b.leader, 1);
  assert.deepEqual(callResult(b, 1), { detail: "Called early at 1–1 sets", legsA: null, legsB: null });
  assert.equal(standingOf({ setPlay: true, sets: [1, 1], legs: [1, 1] }).leader, null);
});

test("games with no legs: players pick", () => {
  const c = standingOf(null);
  assert.equal(c.leader, null);
  assert.deepEqual(callResult(c, 0), { detail: "Called early", legsA: null, legsB: null });
});

import { firstThrowerFor, resumeProblem } from "../../features/tournaments/call-it.ts";

// Same rule as starterFor in the shared darts rules: legs alternate; in set play each set's first leg alternates by set.
const starter = (first: 0 | 1, setPlay: boolean, setNo: number, legInSet: number) => {
  const base = setPlay ? (setNo % 2 === 1 ? first : 1 - first) : first;
  return legInSet % 2 === 1 ? base : 1 - base;
};

test("resume: the chosen player starts this leg, and later legs alternate as usual", () => {
  for (const setPlay of [false, true]) for (let sa = 0; sa < 3; sa++) for (let sb = 0; sb < 3; sb++) for (let la = 0; la < 3; la++) for (let lb = 0; lb < 3; lb++) for (const who of [0, 1] as const) {
    const f = firstThrowerFor(who, setPlay, [sa, sb], [la, lb]);
    const setNo = setPlay ? sa + sb + 1 : 1;
    assert.equal(starter(f, setPlay, setNo, la + lb + 1), who);
  }
});

test("resume: a score that's already a win is turned away", () => {
  assert.equal(resumeProblem(false, [0, 0], [2, 1], 0, 3), null);
  assert.match(resumeProblem(false, [0, 0], [3, 1], 0, 3)!, /already a win/);
  assert.equal(resumeProblem(true, [1, 2], [2, 0], 3, 3), null);
  assert.match(resumeProblem(true, [3, 0], [0, 0], 3, 3)!, /already a win/);
  assert.match(resumeProblem(true, [1, 0], [3, 0], 3, 3)!, /this set only/);
});
