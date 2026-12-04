/**
 * Practice Cricket confirmed evidence → experimental Cricket profile and coach insights
 * (Shadow Stage 5, Testing Grounds and the player's own view only).
 *
 * Works exactly like practice-x01-evidence-profile.ts: only PARTICIPANT_CONFIRMED games, re-checked
 * at read time against the confirmed candidate hash, only the confirmed player's own darts, the
 * player's pause respected, and nothing written anywhere.
 */
import { sql } from "drizzle-orm";
import type { ActivitySnapshot, Observation, ShadowExecutor } from "./observation-types.ts";
import { validateSnapshot } from "./observation-validation.ts";
import { replayPracticeCricketCandidate, type PracticeCricketReplay } from "./practice-cricket-candidate-replay.ts";
import { assessPracticeCricketSession } from "./practice-cricket-quarantine.ts";
import { EVIDENCE_WINDOW_DAYS } from "./practice-x01-quarantine.ts";
import { ensureConfirmations, isPracticePaused, sessionTrust, type ConfirmationResponse } from "./practice-x01-confirmation.ts";
import type { PracticeEvidenceSession } from "./practice-x01-evidence-profile.ts";
import type { PracticeSessionRow } from "./practice-x01-quarantine.ts";
import { buildCricketPlayerProfile, CRICKET_STATE_KIND, type CricketPlayerProfile } from "./cricket-player-profile.ts";
import type { EvidenceConfidence } from "./x01-player-profile.ts";

export const PRACTICE_CRICKET_NAMESPACE = "PRACTICE_CRICKET_CONFIRMED_EXPERIMENTAL";

/** Pure: one confirmed player's darts from a replayed Practice Cricket game, as an activity snapshot. */
export function practiceCricketSnapshotForPlayer(
  sessionId: number, replay: PracticeCricketReplay, slot: 0 | 1, players: [number, number], occurredAt: string | null,
): ActivitySnapshot {
  const other = slot === 0 ? 1 : 0;
  const me = `player:${players[slot]}`, them = `player:${players[other]}`;
  const rel = (s: PracticeCricketReplay["darts"][number]["preState"]) =>
    ({ kind: CRICKET_STATE_KIND, mine: s.marks[slot], theirs: s.marks[other], points: [s.points[slot], s.points[other]] });
  const observations: Observation[] = replay.darts.filter(d => d.thrower === slot).map(d => ({
    participantKey: me, ordinal: d.ordinal, unit: "DART",
    physicalHit: { segment: d.dart.segment, multiplier: d.dart.multiplier, value: d.dart.value }, effectiveValue: null,
    intendedTarget: null, setIndex: 0, legIndex: 0, roundIndex: d.visitNumber - 1, visitNumber: d.visitNumber, dartNumber: d.dartNumber,
    phase: d.outcome, preState: rel(d.preState), postState: rel(d.postState), occurredAt: null, quality: 4,
  }));
  return validateSnapshot({
    schemaVersion: 1, namespace: PRACTICE_CRICKET_NAMESPACE, sourceId: `practice-session/${sessionId}`, sourceRevision: 0,
    ownerPlayerId: players[slot],
    participants: [
      { key: me, playerId: players[slot], slot, provenance: "HUMAN" },
      { key: them, playerId: players[other], slot: other, provenance: "HUMAN" },
    ],
    aliases: [], gameFamily: "CRICKET", gameVariant: "PRACTICE_STANDARD", rulesVersion: "TKDL_CRICKET_STANDARD_V1",
    config: { firstThrower: replay.firstThrower, targets: [20, 19, 18, 17, 16, 15, 25], cutThroat: false },
    status: "COMPLETED", occurredAt, completedAt: occurredAt,
    verification: "SERVER_VALIDATED_SELF_REPORTED", observations,
  });
}

