import test from "node:test";
import assert from "node:assert/strict";
import { logView, modeGame, modeTotals, onlineLog, seatWon, type FullRow } from "../game-log.ts";

const row = (o: Partial<FullRow>): FullRow => ({ id: 1, ref: "r", source: "boss_battle", game_type_key: "501", game_type_name: "Boss Battle", seats: [{ id: 1, name: "Graeme" }, { id: null, name: "Boss" }], winner: 0, detail: null, duration_seconds: null, stats: null, created_at: "2026-12-30T12:00:00Z", data: null, ...o });
const st = (darts: number, score: number | null) => ({ darts, score, s180: 1, coHits: 1, coAttempts: 4 });

test("who won: seats, sides, and nobody to beat", () => {
  assert.equal(seatWon(row({}), 0), true); assert.equal(seatWon(row({}), 1), false);
  const team = row({ seats: [{ id: 1, name: "A", side: 0 }, { id: 2, name: "B", side: 0 }, { id: 3, name: "C", side: 1 }], winner: 1 });
  assert.deepEqual([0, 1, 2].map(i => seatWon(team, i)), [false, false, true]);
  assert.equal(seatWon(row({ seats: [{ id: 1, name: "A" }], winner: 0 }), 0), null); assert.equal(seatWon(row({ winner: null }), 0), null);
});
test("totals weigh the average by darts and leave short games out of the best", () => {
  const g = [row({ stats: [st(15, 500), null] }), row({ stats: [st(3, 180), null], winner: 1 }), row({ stats: [st(20, null), null], game_type_key: "cricket" })].map(r => modeGame(r, 1)!);
  const [t] = modeTotals(g);
  assert.deepEqual([t.played, t.won, t.lost, t.darts, t.best], [3, 2, 1, 38, 100]); assert.equal(t.avg, Math.round((680 / 18) * 30) / 10);
});
test("a team game names partners and opponents, and the look-back crowns the whole side", () => {
  const r = row({ source: "doubles", seats: [{ id: 1, name: "A", side: 0 }, { id: 2, name: "B", side: 0 }, { id: 3, name: "C", side: 1 }, { id: 4, name: "D", side: 1 }], winner: 0 });
  const m = modeGame(r, 1)!; assert.equal(m.partners, "B"); assert.equal(m.opponent, "C & D");
  const v = logView(r); assert.equal(v.session_data.wonBy, "A & B"); assert.deepEqual(v.session_data.winnerSeats, [0, 1]);
});
test("The Gauntlet opens game by game, with bad darts dropped", () => {
  const v = logView(row({ source: "gauntlet", data: { games: [{ game: "501", winner: 0, throws: [[0, [[20, 3]]]] }, { game: "Cricket", winner: 1, throws: "x" }] } }));
  assert.equal(v.games?.length, 2); assert.equal(v.games?.[1].throws, null); assert.equal(v.legs, null);
});
test("an online 501 keeps each leg and visit", () => {
  const visits = [{ seat: 0, leg: 1, score: 180, left: 121, darts: 3, checkout: false, bust: false }, { seat: 1, leg: 1, score: 60, left: 241, darts: 3, checkout: false, bust: false }, { seat: 0, leg: 1, score: 121, left: 0, darts: 3, checkout: true, bust: false, d: [{ seg: 20, mult: 3 }, { seg: 11, mult: 3 }, { seg: 14, mult: 2 }] }];
  const o = onlineLog({ start: 301, legs: 1 } as never, { visits, winner: 0, legsWon: [1, 0] } as never);
  const l = (o.data.legs as { w: number; f?: string; v: number[][] }[])[0]; assert.equal(l.w, 0); assert.equal(l.f, "D14"); assert.equal(l.v.length, 3); assert.equal(o.detail, "1–0 legs");
});
