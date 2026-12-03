import { isDeepStrictEqual } from "node:util";
import { validateDart } from "../shared/darts-rules/index.ts";
import type { ActivitySnapshot, Observation, Participant } from "./observation-types.ts";
import { exclusionReason } from "./observation-validation.ts";

export type EvidenceConfidence = "LOW" | "MEDIUM" | "HIGH";
export type Metric<T> =
  | { status: "MEASURED"; value: T; sampleSize: number; confidence: EvidenceConfidence }
  | { status: "UNKNOWN"; reason: string; sampleSize: 0 };

export type X01PlayerProfile = {
  model: "X01_PLAYER_DNA_V1";
  playerId: number;
  generatedAt: string;
  evidence: {
    activityCount: number;
    dartCount: number;
    sourceCoverage: { namespace: string; activities: number; darts: number }[];
    qualityCounts: Record<1 | 2 | 3 | 4 | 5, number>;
    confidence: EvidenceConfidence;
    sourceWatermark: { namespace: string; sourceId: string; revision: number }[];
  };
  scoring: {
    distribution: { segment: number; multiplier: number; count: number }[];
    /** Only darts from non-bust, non-checkout scoring visits; safe for replay sampling. */
    replayDistribution: Metric<{ segment: number; multiplier: number; count: number }[]>;
    replayActivityCount: number;
    missRate: Metric<number>;
    physicalHitCount: number;
  };
  finishing: {
    doubleAttemptRate: Metric<number>;
    perDoubleRates: Metric<Record<string, { attempts: number; hits: number; rate: number }>>;
  };
  consistency: Metric<{ activityCount: number }>;
  pressure: Metric<number>;
  targetPreference: Metric<never>;
};

type EligibleDart = {
  namespace: string;
  sourceId: string;
  revision: number;
  ordinal: number;
  quality: 1 | 2 | 3 | 4 | 5;
  hit: NonNullable<Observation["physicalHit"]>;
  phase: string | null;
  visitKey: string | null;
  openedAfter: boolean | null;
};

const openedAfterDart = (observation: Observation): boolean | null => {
  const turn = observation.preState?.turn;
  const opened = observation.postState?.opened;
  if (!Array.isArray(opened) || typeof turn !== "number" || !Number.isInteger(turn) ||
      typeof opened[turn] !== "boolean") return null;
  return opened[turn] as boolean;
};

const confidenceFor = (darts: number, activities: number): EvidenceConfidence => {
  if (darts >= 500 && activities >= 10) return "HIGH";
  if (darts >= 100 && activities >= 3) return "MEDIUM";
  return "LOW";
};

/**
 * Pure projection over the caller's active canonical snapshots.
 *
 * This deliberately reports only facts that the current X01 evidence contract
 * can support. Physical hits are not intended targets; the present Career
 * adapter does not yet provide a verified checkout-attempt marker, so finishing,
 * pressure, consistency and target preference remain UNKNOWN rather than being
 * guessed from score proximity or the segment that happened to be hit.
 *
 * Pass one current snapshot per source identity (the ingestion projection is
 * already revision-aware). If duplicate source identities are supplied, the
 * highest revision wins; conflicting payloads at the same revision are rejected
 * rather than allowing input order to choose which evidence becomes truth.
 */
