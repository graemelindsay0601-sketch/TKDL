import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { checkStats, correctOldStats, correctStats, restoreStats } from "../stat-check.ts";

const visit = (by: "W" | "L", score: number, n = 3) => ({ by, score, left: 0, n });
// Winner: 180, 100, 60, 121 (4 visits, 12 darts). Loser: 140, 45, 0 (9 darts).
const LEGS = JSON.stringify([{ leg: 1, visits: [visit("W", 180), visit("L", 140), visit("W", 100), visit("L", 45), visit("W", 60), visit("L", 0), visit("W", 121)] }]);
const NIGHT = (darts: string, s180: string) => JSON.stringify({ enteredBy: "x", legs: [{ leg: 1, w: 0, v: [[0, 180, 321, 3], [1, 60, 441, 3], [0, 100, 221, 3], [1, 100, 341, 3]] }],
  summary: { kind: "x01", rows: [{ label: "3-dart average", a: "153.3", b: "80.0", better: "high" }, { label: "Darts thrown", a: darts, b: "6" }, { label: "100+", a: "2", b: "1" }, { label: "180s", a: s180, b: "0" }, { label: "Checkouts", a: "1/2 · 50%", b: "–" }] } });

async function setup() {
  const pg = new PGlite();
  await pg.exec(`
    CREATE TABLE matches (id int primary key, winner_name text, loser_name text, played_at timestamptz default now(),
      winner_darts int, winner_100s int, winner_140s int, winner_170s int, winner_180s int, loser_darts int, loser_100s int, loser_140s int, loser_170s int, loser_180s int);
    CREATE TABLE match_legs (match_id int primary key, legs jsonb, source text);
    CREATE TABLE tournaments (id int primary key, name text);
    CREATE TABLE tournament_entries (id int primary key, display_name text);
    CREATE TABLE tournament_fixtures (id int primary key, tournament_id int, side_a_entry_id int, side_b_entry_id int, result_stats jsonb, played_at timestamptz);
    CREATE TABLE tournament_nights (id int primary key, fixture_id int, stats jsonb, played_at timestamptz default now());
    INSERT INTO matches VALUES
      (1,'Sean','Graeme',now(),12,3,1,1,1,9,1,1,0,0),
      (2,'Sean','Graeme',now(),15,4,2,2,2,9,1,1,0,0),
      (3,'Sean','Graeme',now(),9,3,1,1,2,9,1,1,0,0),
      (4,'Sean','Graeme',now(),15,4,2,NULL,2,9,1,1,NULL,0),
      (5,'Sean','Graeme',now(),99,9,9,9,9,9,1,1,0,0);
    INSERT INTO match_legs VALUES (1,'${LEGS}','scorer'),(2,'${LEGS}','scorer'),(3,'${LEGS}','scorer'),(4,'${LEGS}','scorer'),(5,'${LEGS}','rebuilt');
    INSERT INTO tournaments VALUES (1,'Darts Night'); INSERT INTO tournament_entries VALUES (1,'Ryan'),(2,'Cavan');
    INSERT INTO tournament_fixtures VALUES (1,1,1,2,'${NIGHT("9", "2")}',now()),(2,1,1,2,NULL,now());
    INSERT INTO tournament_nights VALUES (7,2,'${NIGHT("6", "1")}'),(8,2,'${NIGHT("12", "3")}');`);
  return { pg, db: drizzle(pg) as never };
}
const col = async (pg: PGlite, id: number) => (await pg.query("SELECT winner_darts d, winner_100s h, winner_170s o, winner_180s m, loser_darts ld FROM matches WHERE id=$1", [id])).rows[0];

test("finds totals that are too high, leaves alone what Undo can't explain, and looking changes nothing", async () => {
  const { pg, db } = await setup(), r = await checkStats(db);
  assert.deepEqual([r.checkedLeague, r.checkedTournament, r.corrected], [4, 3, 0]);
  assert.deepEqual(r.issues.map(i => [i.key, i.fixable]).sort(), [["fixture:1", true], ["match:2", true], ["match:3", false], ["match:4", true], ["night:8", true]]);
  assert.deepEqual(await col(pg, 2), { d: 15, h: 4, o: 2, m: 2, ld: 9 });
});
test("corrects only what was picked; blanks stay blank; putting back is exact", async () => {
  const { pg, db } = await setup();
  assert.deepEqual((await correctStats(db, ["match:2", "match:3", "match:4", "fixture:1", "nonsense", "match:999", "match:2"])).corrected, ["match:2", "match:4", "fixture:1"]);
  assert.deepEqual(await col(pg, 2), { d: 12, h: 3, o: 1, m: 1, ld: 9 });
  assert.deepEqual(await col(pg, 4), { d: 12, h: 3, o: null, m: 1, ld: 9 });
  assert.deepEqual(await col(pg, 3), { d: 9, h: 3, o: 1, m: 2, ld: 9 });
  const st = (await pg.query<{ s: any }>("SELECT result_stats s FROM tournament_fixtures WHERE id=1")).rows[0].s;
  assert.deepEqual(st.summary.rows.map((x: any) => x.a), ["140.0", "6", "2", "1", "1/2 · 50%"]);
  assert.equal(st.enteredBy, "x"); assert.equal(st.summary.rows[0].better, "high"); assert.equal(st.legs.length, 1);
  const after = await checkStats(db);
  assert.deepEqual(after.issues.map(i => i.key).sort(), ["match:3", "night:8"]); assert.equal(after.corrected, 3);
  assert.equal(await restoreStats(db), 3);
  assert.deepEqual(await col(pg, 4), { d: 15, h: 4, o: null, m: 2, ld: 9 });
  assert.deepEqual((await pg.query<{ s: any }>("SELECT result_stats s FROM tournament_fixtures WHERE id=1")).rows[0].s, JSON.parse(NIGHT("9", "2")));
  assert.equal((await checkStats(db)).corrected, 0);
});
test("start-up corrects everything it can by itself, once", async () => {
  const { pg, db } = await setup();
  assert.deepEqual(await correctOldStats(db), { checked: 7, corrected: 4, leftAlone: 1 });
  assert.deepEqual(await col(pg, 2), { d: 12, h: 3, o: 1, m: 1, ld: 9 });
  assert.deepEqual(await correctOldStats(db), { checked: 7, corrected: 0, leftAlone: 1 });
});
