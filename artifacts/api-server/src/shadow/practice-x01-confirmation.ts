/**
 * Practice X01 participant confirmation (Shadow Stage 2: player identity and evidence attribution).
 *
 * Replay-valid Practice evidence only proves a sequence is a legal X01 match. It does not prove who
 * threw it: on a shared device the players are just names picked from a list. This layer lets each
 * selected player confirm (or dispute) a session from their own signed-in account, and works out a
 * trust level per player:
 *
 *   NONE                  the session isn't replay-valid, or someone disputed it
 *   REPLAY_VALID          level 1: legal, complete X01 match that agrees with the saved result
 *   ACCOUNT_LINKED        level 2: submitted from this player's own signed-in account
 *   PARTICIPANT_CONFIRMED level 3: this player confirmed it from their own account
 *
 * Board verification (level 4) is not built. Nothing here writes to shadow_activities or
 * shadow_observations, and nothing reads these tables for Shadow training.
 */
import { sql } from "drizzle-orm";
import type { ShadowExecutor } from "./observation-types.ts";
import { assessPracticeSession } from "./practice-cricket-quarantine.ts";
import { ensureQuarantine, QUARANTINE_RULES_VERSION, type PracticeSessionRow, type QuarantineAssessment } from "./practice-x01-quarantine.ts";

export type ConfirmationResponse = "CONFIRMED" | "DISPUTED";
export type TrustLevel = "NONE" | "REPLAY_VALID" | "ACCOUNT_LINKED" | "PARTICIPANT_CONFIRMED";
export const TRUST_RANK: Record<TrustLevel, number> = { NONE: 0, REPLAY_VALID: 1, ACCOUNT_LINKED: 2, PARTICIPANT_CONFIRMED: 3 };

export type SlotTrust = { slot: 0 | 1; playerId: number | null; level: TrustLevel; confirmed: boolean; accountLinked: boolean };
export type SessionTrust = { disputed: boolean; disputedBy: number[]; excluded: boolean; slots: [SlotTrust, SlotTrust] };

/**
 * Pure: per-player trust for one session, from its quarantine status, who submitted it and the
 * players' own responses. Responses from anyone who isn't one of the two selected players are
 * ignored. A dispute from either player drops the whole session to NONE: if one player says the
 * game didn't happen as recorded, neither side's darts can be trusted.
 */
export function sessionTrust(
  q: { status: string; attribution: { selected: [number | null, number | null]; submittedByPlayerId: number | null }; excluded?: boolean },
  responses: { playerId: number; response: ConfirmationResponse }[],
): SessionTrust {
  // An admin exclusion (after reviewing a dispute) takes the whole session out, like a dispute does.
  const excluded = q.excluded === true;
  const selected = q.attribution.selected;
  const own = responses.filter(r => r.playerId === selected[0] || r.playerId === selected[1]);
  const disputedBy = own.filter(r => r.response === "DISPUTED").map(r => r.playerId);
  const disputed = disputedBy.length > 0;
  const slot = (i: 0 | 1): SlotTrust => {
    const pid = selected[i];
    const accountLinked = pid !== null && q.attribution.submittedByPlayerId === pid;
    const confirmed = pid !== null && own.some(r => r.playerId === pid && r.response === "CONFIRMED");
    let level: TrustLevel = "NONE";
    if (q.status === "REPLAY_VALID" && !disputed && !excluded && pid !== null) level = confirmed ? "PARTICIPANT_CONFIRMED" : accountLinked ? "ACCOUNT_LINKED" : "REPLAY_VALID";
    return { slot: i, playerId: pid, level, confirmed, accountLinked };
  };
  return { disputed, disputedBy, excluded, slots: [slot(0), slot(1)] };
}

