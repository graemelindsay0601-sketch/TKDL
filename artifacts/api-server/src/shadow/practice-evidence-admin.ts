/**
 * Admin review of Practice Shadow evidence (path to live, stage 1): disputes and retention.
 *
 * Disputes: when a player says "Not me", the session stops counting for both players. An admin can
 * then either
 *   EXCLUDE  take it out of Shadow evidence for good (the dispute stands; nobody is asked again), or
 *   REOPEN   clear both players' answers so each is asked again (for a "Not me" tapped by mistake).
 * An exclusion can be undone with RESTORE. Every decision is written to shadow_evidence_admin_actions
 * with what the session looked like before, so nothing an admin does is silent.
 *
 * Retention: a Practice game older than EVIDENCE_WINDOW_DAYS can't count as evidence any more, so
 * the rows derived from it (quarantine result, the players' answers, any exclusion) are removed, as
 * are rows whose Practice session no longer exists. The Practice session itself is never touched.
 *
 * Nothing here writes to shadow_activities or shadow_observations or feeds the live Shadow.
 */
import { sql } from "drizzle-orm";
import type { ShadowExecutor } from "./observation-types.ts";
import { ensureConfirmations, type ConfirmationResponse } from "./practice-x01-confirmation.ts";
import { EVIDENCE_WINDOW_DAYS } from "./practice-x01-quarantine.ts";

/** The app database: these two writes run in a transaction. */
type TxDb = ShadowExecutor & { transaction<T>(fn: (tx: ShadowExecutor) => Promise<T>): Promise<T> };

export type DisputeAction = "EXCLUDE" | "RESTORE" | "REOPEN";

export type DisputeRow = {
  sessionId: number; playedAt: string; game: string; players: [string, string];
  responses: { playerId: number; name: string; response: ConfirmationResponse; at: string }[];
  excluded: { at: string; note: string | null } | null;
};

/** Sessions with a "Not me", plus anything an admin has excluded, newest first. */
export async function listDisputes(db: ShadowExecutor, opts: { limit?: number } = {}): Promise<DisputeRow[]> {
  await ensureConfirmations(db);
  const limit = Math.max(1, Math.min(200, opts.limit ?? 50));
  const rows = (await db.execute(sql`SELECT ps.id, ps.created_at, ps.game_type_name, p1.name p1_name, p2.name p2_name,
      x.excluded_at, x.note,
      COALESCE((SELECT json_agg(json_build_object('playerId', c.player_id, 'name', pc.name, 'response', c.response, 'at', c.responded_at) ORDER BY c.responded_at)
        FROM shadow_practice_x01_confirmations c LEFT JOIN players pc ON pc.id = c.player_id WHERE c.practice_session_id = ps.id), '[]'::json) responses
    FROM practice_sessions ps
    LEFT JOIN shadow_practice_x01_exclusions x ON x.practice_session_id = ps.id
    LEFT JOIN players p1 ON p1.id = ps.player1_id LEFT JOIN players p2 ON p2.id = ps.player2_id
    WHERE x.practice_session_id IS NOT NULL
       OR EXISTS (SELECT 1 FROM shadow_practice_x01_confirmations d WHERE d.practice_session_id = ps.id AND d.response = 'DISPUTED')
    ORDER BY ps.created_at DESC LIMIT ${limit}`)).rows;
  return rows.map(r => {
    const responses = (typeof r.responses === "string" ? JSON.parse(r.responses) : r.responses) as { playerId: number; name: string | null; response: ConfirmationResponse; at: string }[];
    return {
      sessionId: Number(r.id), playedAt: new Date(String(r.created_at)).toISOString(), game: String(r.game_type_name ?? "Practice"),
      players: [String(r.p1_name ?? "Player 1"), String(r.p2_name ?? "Player 2")],
      responses: responses.map(x => ({ playerId: Number(x.playerId), name: x.name ?? `Player ${x.playerId}`, response: x.response, at: new Date(x.at).toISOString() })),
      excluded: r.excluded_at ? { at: new Date(String(r.excluded_at)).toISOString(), note: (r.note as string | null) ?? null } : null,
    };
  });
}

/** Pure: which actions make sense for a session in this state (the UI and the API both use it). */
export function allowedActions(s: { disputed: boolean; excluded: boolean }): DisputeAction[] {
  if (s.excluded) return ["RESTORE"];
  return s.disputed ? ["EXCLUDE", "REOPEN"] : [];
}

