/**
 * Practice X01 confirmed evidence → experimental profile (Shadow Stage 3, Testing Grounds only).
 *
 * Turns a player's PARTICIPANT_CONFIRMED Practice X01 sessions into in-memory activity snapshots and
 * builds the X01 profile three ways so an admin can compare them:
 *
 *   live      the canonical evidence Shadow already reads (shadow_activities / shadow_observations)
 *   practice  confirmed Practice sessions only
 *   combined  both together: what the profile would look like if this evidence were ever accepted
 *
 * Nothing here is written anywhere. The snapshots exist only for the length of one request, under a
 * namespace that the live store never reads. The live Shadow, its profile store and the tables it
 * trains from are untouched.
 *
 * Every confirmed session is re-checked at read time: the saved candidate is assessed again with the
 * current quarantine rules and must still be REPLAY_VALID with the same candidate hash that was
 * quarantined (and so confirmed). Only the confirmed player's own darts are used, never their
 * opponent's. Bull-up (cork) and throw-for-choice darts are left out, as Career does.
 */
import { sql } from "drizzle-orm";
import type { ActivitySnapshot, Observation, ShadowExecutor } from "./observation-types.ts";
import { validateSnapshot } from "./observation-validation.ts";
import { replayPracticeX01Candidate, type PracticeX01Replay } from "./practice-x01-candidate-replay.ts";
import { assessPracticeX01Session, type PracticeSessionRow } from "./practice-x01-quarantine.ts";
import { EVIDENCE_WINDOW_DAYS } from "./practice-x01-quarantine.ts";
import { ensureConfirmations, isPracticePaused, sessionTrust, type ConfirmationResponse, type TrustLevel } from "./practice-x01-confirmation.ts";
import { buildX01PlayerProfile, type X01PlayerProfile } from "./x01-player-profile.ts";
import { loadX01ActivitySnapshots } from "./x01-player-profile-store.ts";
import { buildCoachReport } from "./x01-coach-insights.ts";
import { practiceCricketEvidence } from "./practice-cricket-evidence-profile.ts";

export const PRACTICE_EVIDENCE_NAMESPACE = "PRACTICE_X01_CONFIRMED_EXPERIMENTAL";
/** Sessions older than a year aren't considered. */
const WINDOW_DAYS = EVIDENCE_WINDOW_DAYS;
const MAX_SESSIONS = 500;

export type PracticeEvidenceSession = {
  sessionId: number;
  playedAt: string;
  opponent: string;
  level: TrustLevel;
  included: boolean;
  /** Why a session was left out (null when included). */
  reason: null | "PAUSED" | "EXCLUDED" | "DISPUTED" | "NOT_CONFIRMED_BY_YOU" | "NOT_REPLAY_VALID" | "CHANGED_SINCE_VALIDATION";
  darts: number;
};

/**
 * Pure: one confirmed player's darts from a replayed Practice match, as an activity snapshot.
 * The opponent is listed as a participant (so the match is described honestly) but none of their
 * darts are included.
 */
export function practiceSnapshotForPlayer(
  sessionId: number, replay: PracticeX01Replay, slot: 0 | 1, players: [number, number], occurredAt: string | null,
): ActivitySnapshot {
  const playerId = players[slot];
  const me = `player:${playerId}`, them = `player:${players[slot === 0 ? 1 : 0]}`;
  const observations: Observation[] = replay.darts
    .filter(d => d.thrower === slot && d.visitNumber !== null && d.dartNumber !== null)
    .map(d => ({
      participantKey: me, ordinal: d.ordinal, unit: "DART",
      physicalHit: { segment: d.dart.segment, multiplier: d.dart.multiplier, value: d.dart.value }, effectiveValue: null,
      intendedTarget: null, setIndex: Number(d.preState.setNo), legIndex: Number(d.preState.legNo), roundIndex: null,
      visitNumber: d.visitNumber, dartNumber: d.dartNumber,
      phase: d.outcome, preState: d.preState, postState: d.postState, occurredAt: null, quality: 4,
    }));
  return validateSnapshot({
    schemaVersion: 1, namespace: PRACTICE_EVIDENCE_NAMESPACE, sourceId: `practice-session/${sessionId}`, sourceRevision: 0,
    ownerPlayerId: playerId,
    participants: [
      { key: me, playerId, slot, provenance: "HUMAN" },
      // The opponent's own confirmation is not required for this player's darts, so their identity is
      // recorded but their darts are never used.
      { key: them, playerId: players[slot === 0 ? 1 : 0], slot: slot === 0 ? 1 : 0, provenance: "HUMAN" },
    ],
    aliases: [], gameFamily: "X01", gameVariant: "PRACTICE_SHARED_DEVICE", rulesVersion: "TKDL_X01_LIVE_V1",
    config: { format: replay.format, firstThrower: replay.firstThrower },
    status: "COMPLETED", occurredAt, completedAt: occurredAt,
    // Server replay-validated, and confirmed by the player from their own account.
    verification: "SERVER_VALIDATED_SELF_REPORTED",
    observations,
  });
}

