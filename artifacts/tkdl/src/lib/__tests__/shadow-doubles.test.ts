import test from "node:test";
import assert from "node:assert/strict";
import { doublesFormat, doublesSeat, doublesVisit, seatPlayer, type DoublesSides } from "../shadow-doubles.ts";
import type { ShadowProfile } from "../bot-engine.ts";

const d = (segment: number, multiplier = 1) => ({ segment, multiplier, value: segment * multiplier, label: `${multiplier === 3 ? "T" : multiplier === 2 ? "D" : ""}${segment}` }) as any;
const visit = (score: 60 | 20) => (score === 60 ? [d(20), d(20), d(20)] : [d(20), d(0), d(0)]);
const prof = (id: number, avg: number): ShadowProfile => ({ playerId: id, playerName: `P${id}`, primarySeg: 20, treblePct: 0.2, singlePct: 0.6, checkoutSegs: [16, 8], doubleHitPct: 0.3, computedAvg: avg, totalDarts: 500, thin: true });
const sides: DoublesSides = { partner: prof(2, 60), opponents: [prof(3, 55), prof(4, 65)] };
const F = doublesFormat(3);

test("each side's visits alternate between its two players: you, then your partner's Shadow", () => {
  let darts: any[] = [];
  assert.equal(doublesSeat(F, 0, darts, 0), 0, "you throw first");
  darts = [...darts, ...visit(60)];
  assert.equal(doublesSeat(F, 0, darts, 1), 0, "their first Shadow");
  darts = [...darts, ...visit(60)];
  assert.equal(doublesSeat(F, 0, darts, 0), 1, "then your partner");
  darts = [...darts, ...visit(60)];
  assert.equal(doublesSeat(F, 0, darts, 1), 1, "then their second Shadow");
  darts = [...darts, ...visit(20)];
  assert.equal(doublesSeat(F, 0, darts, 0), 0, "and back to you");
});

test("your seat gets no planned visit; Shadow seats get a full visit", () => {
  assert.equal(seatPlayer(sides, 0, 0), null);
  assert.equal(seatPlayer(sides, 0, 1)!.playerId, 2);
  assert.equal(seatPlayer(sides, 1, 1)!.playerId, 4);
  assert.equal(doublesVisit(F, 0, [], 0, sides, { remaining: 501, opened: true, otherRemaining: 501 }), null);
  const v = doublesVisit(F, 0, visit(60), 1, sides, { remaining: 501, opened: true, otherRemaining: 441 })!;
  assert.equal(v.length, 3);
});
