import test from "node:test";
import assert from "node:assert/strict";
import { swapSeats } from "../swap-seats.ts";

test("when player 2 threw first, each player's numbers and darts go back to them", () => {
  const d = (val: number) => ({ seg: val, mult: 1, val, phase: "scoring" as const });
  const s = { p1Darts: 9, p2Darts: 6, dartLog: [d(1)], p2DartLog: [d(2)], sessionData: { mode: "x", p1Score: 10, p2Score: 20, gameStats: [{ darts: 9 }, { darts: 6 }], visits: 3 } };
  const out = swapSeats(s);
  assert.deepEqual(out, { p1Darts: 6, p2Darts: 9, dartLog: [d(2)], p2DartLog: [d(1)], sessionData: { mode: "x", p1Score: 20, p2Score: 10, gameStats: [{ darts: 6 }, { darts: 9 }], visits: 3 } });
  assert.deepEqual(swapSeats(out), s);
});
