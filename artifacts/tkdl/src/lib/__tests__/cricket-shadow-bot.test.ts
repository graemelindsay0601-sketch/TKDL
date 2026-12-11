import { test } from "node:test";
import assert from "node:assert/strict";
import { botCricketVisit, shadowCricketVisit, type CricketProfile, type BotConfig } from "../bot-engine.ts";

const sharp: CricketProfile = { darts: 400, ready: true, pickedPct: 0,
  numbers: { n: 300, treble: 300, double: 0, single: 0, other: 0, miss: 0 }, bull: { n: 100, inner: 100, outer: 0, other: 0, miss: 0 } };
let seed = 7; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

test("a Cricket Shadow aims in order and lands by its own rates", () => {
  const v = shadowCricketVisit([0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0], sharp, undefined, rand);
  // 300 trebles and a small prior: nearly always trebles, and each closed number moves the aim on
  assert.deepEqual(v.map(d => d.segment), [20, 19, 18]);
  assert.ok(v.every(d => d.multiplier === 3));
});

test("with everything closed it scores where the opponent is still open, else goes for the bull", () => {
  const all = [3, 3, 3, 3, 3, 3, 3];
  assert.ok(shadowCricketVisit(all, [3, 0, 3, 3, 3, 3, 3], sharp, undefined, rand).every(d => d.segment === 19));
  assert.ok(shadowCricketVisit(all, all, sharp, undefined, rand).every(d => d.segment === 25 && d.multiplier === 2));
});

test("a weak profile misses a lot, and a not-ready profile plays as the ordinary bot", () => {
  const poor: CricketProfile = { ...sharp, numbers: { n: 300, treble: 0, double: 0, single: 30, other: 30, miss: 240 } };
  let misses = 0; for (let i = 0; i < 200; i++) misses += shadowCricketVisit([0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0], poor, undefined, rand).filter(d => d.segment === 0).length;
  assert.ok(misses > 600 * 0.6, `misses ${misses}`);
  const cfg: BotConfig = { avg: 60, sd: 10, checkoutPct: 0.3, hitAcc: 0, shadowProfile: { cricket: { ...sharp, ready: false } } as any };
  assert.ok(botCricketVisit([0, 0, 0, 0, 0, 0, 0], cfg).every(d => d.segment === 0), "hitAcc 0 bot misses everything");
});