const rowToSession = (r: Record<string, unknown>): PracticeSessionRow => ({
  id: Number(r.id), player1Id: r.player1_id == null ? null : Number(r.player1_id), player2Id: r.player2_id == null ? null : Number(r.player2_id),
  gameTypeKey: String(r.game_type_key), winnerIdx: r.winner_idx == null ? null : Number(r.winner_idx),
  p1Darts: r.p1_darts == null ? null : Number(r.p1_darts), p2Darts: r.p2_darts == null ? null : Number(r.p2_darts),
  sessionData: (r.session_data as Record<string, unknown> | null) ?? null,
});

/** The player's confirmed Practice X01 evidence, re-checked, plus an account of every session considered. */
export async function loadConfirmedPracticeEvidence(db: ShadowExecutor, playerId: number)
  : Promise<{ snapshots: ActivitySnapshot[]; sessions: PracticeEvidenceSession[]; paused: boolean }> {
  if (!Number.isSafeInteger(playerId) || playerId <= 0) throw new Error("Invalid player ID");
  await ensureConfirmations(db);
  // The player's own pause wins over everything: none of their Practice games count while it's on.
  const paused = await isPracticePaused(db, playerId);
  const rows = (await db.execute(sql`SELECT ps.id, ps.player1_id, ps.player2_id, ps.game_type_key, ps.winner_idx, ps.p1_darts, ps.p2_darts,
      ps.session_data, ps.created_at, q.status q_status, q.candidate_hash q_hash, q.attribution q_attribution,
      p1.name p1_name, p2.name p2_name,
      COALESCE((SELECT json_agg(json_build_object('playerId', c.player_id, 'response', c.response))
        FROM shadow_practice_x01_confirmations c WHERE c.practice_session_id = ps.id), '[]'::json) responses,
      EXISTS (SELECT 1 FROM shadow_practice_x01_exclusions x WHERE x.practice_session_id = ps.id) excluded
    FROM shadow_practice_x01_quarantine q
    JOIN practice_sessions ps ON ps.id = q.practice_session_id
    LEFT JOIN players p1 ON p1.id = ps.player1_id LEFT JOIN players p2 ON p2.id = ps.player2_id
    WHERE (ps.player1_id = ${playerId} OR ps.player2_id = ${playerId})
      AND ps.session_data ? 'x01EvidenceCandidate'
      AND ps.created_at > NOW() - (${WINDOW_DAYS} * INTERVAL '1 day')
    ORDER BY ps.created_at DESC LIMIT ${MAX_SESSIONS}`)).rows;

  const snapshots: ActivitySnapshot[] = [];
  const sessions: PracticeEvidenceSession[] = [];
  for (const r of rows) {
    const session = rowToSession(r);
    const slot: 0 | 1 = session.player1Id === playerId ? 0 : 1;
    const playedAt = new Date(String(r.created_at)).toISOString();
    const opponent = String((slot === 0 ? r.p2_name : r.p1_name) ?? "Unknown");
    const responses = (typeof r.responses === "string" ? JSON.parse(r.responses) : r.responses) as { playerId: number; response: ConfirmationResponse }[];
    const attribution = (typeof r.q_attribution === "string" ? JSON.parse(r.q_attribution) : r.q_attribution) as Parameters<typeof sessionTrust>[0]["attribution"];
    const trust = sessionTrust({ status: String(r.q_status), attribution, excluded: r.excluded === true }, responses);
    const level = trust.slots[slot].level;
    const out = (reason: PracticeEvidenceSession["reason"], darts = 0, included = false) =>
      sessions.push({ sessionId: session.id, playedAt, opponent, level, included, reason, darts });

    if (paused) { out("PAUSED"); continue; }
    if (String(r.q_status) !== "REPLAY_VALID") { out("NOT_REPLAY_VALID"); continue; }
    if (trust.excluded) { out("EXCLUDED"); continue; }
    if (trust.disputed) { out("DISPUTED"); continue; }
    if (level !== "PARTICIPANT_CONFIRMED") { out("NOT_CONFIRMED_BY_YOU"); continue; }

    // Re-check now: the candidate must still pass and must be the exact one that was confirmed.
    const again = assessPracticeX01Session(session);
    if (again.status !== "REPLAY_VALID" || !again.candidateHash || again.candidateHash !== r.q_hash ||
        session.player1Id === null || session.player2Id === null) { out("CHANGED_SINCE_VALIDATION"); continue; }
    let snapshot: ActivitySnapshot;
    try {
      const replay = replayPracticeX01Candidate((session.sessionData as Record<string, unknown>).x01EvidenceCandidate);
      snapshot = practiceSnapshotForPlayer(session.id, replay, slot, [session.player1Id, session.player2Id], playedAt);
    } catch { out("CHANGED_SINCE_VALIDATION"); continue; }
    snapshots.push(snapshot);
    out(null, snapshot.observations.length, true);
  }
  return { snapshots, sessions, paused };
}

