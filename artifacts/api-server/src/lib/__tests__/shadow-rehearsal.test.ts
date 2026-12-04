import test from "node:test";
import assert from "node:assert/strict";
import { compare, legDartsFromLog } from "../shadow-rehearsal.ts";

const take = (verdict: "BEAT" | "TIED" | "LOST", yourDarts = 18, shadowDarts = 21, shadowFinished = true) => ({ verdict, yourDarts, shadowDarts, shadowFinished });

test("a rehearsal that called the result says so, with the real score", () => {
  const c = compare(take("BEAT"), { youWon: true, legs: { you: 2, them: 1 }, yourLegDarts: [17, 22], theirLegDarts: [21] }, "Sean");
  assert.equal(c.called, true);
  assert.equal(c.headline, "Rehearsal called it: you beat Sean 2–1");
  assert.deepEqual(c.lines, [
    "Rehearsal: you 18 darts, Sean's Shadow 21 darts.",
    "Your best real leg: 17 darts, 1 dart quicker than your rehearsal.",
    "Sean's best real leg: 21 darts, exactly what their Shadow threw.",
  ]);
});

test("a rehearsal that got it wrong says so either way", () => {
  assert.equal(compare(take("LOST"), { youWon: true, legs: { you: 3, them: 0 }, yourLegDarts: [20, 21, 24], theirLegDarts: [] }, "Sean").headline, "Lost the rehearsal, won the real one 3–0");
  const c = compare(take("BEAT"), { youWon: false, legs: { you: 1, them: 2 }, yourLegDarts: [24], theirLegDarts: [19, 20] }, "Sean");
  assert.equal(c.called, false);
  assert.equal(c.headline, "Won the rehearsal, but Sean won 2–1 for real");
  assert.match(c.lines[2], /^Sean's best real leg: 19 darts; their Shadow threw 21 darts\.$/);
});

test("without the real legs, only the result is compared; a dead heat calls nothing", () => {
  const c = compare(take("TIED", 21, 21), { youWon: false, legs: null, yourLegDarts: [], theirLegDarts: [] }, "Sean");
  assert.equal(c.called, null);
  assert.equal(c.headline, "Rehearsal was a dead heat; you lost for real");
  assert.deepEqual(c.lines, ["Rehearsal: you 21 darts, Sean's Shadow 21 darts."]);
});

test("a Shadow that never finished isn't compared on darts", () => {
  const c = compare(take("BEAT", 30, 60, false), { youWon: true, legs: { you: 1, them: 0 }, yourLegDarts: [27], theirLegDarts: [] }, "Sean");
  assert.equal(c.headline, "Rehearsal called it: you beat Sean");
  assert.equal(c.lines[0], "Rehearsal: you 30 darts, Sean's Shadow didn't finish.");
});

test("leg darts are read from the match log from either player's side", () => {
  const legs = [
    { winner: "W" as const, visits: [{ by: "W" as const, n: 3 }, { by: "L" as const, n: 3 }, { by: "W" as const, n: 2 }] },
    { winner: "L" as const, visits: [{ by: "L" as const, n: 3 }, { by: "W" as const, n: 3 }, { by: "L" as const, n: 3 }] },
  ];
  assert.deepEqual(legDartsFromLog(legs, "W"), { mine: [5], theirs: [6] });
  assert.deepEqual(legDartsFromLog(legs, "L"), { mine: [6], theirs: [5] });
});