export async function decideDispute(db: TxDb, sessionId: number, action: DisputeAction, note: string | null)
  : Promise<{ ok: true } | { error: string; status: number }> {
  await ensureConfirmations(db);
  return db.transaction(async tx => {
    const s = (await tx.execute(sql`SELECT ps.id,
        EXISTS (SELECT 1 FROM shadow_practice_x01_exclusions x WHERE x.practice_session_id = ps.id) excluded,
        COALESCE((SELECT json_agg(json_build_object('playerId', c.player_id, 'response', c.response, 'at', c.responded_at))
          FROM shadow_practice_x01_confirmations c WHERE c.practice_session_id = ps.id), '[]'::json) responses
      FROM practice_sessions ps WHERE ps.id = ${sessionId} FOR UPDATE`)).rows[0];
    if (!s) return { error: "Practice session not found", status: 404 };
    const responses = (typeof s.responses === "string" ? JSON.parse(s.responses) : s.responses) as { response: string }[];
    const state = { disputed: responses.some(r => r.response === "DISPUTED"), excluded: s.excluded === true };
    if (!allowedActions(state).includes(action)) return { error: `Can't ${action.toLowerCase()} a session that is ${state.excluded ? "excluded" : state.disputed ? "disputed" : "not disputed"}`, status: 409 };
    const before = JSON.stringify({ ...state, responses });
    if (action === "EXCLUDE") await tx.execute(sql`INSERT INTO shadow_practice_x01_exclusions (practice_session_id, note) VALUES (${sessionId}, ${note})`);
    if (action === "RESTORE") await tx.execute(sql`DELETE FROM shadow_practice_x01_exclusions WHERE practice_session_id = ${sessionId}`);
    if (action === "REOPEN") await tx.execute(sql`DELETE FROM shadow_practice_x01_confirmations WHERE practice_session_id = ${sessionId}`);
    await tx.execute(sql`INSERT INTO shadow_evidence_admin_actions (practice_session_id, action, note, before) VALUES (${sessionId}, ${action}, ${note}, ${before}::jsonb)`);
    return { ok: true as const };
  });
}

/** What retention would remove right now. Read-only. */
export async function retentionPreview(db: ShadowExecutor) {
  await ensureConfirmations(db);
  const r = (await db.execute(sql`SELECT
      (SELECT COUNT(*)::int FROM shadow_practice_x01_quarantine q LEFT JOIN practice_sessions ps ON ps.id = q.practice_session_id
        WHERE ps.id IS NULL OR ps.created_at <= NOW() - (${EVIDENCE_WINDOW_DAYS} * INTERVAL '1 day')) quarantine,
      (SELECT COUNT(*)::int FROM shadow_practice_x01_confirmations c LEFT JOIN practice_sessions ps ON ps.id = c.practice_session_id
        WHERE ps.id IS NULL OR ps.created_at <= NOW() - (${EVIDENCE_WINDOW_DAYS} * INTERVAL '1 day')) answers,
      (SELECT COUNT(*)::int FROM shadow_practice_x01_exclusions x LEFT JOIN practice_sessions ps ON ps.id = x.practice_session_id
        WHERE ps.id IS NULL OR ps.created_at <= NOW() - (${EVIDENCE_WINDOW_DAYS} * INTERVAL '1 day')) exclusions`)).rows[0];
  return { windowDays: EVIDENCE_WINDOW_DAYS, quarantine: Number(r.quarantine), answers: Number(r.answers), exclusions: Number(r.exclusions) };
}

/** Remove the rows retentionPreview counts, and log the run. Practice sessions are never deleted. */
export async function runRetention(db: TxDb) {
  await ensureConfirmations(db);
  return db.transaction(async tx => {
    const old = (table: "shadow_practice_x01_quarantine" | "shadow_practice_x01_confirmations" | "shadow_practice_x01_exclusions") =>
      tx.execute(sql`DELETE FROM ${sql.raw(table)} t WHERE NOT EXISTS (SELECT 1 FROM practice_sessions ps WHERE ps.id = t.practice_session_id
        AND ps.created_at > NOW() - (${EVIDENCE_WINDOW_DAYS} * INTERVAL '1 day')) RETURNING 1`);
    const removed = { quarantine: (await old("shadow_practice_x01_quarantine")).rows.length,
      answers: (await old("shadow_practice_x01_confirmations")).rows.length, exclusions: (await old("shadow_practice_x01_exclusions")).rows.length };
    await tx.execute(sql`INSERT INTO shadow_evidence_admin_actions (action, before) VALUES ('RETENTION', ${JSON.stringify({ windowDays: EVIDENCE_WINDOW_DAYS, removed })}::jsonb)`);
    return { windowDays: EVIDENCE_WINDOW_DAYS, removed };
  });
}

/** The audit log, newest first. */
export async function adminActions(db: ShadowExecutor, limit = 30) {
  await ensureConfirmations(db);
  return (await db.execute(sql`SELECT id, practice_session_id, action, note, before, created_at FROM shadow_evidence_admin_actions
    ORDER BY id DESC LIMIT ${Math.max(1, Math.min(200, limit))}`)).rows.map(r => ({
    id: Number(r.id), sessionId: r.practice_session_id == null ? null : Number(r.practice_session_id), action: String(r.action),
    note: (r.note as string | null) ?? null, before: r.before, at: new Date(String(r.created_at)).toISOString() }));
}
