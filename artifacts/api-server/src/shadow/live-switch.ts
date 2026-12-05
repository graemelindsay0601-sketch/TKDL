/**
 * Path to live, stage 3 (pure, unit-tested): what a switched-on player's live Shadow plays with.
 *
 * Scoring comes from the experimental X01 profile (measured, replay-safe darts that passed every
 * promotion gate). Finishing comes from the player's own existing Shadow profile: the experimental
 * evidence has no measured finishing yet, and borrowing the opponent's skill level (as the Testing
 * Grounds do) would make the Shadow finish like whoever it's playing. The 3-dart average shown and
 * used for rankings stays the existing one, which is measured over all the player's logged darts.
 */
import type { ShadowDarts } from "../shared/darts-rules/shadow.ts";

export const LIVE_MODEL = "X01_EXPERIMENTAL_V1" as const;

type Legacy = ShadowDarts & { scoringDist?: { seg: number; mult: number; n: number }[]; checkoutSegs?: number[] };

/** The player's existing profile with its scoring replaced by the experimental, measured scoring. */
export function liveProfile<T extends Legacy>(legacy: T, experimental: ShadowDarts): T & { thin: false; liveModel: typeof LIVE_MODEL } {
  const dist = (experimental.scoringDist ?? []).filter(d => d.n > 0);
  const total = dist.reduce((n, d) => n + d.n, 0);
  const hits = dist.filter(d => d.seg > 0);
  // Where the player throws most, and how often their scoring darts land in a treble or a single.
  const bySeg = new Map<number, number>();
  for (const d of hits) bySeg.set(d.seg, (bySeg.get(d.seg) ?? 0) + d.n);
  const primarySeg = [...bySeg.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? legacy.primarySeg;
  const share = (m: number) => (total ? Math.round((dist.filter(d => d.seg > 0 && d.mult === m).reduce((n, d) => n + d.n, 0) / total) * 1000) / 1000 : 0);
  return {
    ...legacy,
    scoringDist: dist.map(d => ({ seg: d.seg, mult: d.mult, n: d.n })),
    primarySeg, treblePct: share(3), singlePct: share(1),
    thin: false,
    liveModel: LIVE_MODEL,
  };
}
