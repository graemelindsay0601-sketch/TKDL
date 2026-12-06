/** Shared practice stats types — kept here to avoid circular deps between scorers.tsx and game-scorer.tsx */

export type DartThrow = {
  seg: number;   // segment number (0=miss, 25=bull/outer bull)
  mult: number;  // 1=single, 2=double, 3=treble
  val: number;   // scored value
  phase: "scoring" | "checkout";  // scoring=score>170, checkout=score≤170
  /** Made up from a typed visit total (Visit total scorer): counts for visit stats, not per-segment stats. */
  typed?: true;
  /** Aim recording: what this dart was thrown at ("T20", "D16", "S5", "25", "DB"); see lib/aim.ts. */
  aim?: string;
  /** The player picked the aim (rather than taking the automatic one). */
  aimSet?: true;
};

export type PracticeStats = {
  // X01-specific (all optional — not all modes have these concepts)
  p1Darts?: number;
  p1Score?: number;
  p1_100s?: number;
  p1_140s?: number;
  p1_170s?: number;
  p1_180s?: number;
  p1CheckoutAttempts?: number;
  p1CheckoutHits?: number;
  dartLog?: DartThrow[];
  // P2 stats — only populated in human-vs-human sessions (no bot)
  p2Darts?: number;
  p2Score?: number;
  p2_100s?: number;
  p2_140s?: number;
  p2_170s?: number;
  p2_180s?: number;
  p2CheckoutAttempts?: number;
  p2CheckoutHits?: number;
  p2DartLog?: DartThrow[];
  /** Ordered standard-Cricket stream (one leg, two humans) captured by the scorer; unverified until server replay. */
  cricketEvidenceCandidate?: {
    schemaVersion: 1;
    capture: "ORDERED_SCORER_LOG";
    verification: "UNVERIFIED";
    game: "CRICKET";
    variant: "STANDARD";
    firstThrower: 0 | 1;
    darts: { segment: number; multiplier: number; value: number }[];
  };
  /** Ordered full-match X01 stream captured by the scorer; unverified until server replay. */
  x01EvidenceCandidate?: {
    schemaVersion: 1;
    capture: "ORDERED_SCORER_LOG";
    verification: "UNVERIFIED";
    firstThrower: 0 | 1;
    darts: { segment: number; multiplier: number; value: number }[];
    format: {
      startingScore: number;
      inRule: "STRAIGHT" | "DOUBLE";
      outRule: "STRAIGHT" | "DOUBLE" | "MASTER" | "TREBLE" | "BULL";
      unit: "LEGS" | "SETS";
      bestOfLegs?: number;
      bestOfSets?: number;
      bestOfLegsPerSet?: number;
      bull?: "STANDARD" | "FAT";
      roundLimit?: number;
    };
  };
  // Mode-specific stats stored as JSON — e.g. Cricket marks, Golf strokes, etc.
  sessionData?: Record<string, unknown>;
  /** X01: every visit of every leg, both players (used by the shadow coach breakdown). */
  legLog?: LegLog[];
};

/**
 * One leg of an X01 game: who won, and each visit's darts (values), score and what was left after it.
 * set / legInSet (set play only), starter and finish were added later, so older logs may not have them.
 */
export type LegLog = {
  winner: 0 | 1; start: [number, number];
  visits: { p: 0 | 1; score: number; left: number; darts: number[]; typed?: boolean }[];
  /** Which set (1-based) this leg was in, in set play. */
  set?: number;
  /** Which leg of its set (1-based), in set play; otherwise the leg number. */
  legInSet?: number;
  /** Who threw first in this leg. */
  starter?: 0 | 1;
  /** The finishing dart, e.g. "D16" or "Bull". */
  finish?: string;
};
