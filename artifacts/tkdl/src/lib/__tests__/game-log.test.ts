import test from "node:test";
import assert from "node:assert/strict";
import { gameLogBody } from "../game-log.ts";
import { m501Legs } from "../m501-legs.ts";
import type { DartThrow } from "../stats-types.ts";

const d = (seg: number, mult: number): DartThrow => ({ seg, mult, val: seg * mult, phase: "scoring" });
const T20 = d(20, 3);

test("a bot's darts come from the legs when the scorer kept no totals for it", () => {
  const b = gameLogBody({ source: "boss_battle", ref: "x:1", name: "Boss", seats: [{ id: 3, name: "Graeme" }, { id: null, name: "Boss" }], winner: 1, stats: { p1Darts: 3, p1Score: 60, legLog: [
    { winner: 1, start: [501, 501], visits: [{ p: 0, score: 60, left: 441, darts: [20, 20, 20] }, { p: 1, score: 180, left: 321, darts: [60, 60, 60] }] }] } });
  assert.deepEqual(b.stats?.[1], { darts: 3, score: 180, s180: 1, coHits: 1, coAttempts: 0 });
  assert.equal(b.data.legs?.length, 1);
});
test("each person's darts are counted in a free for all, but not when they belong to a side", () => {
  const g = { source: "free_for_all" as const, ref: "x:2", name: "Killer", seats: [{ id: 1, name: "A" }, { id: 2, name: "B" }, { id: 3, name: "C" }], winner: 2, throws: [[0, [[20, 1], [5, 1]]], [2, [[7, 2]]]] as never };
  assert.deepEqual(gameLogBody(g).stats?.map(s => s?.darts ?? null), [2, null, 1]);
  const t = gameLogBody({ ...g, seats: g.seats.map((s, i) => ({ ...s, side: i % 2 })), throwNames: ["A & C", "B"] });
  assert.equal(t.stats, null); assert.deepEqual(t.data.throwNames, ["A & C", "B"]);
});
test("a pair's visits: only the player's own count", () => {
  const v = (p: 0 | 1, score: number, left: number) => ({ p, score, left, darts: [1, 2, 3] });
  const b = gameLogBody({ source: "shadow_doubles", ref: "x:4", name: "Pairs", pair: true, seats: [{ id: 1, name: "A & B" }, { id: null, name: "C & D" }], winner: 0, stats: { p1Darts: 12, p1Score: 501, legLog: [
    { winner: 0, start: [501, 501], visits: [v(0, 180, 321), v(1, 60, 441), v(0, 100, 221), v(1, 60, 381), v(0, 100, 121), v(1, 60, 321), v(0, 121, 0)] }] } });
  assert.deepEqual(b.stats?.[0], { darts: 6, score: 280, s180: 1, coHits: 0, coAttempts: 0 });
});
test("guests and bots never carry an id", () => assert.deepEqual(gameLogBody({ source: "league", ref: "x:3", name: "501", seats: [{ id: -4, name: "Guest" }, { id: 2, name: "B" }], winner: 0 }).seats, [{ id: null, name: "Guest" }, { id: 2, name: "B" }]));

const nine = [T20, T20, T20, T20, T20, T20, T20, d(19, 3), d(12, 2)];
test("Master-501: a nine-darter and a leg lost on darts", () => {
  const miss = Array.from({ length: 12 }, () => d(0, 1)), legs = m501Legs([...nine, ...miss], 12, 1, 1)!;
  assert.deepEqual(legs.map(l => l.w), [0, 1]); assert.equal(legs[0].f, "D12"); assert.equal(legs[1].v.length, 4);
});
test("Master-501: a bust uses the darts it took and scores nothing", () => {
  const legs = m501Legs([T20, T20, T20, T20, T20, T20, T20, T20, d(20, 2), d(0, 1), d(0, 1), d(0, 1)], 12, 0, 1)!;
  assert.deepEqual(legs[0].v.map(v => [v[1], v[3]]), [[180, 3], [180, 3], [0, 3], [0, 3]]);
});
test("Master-501: nothing is guessed when darts are missing", () => { assert.equal(m501Legs(nine.slice(1), 12, 1, 0), undefined); assert.equal(m501Legs(nine, 12, 0, 1), undefined); });
test("Master-501 big doubles: double 2 is a bust with the twist on, a win without it", () => {
  const log = [T20, T20, T20, T20, T20, T20, T20, T20, d(17, 1), d(2, 2)]; // 501, finishing on D2
  assert.equal(m501Legs(log, 60, 1, 0)?.[0].f, "D2"); assert.equal(m501Legs(log, 60, 1, 0, true), undefined);
});
