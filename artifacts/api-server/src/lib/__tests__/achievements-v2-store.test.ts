import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { syncAll, WELCOME_COINS, LAUNCHED_KEY, type Setting } from "../achievements-v2/store.ts";

const SCHEMA = `
    CREATE TABLE players (id int primary key, name text, career_peak_elo int, eliminations_count int, longest_win_streak int, shift_wars_team_id int);
    CREATE TABLE seasons (id int primary key, start_date timestamptz, end_date timestamptz, is_active boolean, champion_id int);
    CREATE TABLE season_standings (season_id int, player_id int, position int, wins int, losses int, points int, is_champion boolean);
    CREATE TABLE matches (id serial primary key, season_id int, winner_id int, loser_id int, stake int, elo_change int, game_type text, played_at timestamptz,
      winner_darts int, winner_100s int, winner_140s int, winner_170s int, winner_180s int, winner_checkout_attempts int, winner_checkout_hits int,
      loser_darts int, loser_100s int, loser_140s int, loser_170s int, loser_180s int, loser_checkout_attempts int, loser_checkout_hits int);
    CREATE TABLE doubles_teams (id int primary key, season_id int, player1_id int, player2_id int, player3_id int, team_name text, points int, peak_points int, elo int, wins int, losses int, is_eliminated boolean);
    CREATE TABLE doubles_matches (id serial primary key, season_id int, winner_team_id int, loser_team_id int, stake int, elo_change int, game_type text, played_at timestamptz);
    CREATE TABLE doubles_combined_matches (id serial primary key, season_id int, played_at timestamp, solo_team_id int, solo_won boolean, stake int);
    CREATE TABLE doubles_combined_match_sides (id serial primary key, match_id int, team_id int);
    CREATE TABLE doubles_multi_matches (id serial primary key, season_id int, played_at timestamp, winner_team_id int, stake int);
    CREATE TABLE doubles_multi_match_participants (id serial primary key, match_id int, team_id int, is_winner boolean);
    CREATE TABLE shift_wars_matches (id serial primary key, winner_team_id int, loser_team_id int, stake int, played_at timestamptz);
    CREATE TABLE shift_wars_multi_matches (id serial primary key, season_id int, played_at timestamp, winner_team_id int, stake int);
    CREATE TABLE shift_wars_multi_match_participants (id serial primary key, match_id int, team_id int, is_winner boolean);
    CREATE TABLE shift_wars_combined_matches (id serial primary key, played_at timestamp, solo_team_id int, solo_won boolean, stake int);
    CREATE TABLE shift_wars_combined_match_sides (id serial primary key, match_id int, team_id int);
    CREATE TABLE shift_wars_season_history (id serial primary key, season_id int, team_id int, is_champion boolean, recorded_at timestamptz);
    CREATE TABLE practice_sessions (id serial primary key, player1_id int, player2_id int, game_type_key text, game_type_name text, detail text, darts_thrown int, duration_seconds int, session_data jsonb, p1_darts int, p1_score int, p1_180s int, p1_checkout_attempts int, p1_checkout_hits int, p2_darts int, p2_score int, p2_180s int, p2_checkout_attempts int, p2_checkout_hits int, winner_idx int, created_at timestamptz);
    CREATE TABLE master501_runs (id serial primary key, player_id int, tier int, round int, dart_limit int, legs_format int, legs_won int, legs_lost int, result text, completed_at timestamptz);
    CREATE TABLE board_curse_records (player_id int, format text, wins int, losses int);
    CREATE TABLE board_curse_best (player_id int, game_type text, best_visits int, best_streak int);
    CREATE TABLE boss_battle_stats (player_id int, boss_id text, attempts int, wins int, best_seconds int, clean_sweep boolean, highest_ascension int);`;

