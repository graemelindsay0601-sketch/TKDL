/**
 * Practice Cricket quarantine (Shadow Stage 5, experimental).
 *
 * The same checks as Practice X01 (practice-x01-quarantine.ts), against a Cricket candidate. Results go
 * into the same quarantine table, so the same participant confirmation, pause and reset apply.
 * Nothing here writes to shadow_activities or shadow_observations.
 */
import { createHash } from "node:crypto";
import { canonicalJson } from "./ingestion-service.ts";
import { replayPracticeCricketCandidate, type PracticeCricketReplay } from "./practice-cricket-candidate-replay.ts";
import { assessPracticeX01Session, type PracticeSessionRow, type QuarantineAssessment, type QuarantineReason } from "./practice-x01-quarantine.ts";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Pure: assess one saved Practice session carrying a Cricket candidate. */
export function assessPracticeCricketSession(row: PracticeSessionRow): QuarantineAssessment {
  const sd = row.sessionData ?? {};
  const candidate = sd.cricketEvidenceCandidate;
  const submittedBy = num((sd.x01EvidenceSubmission as Record<string, unknown> | undefined)?.accountPlayerId);
  const selected: [number | null, number | null] = [row.player1Id, row.player2Id];
  const base = (status: QuarantineAssessment["status"], reason: QuarantineReason | null, detail: string | null = null): QuarantineAssessment => ({
    sessionId: row.id,
    candidateHash: candidate === undefined ? null : createHash("sha256").update(canonicalJson(candidate)).digest("hex"),
    status, reason, detail, trustLevel: status === "REPLAY_VALID" ? "REPLAY_VALID" : "NONE",
    attribution: { selected, method: "CLIENT_SELECTED", submittedByPlayerId: submittedBy,
      submitterIsParticipant: submittedBy !== null && (submittedBy === row.player1Id || submittedBy === row.player2Id) },
    summary: null, warnings: [],
  });

  if (candidate === undefined) return base("REJECTED", "NO_CANDIDATE");
  if (sd.x01EvidenceCandidate !== undefined) return base("REJECTED", "AMBIGUOUS_CANDIDATE", "Session carries both an X01 and a Cricket candidate");
  // Only plain Cricket is captured; cut-throat, no-bull and Tactics play by different rules.
  if (row.gameTypeKey !== "cricket") return base("REJECTED", "GAME_TYPE_MISMATCH", `Saved as ${row.gameTypeKey}`);
  if (row.player1Id === null || row.player2Id === null) return base("REJECTED", "NOT_TWO_HUMAN_PLAYERS");
  if (row.player1Id === row.player2Id) return base("REJECTED", "SAME_PLAYER_TWICE");

  let replay: PracticeCricketReplay;
  try { replay = replayPracticeCricketCandidate(candidate); }
  catch (e) { return base("REJECTED", "REPLAY_FAILED", e instanceof Error ? e.message.slice(0, 200) : "Replay failed"); }

  if (row.winnerIdx !== 0 && row.winnerIdx !== 1) return base("REJECTED", "WINNER_MISSING");
  if (row.winnerIdx !== replay.winner) return base("REJECTED", "WINNER_MISMATCH", `Saved winner ${row.winnerIdx}, replay winner ${replay.winner}`);

  const darts: [number, number] = [0, 0], visits: [number, number] = [0, 0], marks: [number, number] = [0, 0];
  for (const d of replay.darts) {
    darts[d.thrower]++; marks[d.thrower] += d.effectiveMarks;
    if (d.dartNumber === 1) visits[d.thrower]++;
  }
  const out = base("REPLAY_VALID", null);
  out.summary = { game: "CRICKET", variant: "STANDARD", firstThrower: replay.firstThrower, winner: replay.winner, darts, visits,
    points: [...replay.final.points] as [number, number], marks };
  if (!out.attribution.submitterIsParticipant) out.warnings.push("Not submitted from either player's account");
  return out;
}

/** Pick the right assessment for whichever candidate a session carries. */
export function assessPracticeSession(row: PracticeSessionRow): QuarantineAssessment {
  return row.sessionData?.cricketEvidenceCandidate !== undefined ? assessPracticeCricketSession(row) : assessPracticeX01Session(row);
}