let ensured: Promise<unknown> | null = null;
export const ensureConfirmations = (db: ShadowExecutor) => (ensured ??= (async () => {
  await ensureQuarantine(db);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_practice_x01_confirmations (
    practice_session_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    response TEXT NOT NULL CHECK (response IN ('CONFIRMED', 'DISPUTED')),
    responded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (practice_session_id, player_id))`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_evidence_preferences (
    player_id INTEGER PRIMARY KEY,
    practice_paused BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_practice_x01_exclusions (
    practice_session_id INTEGER PRIMARY KEY,
    excluded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    note TEXT)`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_evidence_admin_actions (
    id SERIAL PRIMARY KEY,
    practice_session_id INTEGER,
    action TEXT NOT NULL CHECK (action IN ('EXCLUDE', 'RESTORE', 'REOPEN', 'RETENTION')),
    note TEXT,
    before JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.execute(sql`COMMENT ON TABLE shadow_practice_x01_exclusions IS
    'Practice sessions an admin has taken out of Shadow evidence for good after reviewing a dispute. See shadow/practice-evidence-admin.ts.'`);
  await db.execute(sql`COMMENT ON TABLE shadow_evidence_admin_actions IS
    'Audit log of admin dispute decisions and retention runs for Practice Shadow evidence. See shadow/practice-evidence-admin.ts.'`);
  await db.execute(sql`COMMENT ON TABLE shadow_evidence_preferences IS
    'A player''s own choice to pause use of their Practice X01 evidence. See shadow/practice-x01-confirmation.ts.'`);
  await db.execute(sql`COMMENT ON TABLE shadow_practice_x01_confirmations IS
    'Players confirming or disputing their own quarantined Practice X01 sessions. Never read for Shadow training; see shadow/practice-x01-confirmation.ts.'`);
})().catch(e => { ensured = null; throw e; }));

const rowToSession = (r: Record<string, unknown>): PracticeSessionRow => ({
  id: Number(r.id), player1Id: r.player1_id == null ? null : Number(r.player1_id), player2Id: r.player2_id == null ? null : Number(r.player2_id),
  gameTypeKey: String(r.game_type_key), winnerIdx: r.winner_idx == null ? null : Number(r.winner_idx),
  p1Darts: r.p1_darts == null ? null : Number(r.p1_darts), p2Darts: r.p2_darts == null ? null : Number(r.p2_darts),
  sessionData: (r.session_data as Record<string, unknown> | null) ?? null,
});

/** Assess one just-saved session straight away (same rules and table as the batch run). */
export async function quarantineOne(db: ShadowExecutor, sessionId: number): Promise<QuarantineAssessment | null> {
  await ensureQuarantine(db);
  const r = (await db.execute(sql`SELECT id, player1_id, player2_id, game_type_key, winner_idx, p1_darts, p2_darts, session_data
    FROM practice_sessions WHERE id = ${sessionId} AND (session_data ? 'x01EvidenceCandidate' OR session_data ? 'cricketEvidenceCandidate')`)).rows[0];
  if (!r) return null;
  const a = assessPracticeSession(rowToSession(r));
  await db.execute(sql`INSERT INTO shadow_practice_x01_quarantine
    (practice_session_id, candidate_hash, status, reason, detail, trust_level, attribution, summary, warnings, rules_version, validated_at)
    VALUES (${a.sessionId}, ${a.candidateHash}, ${a.status}, ${a.reason}, ${a.detail}, ${a.trustLevel}, ${JSON.stringify(a.attribution)}::jsonb,
      ${a.summary ? sql`${JSON.stringify(a.summary)}::jsonb` : sql`NULL`}, ${JSON.stringify(a.warnings)}::jsonb, ${QUARANTINE_RULES_VERSION}, NOW())
    ON CONFLICT (practice_session_id) DO UPDATE SET candidate_hash = EXCLUDED.candidate_hash, status = EXCLUDED.status, reason = EXCLUDED.reason,
      detail = EXCLUDED.detail, trust_level = EXCLUDED.trust_level, attribution = EXCLUDED.attribution, summary = EXCLUDED.summary,
      warnings = EXCLUDED.warnings, rules_version = EXCLUDED.rules_version, validated_at = NOW()`);
  return a;
}

/** Replay-valid sessions this player was picked in and hasn't answered yet (newest first, last 60 days). */
export async function pendingConfirmations(db: ShadowExecutor, playerId: number) {
  await ensureConfirmations(db);
  if (await isPracticePaused(db, playerId)) return [];
  const rows = (await db.execute(sql`SELECT q.practice_session_id id, q.summary, q.attribution, ps.player1_id, ps.player2_id, ps.game_type_name, ps.winner_idx,
      ps.created_at, p1.name p1_name, p2.name p2_name
    FROM shadow_practice_x01_quarantine q
    JOIN practice_sessions ps ON ps.id = q.practice_session_id
    LEFT JOIN players p1 ON p1.id = ps.player1_id LEFT JOIN players p2 ON p2.id = ps.player2_id
    WHERE q.status = 'REPLAY_VALID' AND (ps.player1_id = ${playerId} OR ps.player2_id = ${playerId})
      AND ps.created_at > NOW() - INTERVAL '60 days'
      AND NOT EXISTS (SELECT 1 FROM shadow_practice_x01_confirmations c WHERE c.practice_session_id = q.practice_session_id AND c.player_id = ${playerId})
      -- Once either player has said "not me" the session is dead evidence: stop asking the other one.
      AND NOT EXISTS (SELECT 1 FROM shadow_practice_x01_confirmations d WHERE d.practice_session_id = q.practice_session_id AND d.response = 'DISPUTED')
      AND NOT EXISTS (SELECT 1 FROM shadow_practice_x01_exclusions x WHERE x.practice_session_id = q.practice_session_id)
    ORDER BY ps.created_at DESC LIMIT 20`)).rows;
  return rows.map(r => {
    const summary = r.summary as { game?: string; points?: [number, number]; legs?: [number, number]; sets?: [number, number]; format?: { unit?: string } } | null;
    const mine = Number(r.player1_id) === playerId ? 0 : 1;
    return {
      sessionId: Number(r.id), game: String(r.game_type_name ?? "X01"), playedAt: new Date(String(r.created_at)).toISOString(),
      players: [String(r.p1_name ?? "Player 1"), String(r.p2_name ?? "Player 2")] as [string, string],
      you: mine as 0 | 1, winner: r.winner_idx == null ? null : Number(r.winner_idx),
      // A Cricket game can be won on marks alone; "0–0 points" would read as a draw, so leave it out.
      score: summary?.game === "CRICKET" ? (summary.points && summary.points[0] + summary.points[1] > 0 ? summary.points : null) : summary?.format?.unit === "SETS" ? summary?.sets ?? null : summary?.legs ?? null,
      unit: summary?.game === "CRICKET" ? "points" : summary?.format?.unit === "SETS" ? "sets" : "legs",
      submittedByYou: (r.attribution as { submittedByPlayerId?: number | null })?.submittedByPlayerId === playerId,
    };
  });
}

/**
 * A player answers for themselves only. The session must be replay-valid and they must be one of its
 * two selected players. The first answer stands: it can't be changed afterwards, so trust can't be
 * flipped back and forth.
 */
export async function respondToSession(db: ShadowExecutor, playerId: number, sessionId: number, response: ConfirmationResponse)
  : Promise<{ ok: true; trust: SessionTrust } | { error: string; status: number }> {
  await ensureConfirmations(db);
  const q = (await db.execute(sql`SELECT q.status, q.attribution, ps.player1_id, ps.player2_id,
      EXISTS (SELECT 1 FROM shadow_practice_x01_exclusions x WHERE x.practice_session_id = q.practice_session_id) excluded
    FROM shadow_practice_x01_quarantine q
    JOIN practice_sessions ps ON ps.id = q.practice_session_id WHERE q.practice_session_id = ${sessionId}`)).rows[0];
  if (!q) return { error: "That session isn't waiting for confirmation", status: 404 };
  if (Number(q.player1_id) !== playerId && Number(q.player2_id) !== playerId) return { error: "You weren't one of the players", status: 403 };
  if (q.status !== "REPLAY_VALID") return { error: "That session didn't pass the replay check", status: 409 };
  if (q.excluded === true) return { error: "That session has been taken out of Shadow evidence", status: 409 };
  if (response === "CONFIRMED" && await isPracticePaused(db, playerId)) return { error: "You've paused using your Practice games. Turn it back on first.", status: 409 };
  const ins = await db.execute(sql`INSERT INTO shadow_practice_x01_confirmations (practice_session_id, player_id, response)
    VALUES (${sessionId}, ${playerId}, ${response}) ON CONFLICT DO NOTHING RETURNING player_id`);
  if (!ins.rows.length) return { error: "You've already answered for that session", status: 409 };
  return { ok: true, trust: await trustFor(db, sessionId) };
}

export async function trustFor(db: ShadowExecutor, sessionId: number): Promise<SessionTrust> {
  await ensureConfirmations(db);
  const q = (await db.execute(sql`SELECT status, attribution,
      EXISTS (SELECT 1 FROM shadow_practice_x01_exclusions x WHERE x.practice_session_id = ${sessionId}) excluded
    FROM shadow_practice_x01_quarantine WHERE practice_session_id = ${sessionId}`)).rows[0];
  const responses = (await db.execute(sql`SELECT player_id, response FROM shadow_practice_x01_confirmations WHERE practice_session_id = ${sessionId}`)).rows
    .map(r => ({ playerId: Number(r.player_id), response: r.response as ConfirmationResponse }));
  return sessionTrust({ status: String(q?.status ?? "REJECTED"), excluded: q?.excluded === true,
    attribution: (q?.attribution as SessionTrust & { selected: [number | null, number | null]; submittedByPlayerId: number | null }) ?? { selected: [null, null], submittedByPlayerId: null } }, responses);
}

/** Admin: how much quarantined evidence has reached each trust level, per player slot. */
export async function trustOverview(db: ShadowExecutor) {
  await ensureConfirmations(db);
  const qs = (await db.execute(sql`SELECT practice_session_id, status, attribution,
      EXISTS (SELECT 1 FROM shadow_practice_x01_exclusions x WHERE x.practice_session_id = q.practice_session_id) excluded
    FROM shadow_practice_x01_quarantine q`)).rows;
  const cs = (await db.execute(sql`SELECT practice_session_id, player_id, response FROM shadow_practice_x01_confirmations`)).rows;
  const by = new Map<number, { playerId: number; response: ConfirmationResponse }[]>();
  for (const c of cs) { const k = Number(c.practice_session_id); if (!by.has(k)) by.set(k, []); by.get(k)!.push({ playerId: Number(c.player_id), response: c.response as ConfirmationResponse }); }
  const levels: Record<TrustLevel, number> = { NONE: 0, REPLAY_VALID: 0, ACCOUNT_LINKED: 0, PARTICIPANT_CONFIRMED: 0 };
  let disputed = 0, excluded = 0;
  for (const q of qs) {
    const t = sessionTrust({ status: String(q.status), attribution: q.attribution as any, excluded: q.excluded === true }, by.get(Number(q.practice_session_id)) ?? []);
    if (t.disputed) disputed++;
    if (t.excluded) excluded++;
    for (const s of t.slots) levels[s.level]++;
  }
  return { sessions: qs.length, disputedSessions: disputed, excludedSessions: excluded, playerSlotsByLevel: levels };
}

// ── The player's own controls ─────────────────────────────────────────────────────────────────────
//
// Pause: their Practice games stop being offered for confirmation and stop counting anywhere,
// straight away, without deleting anything. Turning it back on restores what they'd confirmed.
// Reset: forgets every "That was me" they've given and pauses. A "Not me" is kept on purpose: it
// protects the other player from a game that one side says didn't happen as recorded.

export async function isPracticePaused(db: ShadowExecutor, playerId: number): Promise<boolean> {
  await ensureConfirmations(db);
  const r = (await db.execute(sql`SELECT practice_paused FROM shadow_evidence_preferences WHERE player_id = ${playerId}`)).rows[0];
  return r?.practice_paused === true;
}

export async function setPracticePaused(db: ShadowExecutor, playerId: number, paused: boolean): Promise<void> {
  await ensureConfirmations(db);
  await db.execute(sql`INSERT INTO shadow_evidence_preferences (player_id, practice_paused, updated_at) VALUES (${playerId}, ${paused}, NOW())
    ON CONFLICT (player_id) DO UPDATE SET practice_paused = EXCLUDED.practice_paused, updated_at = NOW()`);
}

export async function resetPracticeConfirmations(db: ShadowExecutor, playerId: number): Promise<{ forgotten: number }> {
  await ensureConfirmations(db);
  const del = await db.execute(sql`DELETE FROM shadow_practice_x01_confirmations WHERE player_id = ${playerId} AND response = 'CONFIRMED' RETURNING practice_session_id`);
  await setPracticePaused(db, playerId, true);
  return { forgotten: del.rows.length };
}