async function setup() {
  const pg = new PGlite(); const db = drizzle(pg);
  await pg.exec(SCHEMA);
  await pg.exec(`
    INSERT INTO players VALUES (1,'Alice',1100,0,2,null),(2,'Bob',1000,0,0,null),(3,'Cara',1000,0,0,null);
    INSERT INTO seasons VALUES (1,'2026-01-01',null,true,null);
    INSERT INTO matches (season_id,winner_id,loser_id,stake,elo_change,game_type,played_at) VALUES (1,1,2,5,8,'501','2026-01-05');`);
  const store = new Map<string, string>();
  const setting: Setting = { get: async k => store.get(k) ?? null, set: async (k, v) => { store.set(k, v); } };
  const paid: { pid: number; coins: number; detail: string }[] = [];
  const pay = async (pid: number, coins: number, detail: string) => { paid.push({ pid, coins, detail }); };
  return { pg, db, setting, store, paid, pay };
}
const q = async (pg: PGlite, s: string) => (await pg.query<Record<string, unknown>>(s)).rows;

test("launch sync credits history with no coins, pays the welcome bonus once, then live unlocks pay their points", async () => {
  const { pg, db, setting, store, paid, pay } = await setup();
  const told: { pid: number; keys: string[] }[] = [];
  const notify = async (pid: number, list: { key: string; level: number }[]) => { told.push({ pid, keys: list.map(u => `${u.key}:${u.level}`) }); };
  const first = await syncAll(db as never, setting, pay, new Date(), notify);
  assert.equal(told.length, 0, "history credit sends no notifications");
  assert.equal(first.mode, "history"); assert.ok(store.get(LAUNCHED_KEY));
  assert.ok(first.unlocks > 0);
  assert.deepEqual(paid.map(p => p.detail), ["v2:welcome", "v2:welcome"], "Alice (a win) and Bob (a match) get the welcome bonus; Cara has nothing");
  assert.ok(paid.every(p => p.coins === WELCOME_COINS));
  const aliceWins = await q(pg, "SELECT level, value FROM achievement_v2_items WHERE player_id = 1 AND key = 'league-wins'");
  assert.deepEqual(aliceWins, [{ level: 1, value: 1 }]);
  assert.equal((await q(pg, "SELECT count(*)::int AS n FROM achievement_v2_unlocks WHERE source <> 'history' OR coins <> 0 OR seen = false"))[0].n, 0);

  // Nothing new: nothing written, nothing paid
  const again = await syncAll(db as never, setting, pay);
  assert.equal(again.mode, "live"); assert.equal(again.unlocks, 0); assert.equal(again.itemsWritten, 0); assert.equal(paid.length, 2);

  // Alice wins 4 more: league wins reaches level 2 (5 wins) live, paying 20 coins, unseen
  await pg.exec("INSERT INTO matches (season_id,winner_id,loser_id,stake,elo_change,game_type,played_at) SELECT 1,1,3,5,8,'501','2026-01-06'::timestamptz + (g || ' hours')::interval FROM generate_series(1,4) g");
  const live = await syncAll(db as never, setting, pay, new Date(), notify);
  assert.equal(live.mode, "live");
  assert.equal(new Set(told.map(t => t.pid)).size, told.length, "one notification per player per sync");
  assert.ok(told.find(t => t.pid === 1)?.keys.includes("league-wins:2"));
  const winsUnlock = await q(pg, "SELECT level, coins, source, seen FROM achievement_v2_unlocks WHERE player_id = 1 AND key = 'league-wins' ORDER BY level");
  assert.deepEqual(winsUnlock, [{ level: 1, coins: 0, source: "history", seen: true }, { level: 2, coins: 20, source: "live", seen: false }]);
  assert.ok(paid.some(p => p.pid === 1 && p.detail === "v2:league-wins:2" && p.coins === 20));
  const bigNight = paid.find(p => p.pid === 1 && p.detail === "v2:big-night:1");
  assert.equal(bigNight?.coins, 30, "a feat pays its points");
  assert.equal(new Set(paid.map(p => p.detail + p.pid)).size, paid.length, "nothing paid twice");
});

