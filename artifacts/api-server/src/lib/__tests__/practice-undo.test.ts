import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { syncAll, type Setting } from "../achievements-v2/store.ts";
import { deleteSession } from "../practice-delete.ts";
import { ensureAwardTables, recordAward, sessionPeople, undoSession, undoWaiting } from "../practice-undo.ts";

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
const MORE = `
  CREATE TABLE player_currency (player_id int primary key, card_points int default 0, lifetime_coins_earned int default 0, updated_at timestamptz);
  CREATE TABLE currency_transactions (id serial primary key, player_id int, delta int, balance_after int, reason text, detail text, created_at timestamptz default now());
  CREATE TABLE daily_challenges (id int primary key, reward_coins int, reward_pack_tokens int, requirement_type text, requirement_value int);
  CREATE TABLE weekly_challenges (id int primary key, reward_coins int, reward_pack_tokens int, requirement_type text, requirement_value int);
  CREATE TABLE player_daily_challenges (id serial primary key, player_id int, challenge_id int, progress int, is_completed boolean, completed_at timestamp, date_assigned timestamp, created_at timestamp, updated_at timestamp);
  CREATE TABLE player_weekly_challenges (id serial primary key, player_id int, challenge_id int, progress int, is_completed boolean, completed_at timestamp, week_number int, week_year int, created_at timestamp, updated_at timestamp);
  CREATE TABLE player_cosmetics (id serial primary key, player_id int, cosmetic_id text, purchased_at timestamptz default now());
  CREATE TABLE notifications (id serial primary key, player_id int, type text, dedupe_key text, created_at timestamptz default now());
  ALTER TABLE players ADD COLUMN equipped_frame_id text;
  INSERT INTO daily_challenges VALUES (1,30,1,'total_games_played',2); INSERT INTO weekly_challenges VALUES (1,100,0,'total_games_played',50);
  INSERT INTO players (id,name) VALUES (1,'Graeme'),(2,'Sean'); INSERT INTO player_currency VALUES (1,0,0,null),(2,0,0,null); INSERT INTO seasons VALUES (1,now() - interval '40 days',null,true,null);`;
type Game = { key: string; darts: number; score: number; s180: number; att: number; hits: number; won: boolean; two?: boolean; hoursAgo: number };
async function world() {
  const pg = new PGlite(); await pg.exec(SCHEMA + MORE); const db = drizzle(pg) as never;
  const store = new Map<string, string>(), setting: Setting = { get: async k => store.get(k) ?? null, set: async (k, v) => { store.set(k, v); } };
  const pay = async (pid: number, coins: number, detail: string, reason = "achievement") => { await pg.query("UPDATE player_currency SET card_points = card_points + $2, lifetime_coins_earned = lifetime_coins_earned + $2 WHERE player_id = $1", [pid, coins]);
    await pg.query("INSERT INTO currency_transactions (player_id, delta, reason, detail) VALUES ($1,$2,$3,$4)", [pid, coins, reason, detail]); };
  const sync = () => syncAll(db, setting, pay);
  await ensureAwardTables(db); await sync(); // the launch, with nothing played
  const play = async (g: Game) => {
    const id = Number((await pg.query<{ id: number }>(`INSERT INTO practice_sessions (player1_id,player2_id,game_type_key,winner_idx,p1_darts,p1_score,p1_180s,p1_checkout_attempts,p1_checkout_hits,p2_darts,p2_score,p2_180s,p2_checkout_attempts,p2_checkout_hits,created_at)
      VALUES (1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,3,1,now() - $11 * interval '1 hour') RETURNING id`, [g.two ? 2 : null, g.key, g.won ? 0 : 1, g.darts, g.score, g.s180, g.att, g.hits, g.two ? 30 : null, g.two ? 501 : null, g.hoursAgo])).rows[0].id);
    for (const p of [1, ...(g.two ? [2] : [])]) { const won = p === 1 ? g.won : !g.won; if (won) await pay(p, 10, "Practice win", "match_win"); await recordAward(db, id, p, { coins: won ? 10 : 0, daily: [], weekly: [] }); }
    await sync(); return id;
  };
  const state = async () => ({
    levels: (await pg.query("SELECT player_id, key, level, value, earned_at IS NOT NULL e FROM achievement_v2_items WHERE key NOT IN ('practice-checkout-rate', 'shadow-level') AND (level > 0 OR value > 0) ORDER BY 1, 2")).rows,
    seasons: (await pg.query("SELECT player_id, key, season_id, value, completed FROM achievement_v2_seasons WHERE value > 0 OR completed > 0 ORDER BY 1, 2, 3")).rows,
    unlocks: (await pg.query("SELECT player_id, key, level, season_id, coins FROM achievement_v2_unlocks WHERE key NOT IN ('practice-checkout-rate', 'shadow-level') ORDER BY 1, 2, 3, 4")).rows,
  });
  const coins = async (p = 1) => (await pg.query<{ c: number; l: number }>("SELECT card_points c, lifetime_coins_earned l FROM player_currency WHERE player_id = $1", [p])).rows[0];
  const remove = async (id: number) => { assert.equal(await deleteSession(db, id, { playerId: 1, isAdmin: true }), "deleted"); return undoSession(db, id); };
  return { pg, db, play, sync, state, coins, remove };
}
const real: Game = { key: "501_double_out", darts: 60, score: 900, s180: 0, att: 6, hits: 1, won: false, hoursAgo: 30 };
const mock: Game = { key: "501_double_out", darts: 45, score: 2505, s180: 12, att: 11, hits: 11, won: true, hoursAgo: 0 };

