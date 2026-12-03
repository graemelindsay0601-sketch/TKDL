/**
 * Practice Cricket evidence candidate: an untrusted, ordered dart log from the Practice scorer,
 * replayed here against the shared Cricket rules (shared/darts-rules/cricket.ts).
 *
 * Only standard Cricket is accepted for now: one leg, 20–15 and the bull, not cut-throat, two
 * players taking 3-dart visits, starting with `firstThrower`. A replay proves only that the
 * sequence is a legal, finished game. It does not prove who threw it or that the darts were really
 * thrown; callers keep the result in quarantine until the players confirm it.
 */
import { z } from "zod/v4";
import { applyCricketDart, copyCricket, cricketMarksOf, cricketTarget, cricketWon, emptyCricket, validateDart, type CricketBoard, type Dart } from "../shared/darts-rules/index.ts";

export const PRACTICE_CRICKET_MAX_DARTS = 1500;

const candidateSchema = z.object({
  schemaVersion: z.literal(1),
  capture: z.literal("ORDERED_SCORER_LOG"),
  verification: z.literal("UNVERIFIED"),
  game: z.literal("CRICKET"),
  variant: z.literal("STANDARD"),
  firstThrower: z.union([z.literal(0), z.literal(1)]),
  darts: z.array(z.unknown()).min(1).max(PRACTICE_CRICKET_MAX_DARTS),
}).strict();
export type PracticeCricketCandidate = z.infer<typeof candidateSchema>;

export type CricketDartOutcome = "NO_EFFECT" | "MARKED" | "SCORED" | "WON";
export type CricketReplayState = { marks: [number[], number[]]; points: [number, number] };
export type PracticeCricketReplayDart = {
  ordinal: number;
  thrower: 0 | 1;
  visitNumber: number;
  dartNumber: 1 | 2 | 3;
  dart: Dart;
  /** Marks that counted: closing marks plus marks that scored points. */
  effectiveMarks: number;
  closingMarks: number;
  points: number;
  outcome: CricketDartOutcome;
  preState: CricketReplayState;
  postState: CricketReplayState;
};
export type PracticeCricketReplay = {
  firstThrower: 0 | 1;
  winner: 0 | 1;
  darts: PracticeCricketReplayDart[];
  final: CricketReplayState;
};

const snap = (b: CricketBoard): CricketReplayState => ({ marks: [[...b.marks[0]], [...b.marks[1]]], points: [b.points[0], b.points[1]] });

export function replayPracticeCricketCandidate(input: unknown): PracticeCricketReplay {
  const c = candidateSchema.parse(input);
  const board = emptyCricket();
  let thrower: 0 | 1 = c.firstThrower;
  let inVisit = 0;
  const visits: [number, number] = [0, 0];
  const trace: PracticeCricketReplayDart[] = [];
  let winner: 0 | 1 | null = null;

  for (const [ordinal, raw] of c.darts.entries()) {
    if (winner !== null) throw new Error(`Dart ${ordinal + 1}: thrown after the game was already won`);
    const dart = validateDart(raw);
    if (!dart) throw new Error(`Dart ${ordinal + 1}: invalid physical dart`);
    if (inVisit === 0) visits[thrower]++;
    const before = copyCricket(board);
    const i = cricketTarget(dart.segment);
    const have = i < 0 ? 3 : before.marks[thrower][i];
    const closingMarks = i < 0 ? 0 : Math.min(cricketMarksOf(dart), Math.max(0, 3 - have));
    const { points } = applyCricketDart(board, thrower, dart);
    const scoringMarks = points > 0 ? points / (dart.segment === 25 ? 25 : dart.segment) : 0;
    const won = cricketWon(board, thrower);
    trace.push({
      ordinal, thrower, visitNumber: visits[thrower], dartNumber: (inVisit + 1) as 1 | 2 | 3, dart,
      effectiveMarks: closingMarks + scoringMarks, closingMarks, points,
      outcome: won ? "WON" : points > 0 ? "SCORED" : closingMarks > 0 ? "MARKED" : "NO_EFFECT",
      preState: snap(before), postState: snap(board),
    });
    if (won) { winner = thrower; break; }
    if (++inVisit === 3) { inVisit = 0; thrower = thrower === 0 ? 1 : 0; }
  }
  if (trace.length !== c.darts.length) throw new Error(`Dart ${trace.length + 1}: thrown after the game was already won`);
  if (winner === null) throw new Error("Practice Cricket candidate does not contain a finished game");
  return { firstThrower: c.firstThrower, winner, darts: trace, final: snap(board) };
}