test("levels are never taken away and a deleted match never claws anything back", async () => {
  const { pg, db, setting, pay, paid } = await setup();
  await syncAll(db as never, setting, pay);
  await pg.exec("DELETE FROM matches; INSERT INTO matches (season_id,winner_id,loser_id,stake,elo_change,game_type,played_at) VALUES (1,2,1,5,8,'501','2026-01-07')");
  await syncAll(db as never, setting, pay);
  assert.equal((await q(pg, "SELECT count(*)::int AS n FROM achievement_v2_unlocks WHERE player_id = 1 AND source = 'live'"))[0].n, 0, "Alice gains nothing");
  assert.deepEqual(await q(pg, "SELECT level, value FROM achievement_v2_items WHERE player_id = 1 AND key = 'league-wins'"), [{ level: 1, value: 0 }], "value follows the data, level stays");
  assert.ok(paid.slice(2).every(p => p.pid === 2), "only Bob, for his new win");
});

test("two syncs at once cannot pay the same unlock twice", async () => {
  const { pg, db, setting, pay, paid } = await setup();
  await syncAll(db as never, setting, pay);
  await pg.exec("INSERT INTO matches (season_id,winner_id,loser_id,stake,elo_change,game_type,played_at) SELECT 1,1,3,5,8,'501','2026-01-06'::timestamptz + (g || ' hours')::interval FROM generate_series(1,4) g");
  await Promise.all([syncAll(db as never, setting, pay), syncAll(db as never, setting, pay)]);
  assert.equal(paid.filter(p => p.detail === "v2:league-wins:2").length, 1);
});

test("the page reads the same from saved rows as from a live preview, and hides secrets until earned", async () => {
  const { pg, db, setting, pay } = await setup();
  const { toView, storedStates, liveStates } = await import("../achievements-v2/view.ts");
  await pg.exec("INSERT INTO matches (season_id,winner_id,loser_id,stake,elo_change,game_type,played_at) SELECT 1,1,3,5,8,'501','2026-01-06'::timestamptz + (g || ' hours')::interval FROM generate_series(1,4) g");
  await syncAll(db as never, setting, pay);
  const saved = toView(await storedStates(db as never, 1), 1), live = toView(await liveStates(db as never, 1), 1);
  const strip = (v: typeof saved) => v.areas.map(a => [a.area, a.score, a.tracks.map(t => [t.key, t.value, t.level, t.metal, t.next]), a.feats.map(f => [f.key, !!f.earnedAt]), a.seasonGoals.map(g => [g.key, g.value, g.completed])]);
  assert.deepEqual(strip(saved), strip(live));
  const league = saved.areas.find(a => a.area === "LEAGUE")!;
  const wins = league.tracks.find(t => t.key === "league-wins")!;
  assert.deepEqual([wins.value, wins.level, wins.metal, wins.next], [5, 2, "BRONZE", "Win 10 league matches"]);
  assert.equal(league.feats.find(f => f.key === "back-from-the-brink")?.title, "Secret");
  assert.equal(league.seasonGoals.find(g => g.key === "season-wins")?.value, 5);
  assert.ok(saved.nearly.length > 0 && saved.nearly.every(t => t.progress > 0 && t.progress < 1));
  assert.equal(saved.areas.length, 6);
});

test("a live feat recorded as it happens is awarded, shows as unseen and can be marked seen", async () => {
  const { pg, db, setting, pay, paid } = await setup();
  const { recordLiveFeat } = await import("../achievements-v2/store.ts");
  const { unseenUnlocks, markSeen } = await import("../achievements-v2/view.ts");
  await syncAll(db as never, setting, pay);                    // launch
  await recordLiveFeat(db as never, 1, "backFromBrink", new Date("2026-01-08T20:00:00Z"));
  await recordLiveFeat(db as never, 1, "backFromBrink", new Date("2026-01-09T20:00:00Z"));   // once only
  await syncAll(db as never, setting, pay);
  assert.ok(paid.some(p => p.pid === 1 && p.detail === "v2:back-from-the-brink:1" && p.coins === 80));
  const unseen = await unseenUnlocks(db as never, 1);
  assert.ok(unseen.some(u => u.key === "back-from-the-brink" && u.coins === 80));
  await markSeen(db as never, 1, unseen.map(u => u.id));
  assert.equal((await unseenUnlocks(db as never, 1)).length, 0);
  assert.equal((await q(pg, "SELECT count(*)::int AS n FROM achievement_v2_live"))[0].n, 1);
});

