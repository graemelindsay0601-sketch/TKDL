/**
 * Cricket player profile (Shadow Stage 5, experimental). Pure projection over Cricket activity
 * snapshots, the counterpart of x01-player-profile.ts.
 *
 * Only physical hits and the board state before each dart are used. Nothing here knows what the
 * player was aiming at, so target choice and tactics stay UNKNOWN, as do pressure and consistency.
 *
 * Marks per round (MPR) counts marks that changed the game: marks that closed a number, plus extra
 * marks that scored points. Hits on a number that was already dead count as darts, not marks.
 */
import { cricketMarksOf, cricketTarget, validateDart } from "../shared/darts-rules/index.ts";
import type { ActivitySnapshot } from "./observation-types.ts";
import { exclusionReason } from "./observation-validation.ts";
import type { EvidenceConfidence, Metric } from "./x01-player-profile.ts";

export type CricketPlayerProfile = {
  model: "CRICKET_PLAYER_DNA_V1";
  playerId: number;
  generatedAt: string;
  evidence: { activityCount: number; dartCount: number; confidence: EvidenceConfidence; sourceCoverage: { namespace: string; activities: number; darts: number }[] };
  scoring: {
    marksPerRound: Metric<number>;
    /** Darts in a treble of 15–20. */
    trebleRate: Metric<number>;
    /** Darts in the outer or inner bull. */
    bullRate: Metric<number>;
    /** Darts outside 15–20 and the bull, misses included. */
    offNumbersRate: Metric<number>;
    /** Darts on a cricket number that changed nothing because both players had already closed it. */
    deadHitRate: Metric<number>;
    distribution: { segment: number; multiplier: number; count: number }[];
  };
  targetPreference: Metric<never>;
  pressure: Metric<never>;
  consistency: Metric<never>;
};

export const CRICKET_STATE_KIND = "cricket-relative-v1";
type RelativeState = { mine: number[]; theirs: number[] };

const confidenceFor = (darts: number, activities: number): EvidenceConfidence =>
  darts >= 450 && activities >= 10 ? "HIGH" : darts >= 90 && activities >= 3 ? "MEDIUM" : "LOW";

export function buildCricketPlayerProfile(input: readonly ActivitySnapshot[], playerId: number, generatedAt = new Date(0)): CricketPlayerProfile {
  if (!Number.isSafeInteger(playerId) || playerId <= 0) throw new Error("Invalid player ID");
  const latest = new Map<string, ActivitySnapshot>();
  for (const a of input) {
    if (a.ownerPlayerId !== playerId) continue;
    const k = JSON.stringify([a.namespace, a.sourceId]);
    const cur = latest.get(k);
    if (!cur || a.sourceRevision > cur.sourceRevision) latest.set(k, a);
  }
  let darts = 0, marks = 0, trebles = 0, bulls = 0, off = 0, dead = 0;
  const activities = new Set<string>();
  const sources = new Map<string, { activities: Set<string>; darts: number }>();
  const dist = new Map<string, { segment: number; multiplier: number; count: number }>();
  for (const a of latest.values()) {
    if (a.gameFamily !== "CRICKET" || a.status !== "COMPLETED" || a.verification !== "SERVER_VALIDATED_SELF_REPORTED") continue;
    for (const o of a.observations) {
      const p = a.participants.find(x => x.key === o.participantKey);
      if (!p || p.playerId !== playerId || o.unit !== "DART" || o.quality < 4) continue;
      // exclusionReason is X01-only on game family; apply every other rule it enforces.
      const why = exclusionReason({ ...a, gameFamily: "X01" }, p, o);
      if (why !== null) continue;
      const hit = validateDart(o.physicalHit);
      const pre = o.preState as (RelativeState & { kind?: string }) | null;
      if (!hit || !pre || pre.kind !== CRICKET_STATE_KIND || !Array.isArray(pre.mine) || !Array.isArray(pre.theirs)) continue;
      darts++;
      activities.add(`${a.namespace}/${a.sourceId}`);
      const src = sources.get(a.namespace) ?? { activities: new Set<string>(), darts: 0 };
      src.activities.add(a.sourceId); src.darts++; sources.set(a.namespace, src);
      const key = `${hit.segment}:${hit.multiplier}`;
      const item = dist.get(key) ?? { segment: hit.segment, multiplier: hit.multiplier, count: 0 };
      item.count++; dist.set(key, item);
      const i = cricketTarget(hit.segment);
      if (i < 0) { off++; continue; }
      if (hit.segment === 25) bulls++;
      else if (hit.multiplier === 3) trebles++;
      const m = cricketMarksOf(hit), have = Number(pre.mine[i]), theirs = Number(pre.theirs[i]);
      const closing = Math.min(m, Math.max(0, 3 - have));
      const scoring = theirs < 3 ? m - closing : 0;
      const effective = closing + scoring;
      marks += effective;
      if (effective === 0) dead++;
    }
  }
  const games = activities.size;
  const confidence = confidenceFor(darts, games);
  const unknown = <T>(reason: string): Metric<T> => ({ status: "UNKNOWN", reason, sampleSize: 0 });
  const rate = (n: number): Metric<number> => darts ? { status: "MEASURED", value: n / darts, sampleSize: darts, confidence } : unknown("NO_ELIGIBLE_CRICKET_DARTS");
  return {
    model: "CRICKET_PLAYER_DNA_V1", playerId, generatedAt: generatedAt.toISOString(),
    evidence: { activityCount: games, dartCount: darts, confidence,
      sourceCoverage: [...sources.entries()].map(([namespace, v]) => ({ namespace, activities: v.activities.size, darts: v.darts })) },
    scoring: {
      marksPerRound: darts ? { status: "MEASURED", value: marks / darts * 3, sampleSize: darts, confidence } : unknown("NO_ELIGIBLE_CRICKET_DARTS"),
      trebleRate: rate(trebles), bullRate: rate(bulls), offNumbersRate: rate(off), deadHitRate: rate(dead),
      distribution: [...dist.values()].sort((a, b) => b.count - a.count || a.segment - b.segment || a.multiplier - b.multiplier),
    },
    targetPreference: unknown("INTENDED_TARGET_IS_NOT_CAPTURED"),
    pressure: unknown("REQUIRES_EXPLICIT_PRESSURE_CONTEXT"),
    consistency: unknown("REQUIRES_VERIFIED_ACTIVITY_LEVEL_REPLAY_METRICS"),
  };
}