const rowToSession = (r: Record<string, unknown>): PracticeSessionRow => ({
  id: Number(r.id), player1Id: r.player1_id == null ? null : Number(r.player1_id), player2Id: r.player2_id == null ? null : Number(r.player2_id),
  gameTypeKey: String(r.game_type_key), winnerIdx: r.winner_idx == null ? null : Number(r.winner_idx),
  p1Darts: r.p1_darts == null ? null : Number(r.p1_darts), p2Darts: r.p2_darts == null ? null : Number(r.p2_darts),
  sessionData: (r.session_data as Record<string, unknown> | null) ?? null,
});

export async function loadConfirmedPracticeCricket(db: ShadowExecutor, playerId: number)
  : Promise<{ snapshots: ActivitySnapshot[]; sessions: PracticeEvidenceSession[]; paused: boolean }> {
  if (!Number.isSafeInteger(playerId) || playerId <= 0) throw new Error("Invalid player ID");
  await ensureConfirmations(db);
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
      AND ps.session_data ? 'cricketEvidenceCandidate'
      AND ps.created_at > NOW() - (${EVIDENCE_WINDOW_DAYS} * INTERVAL '1 day')
    ORDER BY ps.created_at DESC LIMIT 500`)).rows;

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
    const again = assessPracticeCricketSession(session);
    if (again.status !== "REPLAY_VALID" || !again.candidateHash || again.candidateHash !== r.q_hash ||
        session.player1Id === null || session.player2Id === null) { out("CHANGED_SINCE_VALIDATION"); continue; }
    try {
      const replay = replayPracticeCricketCandidate((session.sessionData as Record<string, unknown>).cricketEvidenceCandidate);
      const snapshot = practiceCricketSnapshotForPlayer(session.id, replay, slot, [session.player1Id, session.player2Id], playedAt);
      snapshots.push(snapshot);
      out(null, snapshot.observations.length, true);
    } catch { out("CHANGED_SINCE_VALIDATION"); }
  }
  return { snapshots, sessions, paused };
}

// ── Coach ───────────────────────────────────────────────────────────────────────────────────────
export const CRICKET_COACH_MIN_DARTS = 90; // 30 rounds
export const CRICKET_COACH_MIN_TREBLE_DARTS = 150;
export const CRICKET_COACH_MIN_ACTIVITIES = 3;

export type CricketInsight = { id: "MARKS_PER_ROUND" | "TREBLES" | "OFF_NUMBERS" | "DEAD_HITS"; title: string; detail: string; value: number;
  sampleSize: number; activities: number; confidence: EvidenceConfidence; basis: "MEASURED" };
export type CricketWithheld = { id: CricketInsight["id"] | "TACTICS" | "PRESSURE"; title: string; reason: string;
  have?: { darts: number; activities: number }; need?: { darts: number; activities: number } };

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

/** Pure: Cricket findings only above explicit thresholds, each with its denominator. */
export function buildCricketCoachReport(p: CricketPlayerProfile): { insights: CricketInsight[]; withheld: CricketWithheld[] } {
  const insights: CricketInsight[] = [], withheld: CricketWithheld[] = [];
  const n = p.evidence.dartCount, games = p.evidence.activityCount, confidence = p.evidence.confidence;
  const ok = (need: number) => n >= need && games >= CRICKET_COACH_MIN_ACTIVITIES;
  const hold = (id: CricketInsight["id"], title: string, need: number) => withheld.push({ id, title, reason: "Not enough evidence yet",
    have: { darts: n, activities: games }, need: { darts: need, activities: CRICKET_COACH_MIN_ACTIVITIES } });
  const v = (m: CricketPlayerProfile["scoring"]["trebleRate"]) => (m.status === "MEASURED" ? m.value : 0);
  const from = `from ${n.toLocaleString("en-GB")} darts in ${games} game${games === 1 ? "" : "s"}`;

  if (ok(CRICKET_COACH_MIN_DARTS) && p.scoring.marksPerRound.status === "MEASURED") {
    const mpr = Math.round(p.scoring.marksPerRound.value * 100) / 100;
    insights.push({ id: "MARKS_PER_ROUND", title: "Marks per round", value: mpr, sampleSize: n, activities: games, confidence, basis: "MEASURED",
      detail: `${mpr.toFixed(2)} marks per 3 darts, ${from}. Only marks that closed a number or scored points count.` });
  } else hold("MARKS_PER_ROUND", "Marks per round", CRICKET_COACH_MIN_DARTS);

  if (ok(CRICKET_COACH_MIN_TREBLE_DARTS)) {
    const t = v(p.scoring.trebleRate), b = v(p.scoring.bullRate);
    insights.push({ id: "TREBLES", title: "Trebles and bulls", value: Math.round(t * 1000) / 10, sampleSize: n, activities: games, confidence, basis: "MEASURED",
      detail: `${pct(t)} of your darts land in a treble of 15–20, and ${pct(b)} in the bull.` });
  } else hold("TREBLES", "Trebles and bulls", CRICKET_COACH_MIN_TREBLE_DARTS);

  if (ok(CRICKET_COACH_MIN_DARTS)) {
    const o = v(p.scoring.offNumbersRate);
    insights.push({ id: "OFF_NUMBERS", title: "Off the cricket numbers", value: Math.round(o * 1000) / 10, sampleSize: n, activities: games, confidence, basis: "MEASURED",
      detail: `${pct(o)} of darts landed outside 15–20 and the bull, misses included (${Math.round(o * n)} of ${n}).` });
    const d = v(p.scoring.deadHitRate);
    insights.push({ id: "DEAD_HITS", title: "Darts on dead numbers", value: Math.round(d * 1000) / 10, sampleSize: n, activities: games, confidence, basis: "MEASURED",
      detail: `${pct(d)} hit a number both players had already closed, so they changed nothing.` });
  } else { hold("OFF_NUMBERS", "Off the cricket numbers", CRICKET_COACH_MIN_DARTS); hold("DEAD_HITS", "Darts on dead numbers", CRICKET_COACH_MIN_DARTS); }

  withheld.push(
    { id: "TACTICS", title: "Which numbers you go for", reason: "Games don't record what you were aiming at, so it isn't guessed from where darts landed." },
    { id: "PRESSURE", title: "Under pressure", reason: "Needs the game situation recorded as pressure for each dart." },
  );
  return { insights, withheld };
}

export type CricketSummary = { activities: number; darts: number; confidence: EvidenceConfidence; marksPerRound: number | null;
  trebleRate: number | null; offNumbersRate: number | null; top: { label: string; share: number }[] };
const label = (s: number, m: number) => s === 0 ? "Miss" : s === 25 ? (m === 2 ? "Bull 50" : "Bull 25") : `${m === 3 ? "T" : m === 2 ? "D" : "S"}${s}`;
export function summarizeCricketProfile(p: CricketPlayerProfile): CricketSummary {
  const r = (m: CricketPlayerProfile["scoring"]["trebleRate"], dp = 3) => m.status === "MEASURED" ? Math.round(m.value * 10 ** dp) / 10 ** dp : null;
  const total = p.scoring.distribution.reduce((s, d) => s + d.count, 0);
  return { activities: p.evidence.activityCount, darts: p.evidence.dartCount, confidence: p.evidence.confidence,
    marksPerRound: r(p.scoring.marksPerRound, 2), trebleRate: r(p.scoring.trebleRate), offNumbersRate: r(p.scoring.offNumbersRate),
    top: p.scoring.distribution.slice(0, 6).map(d => ({ label: label(d.segment, d.multiplier), share: Math.round(d.count / total * 1000) / 1000 })) };
}

/** Confirmed Practice Cricket for one player: profile summary, coach report and per-game reasons. Read-only. */
export async function practiceCricketEvidence(db: ShadowExecutor, playerId: number, generatedAt = new Date()) {
  const c = await loadConfirmedPracticeCricket(db, playerId);
  const profile = buildCricketPlayerProfile(c.snapshots, playerId, generatedAt);
  return { paused: c.paused, summary: summarizeCricketProfile(profile), coach: buildCricketCoachReport(profile),
    sessions: c.sessions.slice(0, 30), totalSessions: c.sessions.length };
}
