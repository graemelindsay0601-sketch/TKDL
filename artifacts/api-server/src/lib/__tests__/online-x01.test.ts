import { test } from "node:test";
import assert from "node:assert/strict";
import { applyVisit, newState, undoLast, average, type OnlineSettings, type OnlineState } from "../online-x01.ts";

const S: OnlineSettings = { start: 501, legs: 3, doubleOut: true };
const play = (st: OnlineState, ...vs: [0 | 1, number][]) => vs.reduce<OnlineState>((a, [seat, sc]) => { const r = applyVisit(a, S, seat, sc); if (typeof r === "string") throw new Error(r); return r; }, st);

test("turns, remaining, refusals", () => {
  const st = play(newState(S), [0, 180], [1, 140]);
  assert.deepEqual(st.remaining, [321, 361]);
  assert.equal(st.turn, 0);
  assert.equal(applyVisit(st, S, 1, 60), "not_your_turn");
  assert.equal(applyVisit(st, S, 0, 179), "bad_score");
  assert.equal(applyVisit(st, S, 0, 181), "bad_score");
});

test("bust leaves the score and passes the turn; leaving 1 on double out is a bust", () => {
  let st = newState({ ...S, start: 301 });
  st = { ...st, remaining: [41, 301] };
  const r = applyVisit(st, { ...S, start: 301 }, 0, 40) as OnlineState;
  assert.equal(r.visits[0].bust, true);
  assert.equal(r.remaining[0], 41);
  assert.equal(r.turn, 1);
});

test("checkout wins the leg, next leg the other player starts, match ends at legs needed", () => {
  let st: OnlineState = { ...newState(S), remaining: [40, 100] };
  st = applyVisit(st, S, 0, 40, { darts: 1 }) as OnlineState;
  assert.deepEqual(st.legsWon, [1, 0]);
  assert.equal(st.leg, 2);
  assert.equal(st.turn, 1);
  assert.deepEqual(st.remaining, [501, 501]);
  st = { ...st, remaining: [32, 501], turn: 0 };
  st = applyVisit(st, S, 0, 32) as OnlineState;
  assert.equal(st.winner, 0);
  assert.equal(applyVisit(st, S, 1, 60), "finished");
});

test("bogey checkout refused", () => {
  const st: OnlineState = { ...newState(S), remaining: [168, 501] };
  assert.equal(applyVisit(st, S, 0, 168), "bad_checkout");
});

test("undo your own last visit only", () => {
  const st = play(newState(S), [0, 100], [1, 60]);
  assert.equal(undoLast(st, S, 0), "nothing_to_undo");
  const u = undoLast(st, S, 1) as OnlineState;
  assert.deepEqual(u.remaining, [401, 501]);
  assert.equal(u.turn, 1);
  assert.equal(average(st, 0), 100);
});

test("undo replays a bust and a finished leg correctly", () => {
  let st: OnlineState = newState({ start: 301, legs: 3, doubleOut: true });
  const S3: OnlineSettings = { start: 301, legs: 3, doubleOut: true };
  for (const [seat, sc] of [[0, 180], [1, 100], [0, 81], [1, 100], [0, 60], [1, 101]] as [0 | 1, number][]) st = applyVisit(st, S3, seat, sc) as OnlineState;
  // seat 0: 301-180-81 = 40 left, then 60 = bust. seat 1: 301-100-100-101 = 0 → wins leg 1.
  assert.deepEqual(st.legsWon, [0, 1]);
  assert.equal(st.turn, 1, "leg 2: the other player starts");
  st = applyVisit(st, S3, 1, 60) as OnlineState;
  const u = undoLast(st, S3, 1) as OnlineState;
  assert.deepEqual(u.legsWon, [0, 1]);
  assert.equal(u.leg, 2);
  assert.deepEqual(u.remaining, [301, 301]);
  assert.equal(u.visits.filter(v => v.bust).length, 1);
});

test("per-dart bust flag, darts per visit, average by darts and league stats", async () => {
  const { applyVisit, newState, average, matchStats } = await import("../online-x01.ts");
  const s = { start: 301 as const, legs: 1, doubleOut: true };
  let st = newState(s, 0);
  const step = (seat: 0 | 1, score: number, o: { darts?: number; bust?: boolean } = {}) => { const r = applyVisit(st, s, seat, score, o); if (typeof r === "string") throw new Error(r); st = r; };
  step(0, 180); step(1, 60); step(0, 100); step(1, 60);
  // 21 left; hits 21 on a single (not a double): the scorer flags a bust.
  step(0, 21, { darts: 2, bust: true });
  assert.equal(st.remaining[0], 21);
  assert.equal(st.visits.at(-1)!.bust, true);
  step(1, 60); step(0, 21, { darts: 2 });
  assert.equal(st.winner, 0);
  assert.equal(average(st, 0), Math.round((301 / 10) * 3 * 10) / 10);
  const m = matchStats(st, 0, s);
  assert.equal(m.darts, 10); assert.equal(m.s180, 1); assert.equal(m.s100, 2); assert.equal(m.coHits, 1); assert.equal(m.coAttempts, 3, "visits started on 121, 21 and 21");
});

import { cleanDarts, shadowDartsOf } from "../online-x01.ts";

test("per-dart visits keep their darts; bad or short lists are dropped", () => {
  assert.deepEqual(cleanDarts([{ seg: 20, mult: 3, val: 60 }, { seg: 20, mult: 3, val: 60 }, { seg: 20, mult: 3, val: 60 }], 180)?.length, 3);
  assert.equal(cleanDarts([{ seg: 20, mult: 3, val: 61 }], 61), undefined);
  assert.equal(cleanDarts([{ seg: 25, mult: 3, val: 75 }], 75), undefined);
  assert.equal(cleanDarts([{ seg: 20, mult: 1, val: 20 }], 60), undefined, "darts must add up to the score");
  assert.equal(cleanDarts(undefined, 60), undefined);
});

test("shadowDartsOf: each player's darts, 180s and checkout darts from a finished match", () => {
  const s = { start: 101 as 301, legs: 1, doubleOut: true } as unknown as Parameters<typeof applyVisit>[1];
  let st = newState(s, 0);
  const T20 = { seg: 20, mult: 3, val: 60 }, S1 = { seg: 1, mult: 1, val: 1 }, D20 = { seg: 20, mult: 2, val: 40 };
  st = applyVisit(st, s, 0, 61, { darts: 2, dartList: [T20, S1] }) as typeof st;
  st = applyVisit(st, s, 1, 26) as typeof st; // typed total: no darts kept
  st = applyVisit(st, s, 0, 40, { darts: 1, dartList: [D20] }) as typeof st;
  assert.equal(st.winner, 0);
  const a = shadowDartsOf(st, 0), b = shadowDartsOf(st, 1);
  assert.equal(a.darts, 3); assert.equal(a.score, 101); assert.equal(a.checkoutHits, 1); assert.equal(a.checkoutAttempts, 1);
  assert.equal(a.dartLog[0].phase, "checkout");
  assert.equal(b.dartLog.length, 0);
});