test("keys added to the catalogue after launch are credited from history: no coins, no notification, already seen", async () => {
  const { pg, db, setting, store, paid, pay } = await setup();
  store.set(LAUNCHED_KEY, "2026-01-01");
  // A Burns Night win: League wins (existing) and Burns Night (added Nov 2026) both unlock
  await pg.exec("INSERT INTO matches (season_id,winner_id,loser_id,stake,elo_change,game_type,played_at) VALUES (1,1,3,5,8,'501','2026-01-25T19:00:00Z')");
  const told: string[] = [];
  const r = await syncAll(db as never, setting, pay, new Date(), async (_pid, list) => { told.push(...list.map(u => u.key)); });
  assert.equal(r.mode, "live");
  const rows = await q(pg, "SELECT key, source, coins, seen FROM achievement_v2_unlocks WHERE player_id = 1 AND key IN ('league-wins', 'burns-night') ORDER BY key");
  assert.deepEqual(rows.map(x => [x.key, x.source, x.coins, x.seen]), [["burns-night", "history", 0, true], ["league-wins", "live", 10, false]]);
  assert.ok(told.includes("league-wins") && !told.includes("burns-night"));
  assert.ok(!paid.some(p => p.detail.startsWith("v2:burns-night")));
  // the next sync treats it like any other key
  const known = await q(pg, "SELECT count(*)::int AS n FROM achievement_v2_catalogue_keys WHERE key = 'burns-night'");
  assert.equal(known[0].n, 1);
});

test("everyone in a practice game gets the progress: past games once with no coins, new ones paid as normal", async () => {
  const { pg, db, setting, pay, paid } = await setup();
  await pg.exec("DELETE FROM practice_sessions");
  await syncAll(db as never, setting, pay);
  // As it was on 29 Dec 2026: launched, Player 2's and group players' games never counted.
  await pg.exec("INSERT INTO practice_sessions (player1_id,player2_id,game_type_key,p1_darts,p1_score,p2_darts,p2_score,p2_180s,winner_idx,created_at) SELECT 1,2,'501_double_out',30,501,30,480,1,1,'2026-01-08'::timestamptz + (g||' hours')::interval FROM generate_series(1,6) g");
  const store = await import("../achievements-v2/store.ts");
  await setting.set(store.PRACTICE_EVERYONE_KEY, "");
  const before = paid.length, told: number[] = [];
  await syncAll(db as never, setting, pay, new Date(), async pid => { told.push(pid); });
  const bob = async () => (await q(pg, "SELECT key, level, coins, source FROM achievement_v2_unlocks WHERE player_id = 2 AND key IN ('practice-sessions','practice-wins','practice-180s') ORDER BY key, level"));
  assert.deepEqual((await bob()).map((r: any) => [r.key, r.level, r.coins, r.source]), [["practice-180s", 1, 0, "history"], ["practice-180s", 2, 0, "history"], ["practice-sessions", 1, 0, "history"], ["practice-wins", 1, 0, "history"]]);
  assert.equal(paid.length, before, "no coins for the catch-up"); assert.deepEqual(told, [], "and no notifications");
  // Next: a group game, won by Carol who wasn't picked first, and enough for Bob's next session level.
  await pg.exec(`INSERT INTO practice_sessions (player1_id,game_type_key,winner_idx,session_data,created_at) SELECT 1,'killer',1,'{"winnerId":3,"group":[{"id":1,"name":"A"},{"id":2,"name":"B"},{"id":3,"name":"C"}]}','2026-01-09'::timestamptz + (g||' hours')::interval FROM generate_series(1,5) g`);
  await syncAll(db as never, setting, pay);
  assert.ok(paid.some(p => p.pid === 2 && p.detail === "v2:practice-sessions:2"), "Bob is paid for new games");
  assert.ok(paid.some(p => p.pid === 3 && p.detail === "v2:practice-wins:1"), "the group winner gets the wins");
  assert.ok(!paid.some(p => p.pid === 1 && p.detail === "v2:practice-wins:1"), "Player 1 doesn't");
});
