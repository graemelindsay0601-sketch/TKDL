import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { canDeleteSession, deleteSession } from "../practice-delete.ts";

test("who can delete: the admin any, a player only a game that's theirs alone", () => {
  const me = { playerId: 1, isAdmin: false }, solo = { player1_id: 1, player2_id: null, session_data: null };
  assert.equal(canDeleteSession(solo, me), true); assert.equal(canDeleteSession(solo, { playerId: 2, isAdmin: false }), false); assert.equal(canDeleteSession(solo, { playerId: null, isAdmin: false }), false);
  assert.equal(canDeleteSession({ ...solo, player2_id: 2 }, me), false); assert.equal(canDeleteSession({ ...solo, player2_id: 2 }, { playerId: 9, isAdmin: true }), true);
  assert.equal(canDeleteSession({ ...solo, session_data: { mode: "tour" } }, { playerId: 9, isAdmin: true }), false); assert.equal(canDeleteSession({ ...solo, session_data: { group: [{ id: 1 }, { id: 3 }] } }, me), false);
});
test("a deleted game leaves the stats and a copy is kept", async () => {
  const pg = new PGlite(), db = drizzle(pg) as never;
  await pg.exec("CREATE TABLE practice_sessions (id int primary key, player1_id int, player2_id int, p1_darts int, session_data jsonb); INSERT INTO practice_sessions VALUES (1,1,null,30,'{\"a\":1}'),(2,1,2,40,null); CREATE TABLE shadow_practice_x01_quarantine (practice_session_id int); INSERT INTO shadow_practice_x01_quarantine VALUES (1),(2)");
  const me = { playerId: 1, isAdmin: false };
  assert.equal(await deleteSession(db, 2, me), "refused"); assert.equal(await deleteSession(db, 1, me), "deleted"); assert.equal(await deleteSession(db, 1, me), "missing");
  assert.deepEqual((await pg.query("SELECT id FROM practice_sessions")).rows, [{ id: 2 }]);
  assert.deepEqual((await pg.query("SELECT practice_session_id p FROM shadow_practice_x01_quarantine")).rows, [{ p: 2 }]);
  assert.deepEqual((await pg.query("SELECT session->>'p1_darts' d, deleted_by b FROM practice_sessions_deleted")).rows, [{ d: "30", b: 1 }]);
});
