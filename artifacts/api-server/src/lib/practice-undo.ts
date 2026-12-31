/**
 * Taking back what a deleted Practice game gave (Graeme, 31 Dec 2026: "I don't want false stats"): its coins, its challenge
 * progress, and every trophy that isn't earned without it.
 *
 * Trophies are worked out again from the games that are left. One goes only if it was unlocked after the deleted game was
 * played and the remaining games don't earn it, now or on the day it was unlocked (a checkout rate goes up and down, and a
 * level once earned is kept). If a later game earns it again, the normal sync gives it back and pays it as new.
 *
 * Runs once per game: the change and `undone_at` are saved together. A game deleted before this existed is caught up at start-up.
 */
import { sql } from "drizzle-orm";
import { areaFacts, loadAreas, type AreaData, type Exec } from "./achievements-v2/report.ts";
import { evaluate, catalogueFor, type AchievementState } from "./achievements-v2/evaluate.ts";
import { CATALOGUE } from "./achievements-v2/catalogue.ts";
import { ensureTables } from "./achievements-v2/store.ts";
import { challengeCoins, challengeTypes, practiceMode } from "./challenge-types.ts";
import { LEGEND_UNLOCK } from "./shadow-extras.ts";
import { getIsoWeekNumber, getIsoWeekYear } from "./iso-week.ts";

type Tx = Exec;
type Db = Exec & { transaction: <T>(f: (tx: Tx) => Promise<T>) => Promise<T> };
type Session = { id: number; player1_id: number | null; player2_id: number | null; winner_idx: number | null; game_type_key: string | null; p1_score: number | null; p2_score: number | null; created_at: string; session_data: Record<string, unknown> | null };
export type Undone = { playerId: number; coins: number; trophies: number }[];

