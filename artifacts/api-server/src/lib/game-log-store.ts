/** Database side of the game log (lib/game-log.ts). The database is handed in, so tests can use their own; game-log-db.ts uses the real one. */
import { sql } from "drizzle-orm";
import type { db as mainDb } from "@workspace/db";
import { practiceSeats, thrownDarts } from "./practice-seats.ts";
import { modeGame, onlineLog, type FullRow, type LogRow, type LogSeat, type ModeGame, type SeatStats } from "./game-log.ts";

type Exec = Pick<typeof mainDb, "execute">;
const rows = async <T = Record<string, unknown>>(db: Exec, q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];

/** The table, and the first time only, every past game that can still be traced. All or nothing, so it can never run twice. Says how many came in, or null when it was there already. */
export async function setup(db: typeof mainDb): Promise<number | null> {
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(72015901)`);
    if ((await rows<{ r: string | null }>(tx as never, sql`SELECT to_regclass('public.game_log') r`))[0]?.r) return null;
    await tx.execute(sql`CREATE TABLE game_log (id SERIAL PRIMARY KEY, ref TEXT NOT NULL UNIQUE, source TEXT NOT NULL, game_type_key TEXT, game_type_name TEXT NOT NULL,
      seats JSONB NOT NULL, winner INTEGER, detail TEXT, duration_seconds INTEGER, stats JSONB, data JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await tx.execute(sql`CREATE INDEX game_log_seats_idx ON game_log USING GIN (seats jsonb_path_ops)`);
    await tx.execute(sql`CREATE INDEX game_log_created_idx ON game_log (created_at DESC)`);
    return bringIn(tx as never);
  });
}