export type ProfileSummary = {
  activities: number; darts: number; confidence: X01PlayerProfile["evidence"]["confidence"];
  replaySafeDarts: number; replayActivities: number;
  missRate: number | null; threeDartScoringAverage: number | null; trebleTwentyRate: number | null;
  top: { label: string; share: number }[];
};

const label = (s: number, m: number) => s === 0 ? "Miss" : s === 25 ? (m === 2 ? "Bull 50" : "Bull 25") : `${m === 3 ? "T" : m === 2 ? "D" : "S"}${s}`;

/** Pure: the handful of numbers worth comparing side by side. */
export function summarizeProfile(p: X01PlayerProfile): ProfileSummary {
  const replay = p.scoring.replayDistribution.status === "MEASURED" ? p.scoring.replayDistribution.value : [];
  const replayDarts = replay.reduce((n, d) => n + d.count, 0);
  const points = replay.reduce((n, d) => n + d.count * d.segment * d.multiplier, 0);
  const t20 = replay.find(d => d.segment === 20 && d.multiplier === 3)?.count ?? 0;
  const all = p.scoring.distribution, total = all.reduce((n, d) => n + d.count, 0);
  return {
    activities: p.evidence.activityCount, darts: p.evidence.dartCount, confidence: p.evidence.confidence,
    replaySafeDarts: replayDarts, replayActivities: p.scoring.replayActivityCount,
    missRate: p.scoring.missRate.status === "MEASURED" ? round(p.scoring.missRate.value, 3) : null,
    threeDartScoringAverage: replayDarts ? round(points / replayDarts * 3, 1) : null,
    trebleTwentyRate: replayDarts ? round(t20 / replayDarts, 3) : null,
    top: all.slice(0, 6).map(d => ({ label: label(d.segment, d.multiplier), share: round(d.count / total, 3) })),
  };
}
const round = (v: number, dp: number) => Math.round(v * 10 ** dp) / 10 ** dp;

/** Live vs confirmed-Practice vs combined, for one player. Read-only. */
export async function compareX01EvidenceSources(db: ShadowExecutor, playerId: number, generatedAt = new Date()) {
  const [live, practice, cricket] = await Promise.all([loadX01ActivitySnapshots(db, playerId), loadConfirmedPracticeEvidence(db, playerId),
    practiceCricketEvidence(db, playerId, generatedAt)]);
  const build = (s: ActivitySnapshot[]) => buildX01PlayerProfile(s, playerId, generatedAt);
  const profiles = { live: build(live), practice: build(practice.snapshots), combined: build([...live, ...practice.snapshots]) };
  return {
    profiles,
    summary: { live: summarizeProfile(profiles.live), practice: summarizeProfile(profiles.practice), combined: summarizeProfile(profiles.combined) },
    coach: { live: buildCoachReport(profiles.live), practice: buildCoachReport(profiles.practice), combined: buildCoachReport(profiles.combined) },
    sessions: practice.sessions,
    paused: practice.paused,
    /** Practice Cricket only: there is no live canonical Cricket evidence to compare against yet. */
    cricket,
    persistence: "NONE" as const,
  };
}

/**
 * The player's own view: only their confirmed Practice games (never anyone else's evidence, and not
 * the live canonical sources), what each game counted for, and coach insights from it. Read-only.
 */
export async function myPracticeEvidence(db: ShadowExecutor, playerId: number, generatedAt = new Date()) {
  const [practice, cricket] = await Promise.all([loadConfirmedPracticeEvidence(db, playerId), practiceCricketEvidence(db, playerId, generatedAt)]);
  const profile = buildX01PlayerProfile(practice.snapshots, playerId, generatedAt);
  return {
    paused: practice.paused,
    summary: summarizeProfile(profile),
    coach: buildCoachReport(profile),
    sessions: practice.sessions.slice(0, 30),
    totalSessions: practice.sessions.length,
    cricket: { summary: cricket.summary, coach: cricket.coach, sessions: cricket.sessions, totalSessions: cricket.totalSessions },
  };
}