const ensured = new WeakSet<object>();
export async function ensureAwardTables(db: Exec) {
  if (ensured.has(db)) return;
  await db.execute(sql`CREATE TABLE IF NOT EXISTS practice_sessions_deleted (id INTEGER PRIMARY KEY, session JSONB NOT NULL, deleted_by INTEGER, deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.execute(sql`ALTER TABLE practice_sessions_deleted ADD COLUMN IF NOT EXISTS undone_at TIMESTAMPTZ`);
  // What each game gave, so taking it back is exact. Games from before this are matched by time in the coin history.
  await db.execute(sql`CREATE TABLE IF NOT EXISTS practice_session_awards (session_id INTEGER NOT NULL, player_id INTEGER NOT NULL, coins INTEGER NOT NULL DEFAULT 0, daily INTEGER[] NOT NULL DEFAULT '{}', weekly INTEGER[] NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (session_id, player_id))`);
  ensured.add(db);
}
const ints = (l: number[]) => sql.raw(`'{${l.filter(Number.isSafeInteger).join(",")}}'::int[]`);
export async function recordAward(db: Exec, sessionId: number, playerId: number, a: { coins: number; daily: number[]; weekly: number[] }) {
  await db.execute(sql`INSERT INTO practice_session_awards (session_id, player_id, coins, daily, weekly) VALUES (${sessionId}, ${playerId}, ${a.coins}, ${ints(a.daily)}, ${ints(a.weekly)}) ON CONFLICT DO NOTHING`);
}

/** Everyone in the game, whether they won, and the score their challenges saw: the same reading as when it was saved (routes/practice.ts). */
export function sessionPeople(s: Pick<Session, "player1_id" | "player2_id" | "winner_idx" | "p1_score" | "p2_score" | "session_data">): { id: number; won: boolean; score: number }[] {
  const g = (s.session_data as { group?: { id?: unknown }[]; winnerId?: unknown } | null) ?? {};
  const group = Array.isArray(g.group) ? g.group.map(x => Number(x?.id)).filter(n => Number.isSafeInteger(n) && n > 0) : [], groupWinner = group.length ? Number(g.winnerId) : null;
  return [...new Set([s.player1_id, s.player2_id, ...group].map(Number).filter(n => Number.isSafeInteger(n) && n > 0))]
    .map(id => ({ id, won: groupWinner !== null ? id === groupWinner : id === s.player1_id ? s.winner_idx === 0 : s.winner_idx === 1, score: Number((id === s.player1_id ? s.p1_score : id === s.player2_id ? s.p2_score : 0) ?? 0) }));
}

/** The achievements a practice game can feed: the Practice ones, and Dice Darts. */
const FED = new Map(CATALOGUE.filter(d => d.area === "PRACTICE" || (d.kind !== "SEASON" && d.dice)).map(d => [d.key, d]));
function states(data: AreaData, playerId: number, upTo?: Date): Map<string, AchievementState> {
  const mine = data.practice.get(playerId) ?? [];
  const facts = areaFacts(upTo ? { ...data, practice: new Map([[playerId, mine.filter(s => s.createdAt <= upTo)]]) } : data, playerId, upTo);
  const out = new Map<string, AchievementState>();
  for (const area of ["PRACTICE", "MODES"] as const) { const f = facts[area]; if (f) for (const s of evaluate(catalogueFor(area), f)) if (FED.has(s.key)) out.set(s.key, s); }
  return out;
}
const held = (s: AchievementState | undefined, seasonId: number): number => !s ? 0 : s.kind === "TRACK" ? s.level : s.kind === "FEAT" ? (s.earnedAt ? 1 : 0) : s.perSeason.find(p => p.seasonId === seasonId)?.completed ?? 0;
const value = (s: AchievementState | undefined): number => (!s ? 0 : s.kind === "TRACK" ? s.value : s.kind === "FEAT" ? (s.earnedAt ? 1 : 0) : 0);

/** Undo one deleted game. Null when it has been done already. The game must be out of practice_sessions by now. */
export async function undoSession(db: Db, id: number): Promise<Undone | null> {
  await ensureAwardTables(db); await ensureTables(db as never);
  const row = (await db.execute(sql`SELECT session FROM practice_sessions_deleted WHERE id = ${id} AND undone_at IS NULL`)).rows[0];
  if (!row) return null;
  const s = row.session as Session, savedAt = new Date(s.created_at), people = sessionPeople(s), data = await loadAreas(db);
  const plans: { id: number; won: boolean; score: number; now: Map<string, AchievementState>; gone: { id: number; key: string; level: number; seasonId: number }[] }[] = [];
  for (const p of people) {
    const now = states(data, p.id), rows = (await db.execute(sql`SELECT id, key, level, season_id, coins, created_at FROM achievement_v2_unlocks WHERE player_id = ${p.id} AND created_at >= ${savedAt.toISOString()}::timestamptz ORDER BY level`)).rows;
    const gone = rows.filter(u => FED.has(String(u.key))).filter(u => Number(u.level) > held(now.get(String(u.key)), Number(u.season_id)))
      .filter(u => Number(u.level) > held(states(data, p.id, new Date(String(u.created_at))).get(String(u.key)), Number(u.season_id)))
      .map(u => ({ id: Number(u.id), key: String(u.key), level: Number(u.level), seasonId: Number(u.season_id) }));
    plans.push({ ...p, now, gone });
  }
  return db.transaction(async tx => {
    const [mine] = (await tx.execute(sql`SELECT id FROM practice_sessions_deleted WHERE id = ${id} AND undone_at IS NULL FOR UPDATE`)).rows;
    if (!mine) return null;
    const out: Undone = [];
    for (const p of plans) {
      let coins = 0;
      for (const g of p.gone) {
        const [u] = (await tx.execute(sql`DELETE FROM achievement_v2_unlocks WHERE id = ${g.id} RETURNING coins`)).rows; if (!u) continue;
        coins += Number(u.coins);
        if (FED.get(g.key)!.kind === "SEASON") await tx.execute(sql`UPDATE achievement_v2_seasons SET completed = LEAST(completed, ${g.level - 1}), updated_at = NOW() WHERE player_id = ${p.id} AND key = ${g.key} AND season_id = ${g.seasonId}`);
        else await tx.execute(sql`UPDATE achievement_v2_items SET level = LEAST(level, ${g.level - 1}), earned_at = NULL, value = CASE WHEN kind = 'FEAT' THEN 0 ELSE value END, updated_at = NOW() WHERE player_id = ${p.id} AND key = ${g.key}`);
      }
      // The progress bars, which the sync leaves alone for somebody with no games left at all.
      for (const it of (await tx.execute(sql`SELECT key, value FROM achievement_v2_items WHERE player_id = ${p.id}`)).rows) {
        const d = FED.get(String(it.key)), v = value(p.now.get(String(it.key))); if (d?.kind === "TRACK" && v !== Number(it.value)) await tx.execute(sql`UPDATE achievement_v2_items SET value = ${v}, updated_at = NOW() WHERE player_id = ${p.id} AND key = ${d.key}`);
      }
      // One it shares with a later game stays, dated to that game.
      for (const st of p.now.values()) if (st.kind === "FEAT" && st.earnedAt) await tx.execute(sql`UPDATE achievement_v2_items SET earned_at = ${st.earnedAt.toISOString()}::timestamptz WHERE player_id = ${p.id} AND key = ${st.key} AND earned_at < ${st.earnedAt.toISOString()}::timestamptz AND earned_at >= ${savedAt.toISOString()}::timestamptz`);
      for (const it of (await tx.execute(sql`SELECT key, season_id, value FROM achievement_v2_seasons WHERE player_id = ${p.id}`)).rows) {
        const st = p.now.get(String(it.key)), v = st?.kind === "SEASON" ? st.perSeason.find(x => x.seasonId === Number(it.season_id))?.value ?? 0 : 0;
        if (FED.has(String(it.key)) && v !== Number(it.value)) await tx.execute(sql`UPDATE achievement_v2_seasons SET value = ${v}, updated_at = NOW() WHERE player_id = ${p.id} AND key = ${String(it.key)} AND season_id = ${Number(it.season_id)}`);
      }
      if (p.gone.length) await undoExtras(tx, p.id, p.gone, savedAt);
      coins += await undoCoins(tx, s, p, savedAt);
      await undoLegend(tx, s, p, savedAt);
      if (coins > 0) await takeBack(tx, p.id, coins);
      out.push({ playerId: p.id, coins, trophies: p.gone.length });
    }
    await tx.execute(sql`UPDATE practice_sessions_deleted SET undone_at = NOW() WHERE id = ${id}`);
    return out;
  });
}

/** The Diamond frame that came with a trophy, and the message announcing it. */
async function undoExtras(tx: Tx, playerId: number, gone: { key: string; level: number }[], savedAt: Date) {
  for (const area of new Set(gone.map(g => FED.get(g.key)!.area))) {
    const top = CATALOGUE.flatMap(d => (d.area === area && d.kind === "TRACK" ? [{ key: d.key, n: d.levels.length }] : []));
    const levels = new Map((await tx.execute(sql`SELECT key, level FROM achievement_v2_items WHERE player_id = ${playerId} AND area = ${area}`)).rows.map(r => [String(r.key), Number(r.level)]));
    if (top.some(t => (levels.get(t.key) ?? 0) >= t.n)) continue;
    const frame = `frame-av2-${area.toLowerCase()}`;
    const took = (await tx.execute(sql`DELETE FROM player_cosmetics WHERE player_id = ${playerId} AND cosmetic_id = ${frame} AND purchased_at >= ${savedAt.toISOString()}::timestamptz RETURNING id`)).rows;
    if (took.length) await tx.execute(sql`UPDATE players SET equipped_frame_id = NULL WHERE id = ${playerId} AND equipped_frame_id = ${frame}`);
  }
  const lost = new Set(gone.map(g => `${g.key}.${g.level}`)), head = `av2:${playerId}:`;
  for (const n of (await tx.execute(sql`SELECT id, dedupe_key FROM notifications WHERE player_id = ${playerId} AND type = 'achievement_unlocked' AND created_at >= ${savedAt.toISOString()}::timestamptz AND dedupe_key LIKE ${`${head}%`}`)).rows)
    if (String(n.dedupe_key).slice(head.length).split(",").every(k => lost.has(k))) await tx.execute(sql`DELETE FROM notifications WHERE id = ${Number(n.id)}`);
}

/** The win coins and challenge progress. Returns the coins to take back. */
async function undoCoins(tx: Tx, s: Session, p: { id: number; won: boolean; score: number }, savedAt: Date): Promise<number> {
  const [a] = (await tx.execute(sql`SELECT coins, daily, weekly FROM practice_session_awards WHERE session_id = ${s.id} AND player_id = ${p.id}`)).rows;
  let coins = 0, daily: number[], weekly: number[];
  if (a) { coins = Number(a.coins); daily = (a.daily as number[]).map(Number); weekly = (a.weekly as number[]).map(Number); }
  else {
    const at = sql`${savedAt.toISOString()}::timestamptz`;
    if (p.won) coins = Number((await tx.execute(sql`SELECT delta FROM currency_transactions WHERE player_id = ${p.id} AND reason = 'match_win' AND detail = 'Practice win' AND created_at BETWEEN ${at} - interval '5 seconds' AND ${at} + interval '1 minute' ORDER BY created_at LIMIT 1`)).rows[0]?.delta ?? 0);
    const types = sql.join(challengeTypes({ gameMode: practiceMode(s.game_type_key), won: p.won, score: p.score }).map(t => sql`${t}`), sql`, `);
    // It counted if the challenge was running then and wasn't already finished.
    daily = (await tx.execute(sql`SELECT x.id FROM player_daily_challenges x JOIN daily_challenges c ON c.id = x.challenge_id WHERE x.player_id = ${p.id} AND x.progress > 0 AND x.date_assigned::date = (${at})::timestamp::date
      AND x.created_at <= (${at})::timestamp + interval '1 minute' AND (NOT x.is_completed OR x.completed_at >= (${at})::timestamp - interval '5 seconds') AND c.requirement_type IN (${types})`)).rows.map(r => Number(r.id));
    weekly = (await tx.execute(sql`SELECT x.id FROM player_weekly_challenges x JOIN weekly_challenges c ON c.id = x.challenge_id WHERE x.player_id = ${p.id} AND x.progress > 0 AND x.week_number = ${getIsoWeekNumber(savedAt)} AND x.week_year = ${getIsoWeekYear(savedAt)}
      AND x.created_at <= (${at})::timestamp + interval '1 minute' AND (NOT x.is_completed OR x.completed_at >= (${at})::timestamp - interval '5 seconds') AND c.requirement_type IN (${types})`)).rows.map(r => Number(r.id));
  }
  for (const [ids, mine, defs] of [[daily, "player_daily_challenges", "daily_challenges"], [weekly, "player_weekly_challenges", "weekly_challenges"]] as const) for (const cid of ids) {
    const [c] = (await tx.execute(sql`SELECT x.is_completed, d.reward_coins, d.reward_pack_tokens FROM ${sql.identifier(mine)} x JOIN ${sql.identifier(defs)} d ON d.id = x.challenge_id WHERE x.id = ${cid} FOR UPDATE OF x`)).rows; if (!c) continue;
    if (c.is_completed) coins += challengeCoins(c.reward_coins, c.reward_pack_tokens);
    await tx.execute(sql`UPDATE ${sql.identifier(mine)} SET progress = GREATEST(progress - 1, 0), is_completed = false, completed_at = NULL, updated_at = NOW() WHERE id = ${cid}`);
  }
  return coins;
}

/** Beating a Legend shadow: the win, its tag and its post go if this was the game that did it. */
async function undoLegend(tx: Tx, s: Session, p: { id: number; won: boolean }, savedAt: Date) {
  const legend = Number((s.session_data as { shadowLegendId?: unknown } | null)?.shadowLegendId ?? 0); if (!legend || !p.won || p.id !== s.player1_id) return;
  const at = sql`${savedAt.toISOString()}::timestamptz`;
  if ((await tx.execute(sql`SELECT 1 FROM practice_sessions WHERE player1_id = ${p.id} AND winner_idx = 0 AND session_data->>'shadowLegendId' = ${String(legend)} LIMIT 1`)).rows.length) return; // beaten again since
  if (!(await tx.execute(sql`DELETE FROM shadow_legend_wins WHERE legend_id = ${legend} AND player_id = ${p.id} AND won_at >= ${at} - interval '5 seconds' RETURNING legend_id`)).rows.length) return;
  await tx.execute(sql`DELETE FROM community_posts WHERE post_type = 'highlight' AND auto_meta->>'hkey' = ${`legend:${legend}:${p.id}`}`);
  if ((await tx.execute(sql`SELECT 1 FROM shadow_legend_wins WHERE player_id = ${p.id} LIMIT 1`)).rows.length) return;
  await tx.execute(sql`DELETE FROM player_cosmetics WHERE player_id = ${p.id} AND cosmetic_id = ${LEGEND_UNLOCK.id}`);
  await tx.execute(sql`UPDATE players SET equipped_leaderboard_tag_id = NULL WHERE id = ${p.id} AND equipped_leaderboard_tag_id = ${LEGEND_UNLOCK.id}`);
}

/** Coins already spent can't be taken, so the balance stops at nothing; the lifetime total loses the lot. */
async function takeBack(tx: Tx, playerId: number, coins: number) {
  const [w] = (await tx.execute(sql`SELECT card_points FROM player_currency WHERE player_id = ${playerId} FOR UPDATE`)).rows; if (!w) return;
  const have = Number(w.card_points ?? 0), take = Math.min(Math.max(have, 0), coins);
  await tx.execute(sql`UPDATE player_currency SET card_points = card_points - ${take}, lifetime_coins_earned = GREATEST(lifetime_coins_earned - ${coins}, 0), updated_at = NOW() WHERE player_id = ${playerId}`);
  if (take) await tx.execute(sql`INSERT INTO currency_transactions (player_id, delta, balance_after, reason, detail) VALUES (${playerId}, ${-take}, ${have - take}, 'game_deleted', 'Practice game deleted')`);
}

/** Deleted games not undone yet: any from before this existed, or one interrupted part-way. */
export async function undoWaiting(db: Db): Promise<number> {
  await ensureAwardTables(db);
  let n = 0;
  for (const r of (await db.execute(sql`SELECT id FROM practice_sessions_deleted WHERE undone_at IS NULL ORDER BY id`)).rows) if (await undoSession(db, Number(r.id))) n++;
  return n;
}