/** Past games: Board Curse and Boss Battle runs, Career and Mirror Season darts, Card Clash results and online matches. */
export async function bringIn(db: Exec): Promise<number> {
  const has = async (t: string) => !!(await rows<{ r: string | null }>(db, sql`SELECT to_regclass(${`public.${t}`}) r`))[0]?.r;
  const shadow = await has("shadow_game_darts");
  if (await has("arcade_runs")) await db.execute(sql`
    INSERT INTO game_log (ref, source, game_type_key, game_type_name, seats, winner, detail, duration_seconds, stats, data, created_at)
    SELECT 'arcade:' || a.id, CASE WHEN a.mode = 'boss_battle' THEN 'boss_battle' ELSE 'board_curse' END, COALESCE(d.game_type_key, a.game_type),
      CASE WHEN a.mode = 'boss_battle' THEN 'Boss Battle' || COALESCE(': ' || a.opponent_label, '') WHEN a.mode = 'board_curse_daily' THEN 'Board Curse daily' ELSE 'Board Curse' END,
      jsonb_build_array(jsonb_build_object('id', a.player_id, 'name', p.name), jsonb_build_object('id', NULL, 'name', COALESCE(a.opponent_label, 'The Board'))),
      CASE a.outcome WHEN 'win' THEN 0 WHEN 'loss' THEN 1 END, CASE WHEN a.visits IS NOT NULL THEN a.visits || ' visits' WHEN a.streak IS NOT NULL THEN 'Streak of ' || a.streak END, a.elapsed_seconds,
      CASE WHEN d.id IS NOT NULL THEN jsonb_build_array(jsonb_build_object('darts', d.darts, 'score', d.score, 's180', d.s180, 'coHits', d.checkout_hits, 'coAttempts', d.checkout_attempts), NULL) END,
      jsonb_build_object('older', true) || CASE WHEN d.id IS NOT NULL THEN jsonb_build_object('dartLog', d.dart_log) ELSE '{}'::jsonb END, a.played_at
    FROM arcade_runs a JOIN players p ON p.id = a.player_id
    LEFT JOIN LATERAL (${shadow ? sql`SELECT g.* FROM shadow_game_darts g WHERE g.player_id = a.player_id AND g.removed_at IS NULL AND g.source = CASE WHEN a.mode = 'boss_battle' THEN 'boss_battle' ELSE 'board_curse' END
      AND g.created_at BETWEEN a.played_at - INTERVAL '30 seconds' AND a.played_at + INTERVAL '30 seconds' ORDER BY abs(extract(epoch FROM g.created_at - a.played_at)) LIMIT 1`
      : sql`SELECT NULL::int id, NULL::text game_type_key, NULL::int darts, NULL::int score, NULL::int s180, NULL::int checkout_hits, NULL::int checkout_attempts, NULL::jsonb dart_log WHERE false`}) d ON true
    WHERE a.mode IN ('boss_battle', 'board_curse', 'board_curse_daily') ON CONFLICT (ref) DO NOTHING`);
  if (shadow) await db.execute(sql`
    INSERT INTO game_log (ref, source, game_type_key, game_type_name, seats, winner, stats, data, created_at)
    SELECT 'shadow:' || g.id, g.source, g.game_type_key, COALESCE(g.game_type_name, initcap(replace(g.source, '_', ' '))), jsonb_build_array(jsonb_build_object('id', g.player_id, 'name', p.name)), NULL,
      jsonb_build_array(jsonb_build_object('darts', g.darts, 'score', g.score, 's180', g.s180, 'coHits', g.checkout_hits, 'coAttempts', g.checkout_attempts)), jsonb_build_object('older', true, 'dartLog', g.dart_log), g.created_at
    FROM shadow_game_darts g JOIN players p ON p.id = g.player_id WHERE g.removed_at IS NULL AND g.source IN ('career', 'mirror_season') ON CONFLICT (ref) DO NOTHING`);
  if (await has("card_clash_matches")) await db.execute(sql`
    INSERT INTO game_log (ref, source, game_type_key, game_type_name, seats, winner, data, created_at)
    SELECT 'cardclash:' || c.match_id, 'card_clash', CASE WHEN lower(c.game_mode) = 'cricket' THEN 'cricket' ELSE '501' END, 'Card Clash ' || CASE WHEN lower(c.game_mode) = 'cricket' THEN 'Cricket' ELSE '501' END,
      jsonb_build_array(jsonb_build_object('id', a.id, 'name', a.name), jsonb_build_object('id', b.id, 'name', b.name)), CASE c.winner_id WHEN a.id THEN 0 WHEN b.id THEN 1 END, jsonb_build_object('older', true), c.created_at
    FROM card_clash_matches c JOIN players a ON a.id = c.player_1_id JOIN players b ON b.id = c.player_2_id WHERE c.winner_id IS NOT NULL AND COALESCE(c.is_mock, 0) = 0 ON CONFLICT (ref) DO NOTHING`);
  if (await has("online_matches")) for (const r of await rows<OnlineRow>(db, sql`SELECT id, p1_id, p2_id, settings, state, winner_id, created_at, updated_at FROM online_matches WHERE status = 'finished' AND p2_id IS NOT NULL`)) await saveOnline(db, r).catch(() => {});
  return Number((await rows<{ c: number }>(db, sql`SELECT count(*)::int c FROM game_log`))[0].c);
}

export type OnlineRow = { id: number; p1_id: number; p2_id: number | null; settings: never; state: never; created_at?: unknown; updated_at?: unknown };
export async function saveOnline(db: Exec, r: OnlineRow): Promise<void> {
  if (!r.p2_id) return;
  const names = new Map((await rows<{ id: number; name: string }>(db, sql`SELECT id, name FROM players WHERE id IN (${r.p1_id}, ${r.p2_id})`)).map(p => [Number(p.id), p.name]));
  const o = onlineLog(r.settings, r.state), from = new Date(String(r.created_at ?? "")).getTime(), to = new Date(String(r.updated_at ?? "")).getTime(), secs = Math.round((to - from) / 1000);
  await save(db, { ref: `online:${r.id}`, source: "online", key: o.key, name: o.name, seats: [r.p1_id, r.p2_id].map(id => ({ id, name: names.get(id) ?? "Player" })), winner: (r.state as { winner: number | null }).winner, detail: o.detail,
    seconds: secs > 0 && secs < 4 * 3600 ? secs : null, stats: o.stats, data: o.data, at: Number.isFinite(to) ? new Date(to) : null });
}

