// Path to live, stage 2: loads one player's evidence and today's Shadow baseline, then runs the readiness
// gates (rules in promotion-readiness.ts). Read-only: nothing is written and nothing reaches the live Shadow.
import type { ShadowExecutor } from "./observation-types.ts";
import { loadX01ActivitySnapshots } from "./x01-player-profile-store.ts";
import { loadConfirmedPracticeEvidence } from "./practice-x01-evidence-profile.ts";
import { readinessReport, type Readiness } from "./promotion-readiness.ts";

export async function promotionReadiness(db: ShadowExecutor, playerId: number, evidence: "live" | "combined"): Promise<Readiness & { evidence: "live" | "combined" }> {
  const [live, practice] = await Promise.all([loadX01ActivitySnapshots(db, playerId), loadConfirmedPracticeEvidence(db, playerId)]);
  const snapshots = evidence === "combined" ? [...live, ...practice.snapshots] : live;
  // Every Practice session that's left out for any reason (disputed, excluded, paused, not confirmed, changed).
  const withheldSourceIds = practice.sessions.filter(s => !s.included).map(s => `practice-session/${s.sessionId}`);
  // Today's Shadow, built exactly as the Testing Grounds comparison builds it.
  const [{ buildProfile }, { loggedDarts, unlockDarts }] = await Promise.all([import("../lib/shadow-profile"), import("../lib/shadow-profile-db")]);
  const [legacyDarts, counts] = await Promise.all([loggedDarts(playerId), unlockDarts(playerId)]);
  const legacy = buildProfile(legacyDarts, "all");
  const thin = legacy.scoringDist.reduce((n, d) => n + d.n, 0) < 60;
  const baselineProfile = { ...legacy, computedAvg: thin && counts.practiceAvg ? counts.practiceAvg : legacy.computedAvg, thin };
  return { evidence, ...readinessReport({ playerId, snapshots, withheldSourceIds, baselineProfile }) };
}