export function buildX01PlayerProfile(
  input: readonly ActivitySnapshot[],
  playerId: number,
  generatedAt = new Date(0),
): X01PlayerProfile {
  if (!Number.isSafeInteger(playerId) || playerId <= 0) throw new Error("Invalid player ID");
  if (!Number.isFinite(generatedAt.getTime())) throw new Error("Invalid generation timestamp");

  const latest = new Map<string, ActivitySnapshot>();
  for (const activity of input) {
    if (activity.ownerPlayerId !== playerId) continue;
    const key = JSON.stringify([activity.namespace, activity.sourceId]);
    const current = latest.get(key);
    if (!current || activity.sourceRevision > current.sourceRevision) {
      latest.set(key, activity);
    } else if (activity.sourceRevision === current.sourceRevision &&
        !isDeepStrictEqual(activity, current)) {
      throw new Error("Conflicting snapshots share the same source revision");
    }
  }

  const activities = [...latest.values()].sort((a, b) =>
    a.namespace.localeCompare(b.namespace) || a.sourceId.localeCompare(b.sourceId));
  const eligible: EligibleDart[] = [];

  for (const activity of activities) {
    if (activity.gameFamily !== "X01" || activity.status === "SUPERSEDED" ||
        activity.verification !== "SERVER_VALIDATED_SELF_REPORTED") continue;
    for (const observation of activity.observations) {
      const participant = activity.participants.find(p => p.key === observation.participantKey);
      if (!participant || participant.playerId !== playerId ||
          exclusionReason(activity, participant, observation) !== null ||
          observation.unit !== "DART" || observation.quality < 3 ||
          !validateDart(observation.physicalHit)) continue;
      eligible.push({
        namespace: activity.namespace,
        sourceId: activity.sourceId,
        revision: activity.sourceRevision,
        ordinal: observation.ordinal,
        quality: observation.quality,
        hit: observation.physicalHit!,
        phase: observation.phase,
        visitKey: observation.visitNumber === null || observation.setIndex === null || observation.legIndex === null
          ? null
          : JSON.stringify([activity.namespace, activity.sourceId, observation.participantKey,
            observation.setIndex, observation.legIndex, observation.visitNumber]),
        openedAfter: openedAfterDart(observation),
      });
    }
  }

  eligible.sort((a, b) => a.namespace.localeCompare(b.namespace) ||
    a.sourceId.localeCompare(b.sourceId) || a.ordinal - b.ordinal);

  // A bust rolls back every dart in its visit. Checkout darts and unopened darts
  // are valid physical hits but are not ordinary scoring outcomes for replay.
  const bustVisits = new Set(eligible.filter(d => d.phase === "BUST" && d.visitKey !== null).map(d => d.visitKey!));
  // The terminal checkout outcome is attached only to the finishing dart. Exclude
  // the whole visit so its earlier setup darts cannot leak into ordinary scoring replay.
  const checkoutVisits = new Set(eligible.filter(d =>
    (d.phase === "LEG_WON" || d.phase === "SET_WON" || d.phase === "MATCH_WON") &&
    d.visitKey !== null).map(d => d.visitKey!));
  // A visit is replay-safe only after the scoring engine records its end. This
  // excludes the still-open final visit of an IN_PROGRESS Career session: a later
  // dart could bust and roll back its earlier darts.
  const closedVisits = new Set(eligible.filter(d =>
    d.visitKey !== null && (d.phase === "VISIT_END" || d.phase === "BUST" ||
      d.phase === "LEG_WON" || d.phase === "SET_WON" || d.phase === "MATCH_WON" ||
      d.phase === "ROUND_LIMIT")).map(d => d.visitKey!));
  // The third dart of a leg that never opened can also carry VISIT_END or
  // ROUND_LIMIT. Include terminal darts only when authoritative post-state says
  // this player's side is open; a terminal label alone is not proof of scoring.
  const replayEligible = eligible.filter(d =>
    d.visitKey !== null && closedVisits.has(d.visitKey) &&
    !bustVisits.has(d.visitKey) && !checkoutVisits.has(d.visitKey) &&
    (d.phase === "SCORED" || d.phase === "OPENED" ||
      ((d.phase === "VISIT_END" || d.phase === "ROUND_LIMIT") && d.openedAfter === true)));
  const replayActivityCount = new Set(replayEligible.map(d =>
    JSON.stringify([d.namespace, d.sourceId]))).size;
  const counts = new Map<string, { segment: number; multiplier: number; count: number }>();
  const replayCounts = new Map<string, { segment: number; multiplier: number; count: number }>();
  for (const dart of replayEligible) {
    const key = `${dart.hit.segment}:${dart.hit.multiplier}`;
    const item = replayCounts.get(key) ?? { segment: dart.hit.segment, multiplier: dart.hit.multiplier, count: 0 };
    item.count++;
    replayCounts.set(key, item);
  }
  const sourceCounts = new Map<string, { activities: Set<string>; darts: number }>();
  const qualityCounts: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let misses = 0;
  for (const dart of eligible) {
    const key = `${dart.hit.segment}:${dart.hit.multiplier}`;
    const item = counts.get(key) ?? { segment: dart.hit.segment, multiplier: dart.hit.multiplier, count: 0 };
    item.count++;
    counts.set(key, item);
    if (dart.hit.segment === 0) misses++;
    qualityCounts[dart.quality]++;
    const source = sourceCounts.get(dart.namespace) ?? { activities: new Set<string>(), darts: 0 };
    source.activities.add(dart.sourceId);
    source.darts++;
    sourceCounts.set(dart.namespace, source);
  }

  const activityCount = new Set(eligible.map(d => JSON.stringify([d.namespace, d.sourceId]))).size;
  const dartCount = eligible.length;
  const confidence = confidenceFor(dartCount, activityCount);
  const measured = <T>(value: T, sampleSize: number): Metric<T> =>
    ({ status: "MEASURED", value, sampleSize, confidence: confidenceFor(sampleSize, activityCount) });
  const unknown = <T>(reason: string): Metric<T> => ({ status: "UNKNOWN", reason, sampleSize: 0 });

  const sourceWatermark = activities
    .filter(a => eligible.some(d => d.namespace === a.namespace && d.sourceId === a.sourceId))
    .map(a => ({ namespace: a.namespace, sourceId: a.sourceId, revision: a.sourceRevision }));

  return {
    model: "X01_PLAYER_DNA_V1",
    playerId,
    generatedAt: generatedAt.toISOString(),
    evidence: {
      activityCount,
      dartCount,
      sourceCoverage: [...sourceCounts.entries()].sort(([a], [b]) => a.localeCompare(b))
        .map(([namespace, value]) => ({ namespace, activities: value.activities.size, darts: value.darts })),
      qualityCounts,
      confidence,
      sourceWatermark,
    },
    scoring: {
      distribution: [...counts.values()].sort((a, b) =>
        b.count - a.count || a.segment - b.segment || a.multiplier - b.multiplier),
      replayDistribution: replayEligible.length
        ? {
          status: "MEASURED",
          value: [...replayCounts.values()].sort((a, b) =>
            b.count - a.count || a.segment - b.segment || a.multiplier - b.multiplier),
          sampleSize: replayEligible.length,
          confidence: confidenceFor(replayEligible.length, replayActivityCount),
        }
        : unknown("NO_REPLAY_SAFE_SCORING_DARTS"),
      replayActivityCount,
      missRate: dartCount ? measured(misses / dartCount, dartCount) : unknown("NO_ELIGIBLE_X01_DARTS"),
      physicalHitCount: dartCount,
    },
    finishing: {
      doubleAttemptRate: unknown("SOURCE_DOES_NOT_IDENTIFY_CHECKOUT_ATTEMPTS"),
      perDoubleRates: unknown("SOURCE_DOES_NOT_IDENTIFY_CHECKOUT_ATTEMPTS"),
    },
    consistency: unknown("REQUIRES_VERIFIED_ACTIVITY_LEVEL_REPLAY_METRICS"),
    pressure: unknown("REQUIRES_EXPLICIT_PRESSURE_CONTEXT"),
    targetPreference: unknown("INTENDED_TARGET_IS_NOT_CAPTURED"),
  };
}
