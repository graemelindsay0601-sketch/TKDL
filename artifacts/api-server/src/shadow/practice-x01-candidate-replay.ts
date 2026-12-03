import { z } from "zod/v4";
import {
  createMatch, throwDart, validateDart, validateFormat,
  type Dart, type X01Format, type X01MatchState,
} from "../shared/darts-rules/index.ts";

const bestOf = z.number().int().min(1).max(101).refine(n => n % 2 === 1);
const commonFormat = {
  startingScore: z.number().int().min(2).max(3001),
  inRule: z.enum(["STRAIGHT", "DOUBLE"]),
  outRule: z.enum(["STRAIGHT", "DOUBLE", "MASTER", "TREBLE", "BULL"]),
  bull: z.enum(["STANDARD", "FAT"]).optional(),
  roundLimit: z.number().int().min(1).max(50).optional(),
};
const formatSchema = z.discriminatedUnion("unit", [
  z.object({ ...commonFormat, unit: z.literal("LEGS"), bestOfLegs: bestOf }).strict(),
  z.object({ ...commonFormat, unit: z.literal("SETS"), bestOfSets: bestOf, bestOfLegsPerSet: bestOf }).strict(),
]);
const candidateSchema = z.object({
  schemaVersion: z.literal(1),
  capture: z.literal("ORDERED_SCORER_LOG"),
  verification: z.literal("UNVERIFIED"),
  firstThrower: z.union([z.literal(0), z.literal(1)]),
  darts: z.array(z.unknown()).min(1).max(6000),
  format: formatSchema,
}).strict();

export type PracticeX01Candidate = z.infer<typeof candidateSchema>;
export type PracticeX01ReplayDart = {
  ordinal: number;
  thrower: 0 | 1;
  visitNumber: number | null;
  dartNumber: number | null;
  dart: Dart;
  outcome: string;
  preState: Record<string, unknown>;
  postState: Record<string, unknown>;
};
export type PracticeX01Replay = {
  format: X01Format;
  firstThrower: 0 | 1;
  winner: 0 | 1;
  darts: PracticeX01ReplayDart[];
  finalState: X01MatchState;
};

const replayState = (s: X01MatchState): Record<string, unknown> => ({
  scores: [...s.scores], opened: [...s.opened], turn: s.turn,
  setNo: s.setNo, legNo: s.legNo, legs: [...s.legs], sets: [...s.sets],
  totalLegs: [...s.totalLegs], complete: s.complete, winner: s.winner,
});

/**
 * Replays an untrusted Practice candidate through the canonical X01 rules.
 * This proves only that the supplied sequence is a legal completed X01 match.
 * It does NOT prove the player identities, physical board hits, or session origin.
 * Callers must keep the result in quarantine until source ownership/attribution
 * has been independently established.
 */
export function replayPracticeX01Candidate(input: unknown): PracticeX01Replay {
  const candidate = candidateSchema.parse(input);
  const format = candidate.format as X01Format;
  validateFormat(format);

  const visitNumbers: [number, number] = [0, 0];
  let state = createMatch(format, candidate.firstThrower);
  const trace: PracticeX01ReplayDart[] = [];

  for (const [ordinal, raw] of candidate.darts.entries()) {
    const dart = validateDart(raw);
    if (!dart) throw new Error(`Dart ${ordinal + 1}: invalid physical dart`);

    const before = state;
    const thrower = before.turn;
    const isVisitDart = !before.cork && !before.choice;
    const startsVisit = isVisitDart && before.visit === null;
    if (startsVisit) visitNumbers[thrower]++;
    const visitNumber = isVisitDart ? visitNumbers[thrower] : null;
    const dartNumber = isVisitDart ? (before.visit?.darts.length ?? 0) + 1 : null;

    const result = throwDart(before, dart);
    state = result.state;
    trace.push({
      ordinal, thrower, visitNumber, dartNumber, dart,
      outcome: result.outcome,
      preState: replayState(before), postState: replayState(state),
    });
  }

  if (!state.complete || state.winner === null) {
    throw new Error("Practice X01 candidate does not contain a complete match");
  }
  return {
    format, firstThrower: candidate.firstThrower,
    winner: state.winner, darts: trace, finalState: state,
  };
}
