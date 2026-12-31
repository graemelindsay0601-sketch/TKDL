import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { dailyBoard, dailyRolls, dailyStreak, diceRecords, DICE_SIDES, evaluateDice, londonDay, reigns, type DiceGame, type DiceSaved } from "../dice-records.ts";

let id = 0;
const at = (d: number, h = 12) => new Date(Date.UTC(2027, 0, d, h));
const seat = (avg = 50, darts = 30, best = 100, x = {}) => ({ avg, darts, best, legs: 1, total: 1, ...x });
const game = (d: number, ids: (number | null)[], winner: number | null, dice: DiceSaved = {}): DiceGame => ({ id: ++id, at: at(d), ids, winner, dice: { start: 501, seats: ids.map(() => seat()), counts: ids.map(() => ({})), ...dice } });
const daily = (d: number, p: number, score: number, h = 12, rolls?: string[]): DiceGame => { const day = londonDay(at(d)); return { id: ++id, at: at(d, h), ids: [p], winner: null, dice: { seats: [seat()], daily: { day, score, rolls: rolls ?? dailyRolls(day) } } }; };

test("the Dice King: first winner takes it, and it only moves when the king is beaten", () => {
  const r = reigns([game(1, [1, 2], 0), game(2, [2, 3], 1), game(3, [1, 3], 0), game(4, [1, 2, 3], 2), game(5, [1, 2], 0), game(6, [3, null], 1, { bot: { seat: 1, level: 5 } })]);
  assert.deepEqual(r.map(x => [x.playerId, x.beat, x.defences]), [[1, null, 1], [3, 1, 0]]);
});
test("records: people only, colours need 15 darts, lucky sides need three visits", () => {
  const by = [{ kneel: [4, 12, 200, 90], no_flights: [3, 9, 60, 40] }, { kneel: [2, 6, 200, 100] }] as DiceSaved["by"], cols = [{ corrupt: [30, 500] }, { corrupt: [9, 400] }] as DiceSaved["cols"];
  const r = diceRecords([game(1, [1, 2], 0, { by, cols, seats: [seat(50, 30, 90, { wins: { corrupt: 1 } }), seat(66, 9, 100)], legs: [{ w: 0, c: "corrupt", r: ["kneel"], from: 121, darts: 21 }] }),
    game(2, [2, 1], 0), game(3, [1, null], 0, { bot: { seat: 1, level: 3 }, seats: [seat(140, 30, 180), seat()] }), game(4, [1, 99], 0)], new Set([1, 2]));
  assert.equal(r.games, 2); const p = r.players.find(x => x.id === 1)!; assert.deepEqual([p.played, p.won, p.wins.corrupt], [2, 1, 1]);
  assert.deepEqual([p.lucky!.side, p.lucky!.avg, p.unlucky!.side], ["kneel", 50, "no_flights"]); assert.equal(r.players.find(x => x.id === 2)!.lucky, null);
  assert.deepEqual(r.colours.find(c => c.colour === "corrupt")!.top, [{ id: 1, avg: 50, wins: 1 }]); assert.deepEqual(r.best.finish, { playerId: 1, value: 121, at: at(1).toISOString(), sides: ["kneel"] });
  assert.deepEqual([r.best.visit!.value, r.best.average!.value, r.best.quick!.value], [100, 50, 21]); assert.deepEqual(r.pairs.map(x => [x.a, x.b, x.aWins, x.bWins]), [[1, 2, 1, 1]]);
  assert.equal(diceRecords([], new Set()).king, null);
});
test("the daily: same eight rolls for a day, nothing twice, and different days differ", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 400; i++) { const day = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10), r = dailyRolls(day); assert.deepEqual(r, dailyRolls(day)); assert.equal(new Set(r).size, 8); assert.ok(r.every(k => DICE_SIDES[k] && k !== "counter" && k !== "bonus50")); seen.add(r.join()); }
  assert.ok(seen.size > 390);
});
test("the daily board: best go counts, earliest wins a tie, and made-up days or rolls don't", () => {
  const today = londonDay(at(10)), g = [daily(10, 1, 300, 9), daily(10, 1, 420, 10), daily(10, 2, 420, 11), daily(10, 3, 900, 11, ["kneel"]), daily(9, 2, 500), { ...daily(10, 4, 800), at: at(12) }, daily(8, 2, 100)];
  assert.deepEqual(dailyBoard(g, today).map(b => [b.playerId, b.score, b.goes]), [[1, 420, 2], [2, 420, 1]]); assert.equal(dailyStreak(g, 2, today), 3); assert.equal(dailyStreak(g, 1, today), 1); assert.equal(dailyStreak(g, 2, londonDay(at(11))), 3);
});
test("achievements: wins and leg feats against people, sides seen, and topping a finished day", () => {
  const legs = (c: "noob" | "casual" | "corrupt", r: string[], w = 0) => [{ w, c, r, from: 40, darts: 20 }];
  const f = evaluateDice([game(1, [1, 2], 0, { legs: legs("noob", ["even"]), counts: [{ even: 2 }, { odd: 1 }] }), game(2, [1, 2], 0, { legs: legs("casual", ["off_hand"]), max: [["off_hand"], []] }), game(3, [1, null], 0, { bot: { seat: 1, level: 1 }, legs: legs("corrupt", ["no_flights"]) }),
    game(4, [2, 1], 1, { legs: legs("corrupt", ["kneel"], 1) }), daily(5, 2, 510), daily(5, 1, 100), daily(6, 1, 400)], londonDay(at(6)));
  const a = f.get(1)!, b = f.get(2)!;
  assert.deepEqual(a.metrics, { diceGames: 6, diceWins: 3, diceSides: 1, diceDays: 2 }); assert.equal(a.feats.diceRainbow!.getTime(), at(4).getTime());
  assert.ok(a.feats.diceKneel && a.feats.diceWrongHand && a.feats.diceKing); assert.equal(a.feats.diceNoFlights, undefined, "the bot doesn't count"); assert.equal(a.feats.diceTopDay, undefined);
  assert.ok(b.feats.diceTopDay && b.feats.diceFiveHundred);
});
test("reading saved games back from the database", async () => {
  const pg = new PGlite(), { drizzle } = await import("drizzle-orm/pglite"), { loadDiceGames } = await import("../dice-records-db.ts");
  await pg.exec(`CREATE TABLE practice_sessions (id serial, player1_id int, player2_id int, winner_idx int, created_at timestamptz default now(), game_type_key text, session_data jsonb)`);
  const put = (a: number, b: number | null, w: number | null, sd: object) => pg.query(`INSERT INTO practice_sessions (player1_id, player2_id, winner_idx, game_type_key, session_data) VALUES ($1,$2,$3,'dice_darts',$4)`, [a, b, w, JSON.stringify(sd)]);
  const s2 = [seat(), seat()];
  await put(1, 2, 1, { dice: { seats: s2, rolls: [[0, ["even"]]] } }); await put(1, null, 1, { group: [{ id: 1 }, { id: 2 }, { id: 3 }], winnerId: 3, dice: { seats: [...s2, seat()], counts: [{}], rolls: [[0, ["odd"]]] } });
  await put(1, null, 0, { dice: { seats: s2, counts: [], bot: { seat: 1, level: 4 } } }); await put(4, null, null, { dice: { seats: [seat()], daily: { day: "2027-01-01", score: 5, rolls: [] } } }); await put(1, 2, 0, {});
  const g = await loadDiceGames(drizzle(pg) as never); g.sort((x, y) => x.id - y.id);
  assert.deepEqual(g.map(x => [x.ids, x.winner]), [[[1, 2], 1], [[1, 2, 3], 2], [[1, null], 0], [[4], null]]); assert.ok(g[0].dice.rolls); assert.equal(g[1].dice.rolls, undefined);
});