export type NewGame = { ref: string; source: string; key: string | null; name: string; seats: LogSeat[]; winner: number | null; detail: string | null; seconds: number | null; stats: SeatStats[] | null; data: Record<string, unknown>; at: Date | null };
/** The same game sent twice (a phone retrying) is kept once. */
export async function save(db: Exec, g: NewGame): Promise<boolean> {
  return (await db.execute(sql`INSERT INTO game_log (ref, source, game_type_key, game_type_name, seats, winner, detail, duration_seconds, stats, data, created_at)
    VALUES (${g.ref}, ${g.source}, ${g.key}, ${g.name}, ${JSON.stringify(g.seats)}::jsonb, ${g.winner}, ${g.detail}, ${g.seconds}, ${g.stats ? JSON.stringify(g.stats) : null}::jsonb, ${JSON.stringify(g.data)}::jsonb, ${g.at ? sql`${g.at.toISOString()}::timestamptz` : sql`NOW()`})
    ON CONFLICT (ref) DO NOTHING RETURNING id`)).rows.length > 0;
}

export async function logById(db: Exec, id: number): Promise<FullRow | null> { return (await rows<FullRow>(db, sql`SELECT * FROM game_log WHERE id = ${id}`))[0] ?? null; }
export async function logIdByRef(db: Exec, ref: string): Promise<number | null> { const r = (await rows<{ id: number }>(db, sql`SELECT id FROM game_log WHERE ref = ${ref}`))[0]; return r ? Number(r.id) : null; }

/** Everything a player has played outside Practice, newest first. League singles have their own Matches tab. */
export async function playerModes(db: Exec, playerId: number): Promise<ModeGame[]> {
  const [logs, sessions] = await Promise.all([
    rows<LogRow>(db, sql`SELECT id, ref, source, game_type_key, game_type_name, seats, winner, detail, duration_seconds, stats, created_at FROM game_log WHERE seats @> ${JSON.stringify([{ id: playerId }])}::jsonb AND source <> 'league'`),
    rows(db, sql`SELECT ps.id, CASE WHEN ps.game_type_key = 'dice_darts' THEN 'dice_darts' ELSE ps.session_data->>'mode' END AS source, ps.game_type_key, ps.game_type_name, ps.winner_idx, ps.detail, ps.created_at, ps.p1_darts, ps.p1_score, ps.p1_180s, ps.p1_checkout_hits, ps.p1_checkout_attempts,
        COALESCE(o.name, ps.session_data->>'opponentName', ps.session_data->>'opponent') AS opponent, jsonb_array_length(CASE WHEN jsonb_typeof(ps.session_data->'group') = 'array' THEN ps.session_data->'group' ELSE '[]'::jsonb END) AS crowd, ${thrownDarts("ps")} AS thrown
      FROM ${practiceSeats} ps LEFT JOIN players o ON o.id = ps.player2_id WHERE ps.player1_id = ${playerId} AND (ps.session_data->>'mode' IN ('tour', 'master501') OR ps.game_type_key = 'dice_darts')`),
  ]);
  const n = (x: unknown) => Number(x ?? 0) || 0;
  const other: ModeGame[] = sessions.map(r => { const d = n(r.p1_darts), solo = r.winner_idx === null; return { kind: "practice", id: n(r.id), source: String(r.source), game: String(r.game_type_name), won: solo ? null : n(r.winner_idx) === 0, detail: (r.detail as string) ?? null, at: new Date(String(r.created_at)).toISOString(),
    opponent: (r.opponent as string) ?? (n(r.crowd) > 1 ? `${n(r.crowd) - 1} others` : null), partners: null, avg: d > 0 && r.p1_score !== null ? Math.round((n(r.p1_score) / d) * 30) / 10 : null, darts: d || n(r.thrown) || null, s180: n(r.p1_180s), coHits: n(r.p1_checkout_hits), coAttempts: n(r.p1_checkout_attempts) }; });
  // Master-501 also leaves a bare result line beside each game with darts: the same game twice, so the bare one goes.
  const m501 = other.filter(g => g.source === "master501" && g.darts).map(g => Date.parse(g.at));
  const once = other.filter(g => g.source !== "master501" || g.darts || !m501.some(t => Math.abs(t - Date.parse(g.at)) < 120_000));
  return [...logs.flatMap(r => modeGame({ ...r, id: Number(r.id) }, playerId) ?? []), ...once].sort((a, b) => b.at.localeCompare(a.at));
}
