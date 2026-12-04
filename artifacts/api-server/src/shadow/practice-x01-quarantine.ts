/**
 * Practice X01 quarantine: the server-side validation step for Practice X01 evidence candidates.
 *
 * A candidate (captured by the scorer, saved in practice_sessions.session_data) is replayed through
 * the canonical X01 rules and cross-checked against the session's own saved summary. The result is
 * written ONLY to `shadow_practice_x01_quarantine`. Nothing here writes to shadow_activities,
 * shadow_observations or any live Shadow table, and nothing reads the quarantine for training.
 *
 * Trust levels (see docs/shadow-bot): this step establishes level 1, REPLAY_VALID. It also records
 * whether the submitting account was one of the two selected players (a pre-condition for level 2,
 * ACCOUNT_LINKED), but it never promotes evidence on that basis by itself.
 */
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { ShadowExecutor } from "./observation-types.ts";
import { replayPracticeX01Candidate, type PracticeX01Replay } from "./practice-x01-candidate-replay.ts";
import { canonicalJson } from "./ingestion-service.ts";

export const QUARANTINE_RULES_VERSION = "practice-x01-quarantine/1";

/** The saved Practice row fields the validator looks at. */
export type PracticeSessionRow = {
  id: number;
  player1Id: number | null; player2Id: number | null;
  gameTypeKey: string;
  winnerIdx: number | null;
  p1Darts: number | null; p2Darts: number | null;
  sessionData: Record<string, unknown> | null;
};

export type QuarantineStatus = "REPLAY_VALID" | "REJECTED";
export type QuarantineReason =
  | "NO_CANDIDATE" | "NOT_TWO_HUMAN_PLAYERS" | "SAME_PLAYER_TWICE" | "REPLAY_FAILED"
  | "WINNER_MISMATCH" | "WINNER_MISSING" | "AMBIGUOUS_CANDIDATE" | "GAME_TYPE_MISMATCH";
