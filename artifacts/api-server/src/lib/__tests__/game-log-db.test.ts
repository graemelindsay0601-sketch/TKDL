import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { sql } from "drizzle-orm";

import { bringIn, save, setup } from "../game-log-store.ts";

test("past games come in once, with the darts that belong to them, and a resend isn't kept twice", async () => {
  const pg = new PGlite(), db = drizzle(pg) as never as Parameters<typeof save>[0];
  await pg.exec(`
    CREATE TABLE players (id int primary key, name text); INSERT INTO players VALUES (1,'Graeme'),(2,'Sean');
    CREATE TABLE arcade_runs (id serial, player_id int, mode text, game_type text, opponent_label text, outcome text, elapsed_seconds int, visits int, streak int, played_at timestamptz);
    INSERT INTO arcade_runs (player_id,mode,game_type,opponent_label,outcome,visits,played_at) VALUES (1,'boss_battle','501','The Baron','win',12,'2026-11-01T10:00:00Z'),(2,'board_curse','cricket',null,'loss',9,'2026-11-02T10:00:00Z'),(2,'something_else','x',null,'win',1,'2026-11-02T10:00:00Z');
    CREATE TABLE shadow_game_darts (id serial, source text, ref text, player_id int, game_type_key text, game_type_name text, darts int, score int, s180 int, checkout_hits int, checkout_attempts int, dart_log jsonb, created_at timestamptz, removed_at timestamptz);
    INSERT INTO shadow_game_darts (source,ref,player_id,game_type_key,game_type_name,darts,score,s180,checkout_hits,checkout_attempts,dart_log,created_at) VALUES
      ('boss_battle','a',1,'501','Boss',18,501,2,1,3,'[{"seg":20}]','2026-11-01T09:59:55Z'),('boss_battle','b',1,'501','Boss',99,501,0,1,3,'[]','2026-11-01T12:00:00Z'),('career','c',2,'501_double_out','Career 501',24,501,0,1,2,'[]','2026-11-03T10:00:00Z');
    CREATE TABLE card_clash_matches (match_id uuid default gen_random_uuid(), game_mode text, player_1_id int, player_2_id int, winner_id int, is_mock int, created_at timestamptz);
    INSERT INTO card_clash_matches (game_mode,player_1_id,player_2_id,winner_id,is_mock,created_at) VALUES ('501',1,2,2,0,'2026-11-04T10:00:00Z'),('501',1,2,1,1,'2026-11-04T10:00:00Z');`);
  assert.equal(await setup(db as never), 4); assert.equal(await setup(db as never), null);
  const all = (await db.execute(sql`SELECT source, seats, winner, stats, data FROM game_log ORDER BY created_at`)).rows as { source: string; winner: number; stats: ({ darts: number } | null)[] | null; seats: { id: number | null; name: string }[] }[];
  assert.deepEqual(all.map(r => r.source), ["boss_battle", "board_curse", "career", "card_clash"]);
  assert.equal(all[0].stats?.[0]?.darts, 18, "its own darts, not the game two hours later"); assert.equal(all[0].seats[1].name, "The Baron"); assert.equal(all[0].winner, 0);
  assert.equal(all[1].stats, null); assert.equal(all[1].winner, 1); assert.equal(all[3].winner, 1);
  await bringIn(db); assert.equal(((await db.execute(sql`SELECT count(*)::int c FROM game_log`)).rows[0] as { c: number }).c, 4);
  const g = { ref: "match:abcd", source: "league", key: "501", name: "501", seats: [{ id: 1, name: "Graeme" }], winner: 0, detail: null, seconds: null, stats: null, data: {}, at: null };
  assert.equal(await save(db, g), true); assert.equal(await save(db, g), false);
});