test("a mock game's trophies, levels and coins all go, and the real ones stay", async () => {
  const a = await world(), b = await world();
  for (const w of [a, b]) for (let i = 0; i < 4; i++) await w.play({ ...real, hoursAgo: 30 - i });
  const before = await a.coins(), id = await a.play(mock), high = await a.coins();
  assert.ok(high.c > before.c + 100, "the mock game paid out");
  const [u] = (await a.remove(id))!; assert.ok(u.trophies > 3); assert.equal(u.coins, high.c - before.c);
  assert.deepEqual(await a.coins(), before); assert.deepEqual(await a.state(), await b.state());
  await a.sync(); assert.deepEqual(await a.coins(), before, "the next sync doesn't hand them back"); assert.deepEqual(await a.state(), await b.state());
  assert.equal(await undoSession(a.db, id), null, "only once"); assert.deepEqual(await a.coins(), before);
});
test("whatever the games and whichever one goes, it ends as if that game was never played", async () => {
  let seed = 7; const r = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const keys = ["501_double_out", "cricket", "halve_it", "301_double_out", "bobs_27", "killer"];
  for (let round = 0; round < 12; round++) {
    const games: Game[] = Array.from({ length: 9 }, (_, i) => ({ key: keys[r(keys.length)], darts: 15 + r(200), score: 300 + r(4000), s180: r(5) === 0 ? r(6) : 0, att: r(12), hits: 0, won: r(2) === 0, two: r(3) === 0, hoursAgo: (9 - i) * (3 + r(9)) })).map(g => ({ ...g, hits: r(g.att + 1) }));
    // Times only ever move forward, as they do in life.
    let h = 400; for (const g of games) { h -= 1 + r(40); g.hoursAgo = Math.max(h, 0); }
    const gone = r(9), a = await world(), b = await world(); let id = 0;
    for (const [i, g] of games.entries()) { const x = await a.play(g); if (i === gone) id = x; else await b.play(g); }
    await a.remove(id); await a.sync();
    assert.deepEqual(await a.state(), await b.state(), `round ${round}`);
    // The checkout rate and Shadow level go up and down with every game, so their steps can differ. Everything else about the coins can't.
    const rest = async (w: typeof a, p: number) => (await w.coins(p)).l - Number((await w.pg.query<{ n: number }>("SELECT COALESCE(SUM(coins),0)::int n FROM achievement_v2_unlocks WHERE player_id = $1", [p])).rows[0].n);
    for (const p of [1, 2]) assert.equal(await rest(a, p), await rest(b, p));
  }
});
test("a game from before awards were recorded: its win coins and challenge are found by time", async () => {
  const w = await world(), id = await w.play({ ...mock, s180: 0 }); await w.pg.exec("DELETE FROM practice_session_awards");
  await w.pg.exec(`INSERT INTO player_daily_challenges (player_id,challenge_id,progress,is_completed,completed_at,date_assigned,created_at) VALUES (1,1,2,true,now(),now(),now() - interval '1 minute');
    INSERT INTO player_weekly_challenges (player_id,challenge_id,progress,is_completed,week_number,week_year,created_at) VALUES (1,1,7,false,extract(week from now())::int,extract(isoyear from now())::int,now() - interval '1 minute');
    UPDATE player_currency SET card_points = card_points + 80, lifetime_coins_earned = lifetime_coins_earned + 80 WHERE player_id = 1`);
  await w.remove(id); assert.deepEqual(await w.coins(), { c: 0, l: 0 });
  assert.deepEqual((await w.pg.query("SELECT progress, is_completed FROM player_daily_challenges")).rows, [{ progress: 1, is_completed: false }]); assert.deepEqual((await w.pg.query("SELECT progress FROM player_weekly_challenges")).rows, [{ progress: 6 }]);
});
test("coins already spent leave the balance at nothing, not below; one deleted earlier is caught up", async () => {
  const w = await world(), id = await w.play(mock); await w.pg.exec("UPDATE player_currency SET card_points = 5 WHERE player_id = 1");
  assert.equal(await deleteSession(w.db, id, { playerId: 1, isAdmin: false }), "deleted");
  assert.equal(await undoWaiting(w.db), 1); assert.equal(await undoWaiting(w.db), 0);
  assert.deepEqual(await w.coins(), { c: 0, l: 0 }); assert.equal((await w.state()).unlocks.length, 0);
});
test("a checkout rate that was really reached is kept after it drops", async () => {
  const w = await world(); await w.play({ ...real, att: 100, hits: 60, hoursAgo: 60 }); const mid = await w.play({ ...real, att: 0, hits: 0, hoursAgo: 40 }); await w.play({ ...real, att: 100, hits: 5, hoursAgo: 10 });
  const lvl = async () => (await w.pg.query<{ level: number }>("SELECT level FROM achievement_v2_items WHERE player_id = 1 AND key = 'practice-checkout-rate'")).rows[0].level;
  const was = await lvl(); assert.ok(was > 1); await w.pg.exec("UPDATE achievement_v2_unlocks SET created_at = now() - interval '39 hours' WHERE key = 'practice-checkout-rate'");
  await w.remove(mid); assert.equal(await lvl(), was);
});
test("who was in it and who won: two players, and a group", () => {
  const s = { player1_id: 1, player2_id: 2, winner_idx: 1, p1_score: 90, p2_score: 501, session_data: null };
  assert.deepEqual(sessionPeople(s), [{ id: 1, won: false, score: 90 }, { id: 2, won: true, score: 501 }]);
  assert.deepEqual(sessionPeople({ ...s, player2_id: null, session_data: { group: [{ id: 1 }, { id: 3 }], winnerId: 3 } }).map(p => [p.id, p.won]), [[1, false], [3, true]]);
});