export type QuarantineAssessment = {
  sessionId: number;
  candidateHash: string | null;
  status: QuarantineStatus;
  reason: QuarantineReason | null;
  detail: string | null;
  /** Level 1 only. Higher levels need participant confirmation / board verification (not built yet). */
  trustLevel: "REPLAY_VALID" | "NONE";
  attribution: {
    /** Who the players were, as picked on the (possibly shared) device. Not proof of who threw. */
    selected: [number | null, number | null];
    method: "CLIENT_SELECTED";
    /** The logged-in account that submitted the session, if the server recorded one. */
    submittedByPlayerId: number | null;
    /** True when the submitting account is one of the two selected players. */
    submitterIsParticipant: boolean;
  };
  summary: null | {
    format: PracticeX01Replay["format"]; firstThrower: 0 | 1; winner: 0 | 1;
    darts: [number, number]; visits: [number, number]; legs: [number, number]; sets: [number, number];
  } | {
    /** Practice Cricket (see practice-cricket-quarantine.ts); same table, same confirmation flow. */
    game: "CRICKET"; variant: "STANDARD"; firstThrower: 0 | 1; winner: 0 | 1;
    darts: [number, number]; visits: [number, number]; points: [number, number]; marks: [number, number];
  };
  /** Disagreements with the saved summary that don't by themselves reject the candidate. */
  warnings: string[];
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Pure assessment of one saved Practice session. No database access, so it can be unit tested and
 * re-run deterministically. Rejections are explicit; nothing is guessed.
 */
export function assessPracticeX01Session(row: PracticeSessionRow): QuarantineAssessment {
  const sd = row.sessionData ?? {};
  const candidate = sd.x01EvidenceCandidate;
  const submittedBy = num((sd.x01EvidenceSubmission as Record<string, unknown> | undefined)?.accountPlayerId);
  const selected: [number | null, number | null] = [row.player1Id, row.player2Id];
  const base = (status: QuarantineStatus, reason: QuarantineReason | null, detail: string | null = null): QuarantineAssessment => ({
    sessionId: row.id,
    candidateHash: candidate === undefined ? null : createHash("sha256").update(canonicalJson(candidate)).digest("hex"),
    status, reason, detail, trustLevel: status === "REPLAY_VALID" ? "REPLAY_VALID" : "NONE",
    attribution: { selected, method: "CLIENT_SELECTED", submittedByPlayerId: submittedBy,
      submitterIsParticipant: submittedBy !== null && (submittedBy === row.player1Id || submittedBy === row.player2Id) },
    summary: null, warnings: [],
  });

  if (candidate === undefined) return base("REJECTED", "NO_CANDIDATE");
  if (sd.cricketEvidenceCandidate !== undefined) return base("REJECTED", "AMBIGUOUS_CANDIDATE", "Session carries both an X01 and a Cricket candidate");
  // Practice saves bot matches with no player 2; the scorer shouldn't capture them, but don't trust that.
  if (row.player1Id === null || row.player2Id === null) return base("REJECTED", "NOT_TWO_HUMAN_PLAYERS");
  if (row.player1Id === row.player2Id) return base("REJECTED", "SAME_PLAYER_TWICE");

  let replay: PracticeX01Replay;
  try { replay = replayPracticeX01Candidate(candidate); }
  catch (e) { return base("REJECTED", "REPLAY_FAILED", e instanceof Error ? e.message.slice(0, 200) : "Replay failed"); }

  if (row.winnerIdx !== 0 && row.winnerIdx !== 1) return base("REJECTED", "WINNER_MISSING");
  if (row.winnerIdx !== replay.winner) {
    return base("REJECTED", "WINNER_MISMATCH", `Saved winner ${row.winnerIdx}, replay winner ${replay.winner}`);
  }

  const darts: [number, number] = [0, 0], visits: [number, number] = [0, 0];
  for (const d of replay.darts) {
    if (d.visitNumber === null) continue;
    darts[d.thrower]++;
    if (d.dartNumber === 1) visits[d.thrower]++;
  }
  const out = base("REPLAY_VALID", null);
  out.summary = {
    format: replay.format, firstThrower: replay.firstThrower, winner: replay.winner, darts, visits,
    legs: [...replay.finalState.totalLegs] as [number, number], sets: [...replay.finalState.sets] as [number, number],
  };
  // The saved per-player dart counts come from the scorer's own stats; flag, don't reject, a difference.
  if (row.p1Darts !== null && row.p1Darts !== darts[0]) out.warnings.push(`P1 darts: saved ${row.p1Darts}, replay ${darts[0]}`);
  if (row.p2Darts !== null && row.p2Darts !== darts[1]) out.warnings.push(`P2 darts: saved ${row.p2Darts}, replay ${darts[1]}`);
  if (!out.attribution.submitterIsParticipant) out.warnings.push("Not submitted from either player's account");
  return out;
}

let ensured: Promise<unknown> | null = null;
export const ensureQuarantine = (db: ShadowExecutor) => (ensured ??= (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_practice_x01_quarantine (
    practice_session_id INTEGER PRIMARY KEY,
    candidate_hash TEXT,
    status TEXT NOT NULL,
    reason TEXT,
    detail TEXT,
    trust_level TEXT NOT NULL,
    attribution JSONB NOT NULL,
    summary JSONB,
    warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
    rules_version TEXT NOT NULL,
    validated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.execute(sql`COMMENT ON TABLE shadow_practice_x01_quarantine IS
    'Quarantined Practice X01 replay results. Never read for Shadow training; see shadow/practice-x01-quarantine.ts.'`);
})().catch(e => { ensured = null; throw e; }));

/**
 * Validate Practice sessions that carry a candidate and haven't been assessed under the current
 * rules (or whose candidate changed). Writes only to the quarantine table.
 */
/** Practice games older than this never count as Shadow evidence; retention removes what's derived from them. */
export const EVIDENCE_WINDOW_DAYS = 365;

export async function runPracticeX01Quarantine(db: ShadowExecutor, opts: { limit?: number; assess?: (row: PracticeSessionRow) => QuarantineAssessment } = {}) {
  // Callers pass practice-cricket-quarantine's assessPracticeSession to cover Cricket candidates too.
  const assess = opts.assess ?? assessPracticeX01Session;
  await ensureQuarantine(db);
  const limit = Math.max(1, Math.min(500, opts.limit ?? 100));
  const rows = (await db.execute(sql`SELECT ps.id, ps.player1_id, ps.player2_id, ps.game_type_key, ps.winner_idx, ps.p1_darts, ps.p2_darts, ps.session_data
    FROM practice_sessions ps LEFT JOIN shadow_practice_x01_quarantine q ON q.practice_session_id = ps.id
    WHERE (ps.session_data ? 'x01EvidenceCandidate' OR (${!!opts.assess} AND ps.session_data ? 'cricketEvidenceCandidate'))
      AND (q.practice_session_id IS NULL OR q.rules_version <> ${QUARANTINE_RULES_VERSION})
      AND ps.created_at > NOW() - (${EVIDENCE_WINDOW_DAYS} * INTERVAL '1 day')
    ORDER BY ps.id LIMIT ${limit}`)).rows;
  const tally = { checked: 0, replayValid: 0, rejected: 0, withWarnings: 0 };
  for (const r of rows) {
    const a = assess({
      id: Number(r.id), player1Id: r.player1_id == null ? null : Number(r.player1_id), player2Id: r.player2_id == null ? null : Number(r.player2_id),
      gameTypeKey: String(r.game_type_key), winnerIdx: r.winner_idx == null ? null : Number(r.winner_idx),
      p1Darts: r.p1_darts == null ? null : Number(r.p1_darts), p2Darts: r.p2_darts == null ? null : Number(r.p2_darts),
      sessionData: (r.session_data as Record<string, unknown> | null) ?? null,
    });
    await db.execute(sql`INSERT INTO shadow_practice_x01_quarantine
      (practice_session_id, candidate_hash, status, reason, detail, trust_level, attribution, summary, warnings, rules_version, validated_at)
      VALUES (${a.sessionId}, ${a.candidateHash}, ${a.status}, ${a.reason}, ${a.detail}, ${a.trustLevel}, ${JSON.stringify(a.attribution)}::jsonb,
        ${a.summary ? sql`${JSON.stringify(a.summary)}::jsonb` : sql`NULL`}, ${JSON.stringify(a.warnings)}::jsonb, ${QUARANTINE_RULES_VERSION}, NOW())
      ON CONFLICT (practice_session_id) DO UPDATE SET candidate_hash = EXCLUDED.candidate_hash, status = EXCLUDED.status, reason = EXCLUDED.reason,
        detail = EXCLUDED.detail, trust_level = EXCLUDED.trust_level, attribution = EXCLUDED.attribution, summary = EXCLUDED.summary,
        warnings = EXCLUDED.warnings, rules_version = EXCLUDED.rules_version, validated_at = NOW()`);
    tally.checked++;
    if (a.status === "REPLAY_VALID") tally.replayValid++; else tally.rejected++;
    if (a.warnings.length) tally.withWarnings++;
  }
  return { ...tally, remaining: rows.length === limit ? "more" : "none" };
}

/** Read-only summary for the admin Testing Grounds. */
export async function quarantineOverview(db: ShadowExecutor, opts: { status?: QuarantineStatus; limit?: number } = {}) {
  await ensureQuarantine(db);
  const limit = Math.max(1, Math.min(200, opts.limit ?? 50));
  const counts = (await db.execute(sql`SELECT status, reason, COUNT(*)::int n FROM shadow_practice_x01_quarantine GROUP BY 1, 2 ORDER BY 1, 2`)).rows;
  const recent = (await db.execute(sql`SELECT q.practice_session_id, q.status, q.reason, q.detail, q.trust_level, q.attribution, q.summary, q.warnings, q.validated_at,
      p1.name p1_name, p2.name p2_name, ps.created_at
    FROM shadow_practice_x01_quarantine q JOIN practice_sessions ps ON ps.id = q.practice_session_id
    LEFT JOIN players p1 ON p1.id = ps.player1_id LEFT JOIN players p2 ON p2.id = ps.player2_id
    WHERE ${opts.status ? sql`q.status = ${opts.status}` : sql`TRUE`}
    ORDER BY q.practice_session_id DESC LIMIT ${limit}`)).rows;
  return { rulesVersion: QUARANTINE_RULES_VERSION, counts, recent };
}
