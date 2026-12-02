import type { ShadowDarts } from "../shared/darts-rules/shadow.ts";
import type { X01PlayerProfile } from "./x01-player-profile.ts";

export const MIN_X01_REPLAY_DARTS = 100;\nexport const MIN_X01_REPLAY_ACTIVITIES = 3;

export type X01ShadowReplayAdapter =
  | { status: "NOT_READY"; reason: string; availableDarts: number; requiredDarts: number }
  | { status: "READY"; profile: ShadowDarts; replayDarts: number };

/**
 * Narrow bridge from measured X01 outcomes into the existing Shadow visit planner.
 *
 * This intentionally does not infer a target from physical hits, nor manufacture
 * finishing/pressure rates. It is only ready when the profile contains at least
 * 60 replay-safe scoring darts (bust visits, unopened darts and checkout darts
 * are already excluded by the profile projection). With that sample size the
 * planner samples scoringDist directly, so the neutral primarySeg fields are
 * unreachable compatibility placeholders rather than inferred player traits.
 *
 * Checkout behaviour remains the planner's explicit skill-level fallback until
 * trustworthy checkout-attempt evidence exists.
 */
export function adaptX01ProfileForShadowReplay(profile: X01PlayerProfile): X01ShadowReplayAdapter {
  const replay = profile.scoring.replayDistribution;
  if (replay.status !== "MEASURED" || replay.sampleSize < MIN_X01_REPLAY_DARTS ||\n      profile.scoring.replayActivityCount < MIN_X01_REPLAY_ACTIVITIES) {
    return {
      status: "NOT_READY",
      reason: replay.status === "UNKNOWN" ? replay.reason :\n        replay.sampleSize < MIN_X01_REPLAY_DARTS ? "INSUFFICIENT_REPLAY_SAFE_SCORING_DARTS" :\n          "INSUFFICIENT_INDEPENDENT_REPLAY_ACTIVITIES",
      availableDarts: replay.status === "MEASURED" ? replay.sampleSize : 0,
      requiredDarts: MIN_X01_REPLAY_DARTS,
    };
  }

  const scoringDist = replay.value.map(d => ({ seg: d.segment, mult: d.multiplier, n: d.count }));
  return {
    status: "READY",
    replayDarts: replay.sampleSize,
    profile: {
      primarySeg: 20,
      treblePct: 0,
      singlePct: 0,
      doubleHitPct: 0.08,
      computedAvg: 0,
      scoringDist,
      doubleRates: {},
      doubleRateAttempts: {},
      doubleRateHits: {},
      doubleAttempts: 0,
      doubleHits: 0,
      pressureDoubleHitPct: null,
      thin: false,
    },
  };
}
