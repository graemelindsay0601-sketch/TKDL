import { planBotX01Visit, type BotSkill } from "../shared/darts-rules/bot.ts";
import { planShadowX01Visit, type ShadowDarts } from "../shared/darts-rules/shadow.ts";
import { seededRandom } from "../shared/darts-rules/random.ts";

export type X01TestingTier = "beginner" | "amateur" | "club" | "county" | "pro" | "elite";

export const X01_TESTING_TIERS: Record<X01TestingTier, BotSkill> = {
  beginner: { avg: 26, sd: 18, checkoutPct: 0.05, hitAcc: 0.14 },
  amateur: { avg: 45, sd: 15, checkoutPct: 0.18, hitAcc: 0.28 },
  club: { avg: 62, sd: 12, checkoutPct: 0.34, hitAcc: 0.45 },
  county: { avg: 80, sd: 9, checkoutPct: 0.52, hitAcc: 0.62 },
  pro: { avg: 95, sd: 7, checkoutPct: 0.70, hitAcc: 0.78 },
  elite: { avg: 108, sd: 5, checkoutPct: 0.82, hitAcc: 0.88 },
};

type Model = "BASELINE" | "EXPERIMENTAL";
type LegResult = { winner: 0 | 1 | null; darts: [number, number]; scored: [number, number] };

/** The skill ladder for a measured average: the same thresholds the live scorer uses (botLevelForAverage). */
export function testingTierForAverage(avg: number): X01TestingTier {
  if (avg >= 108) return "elite";
  if (avg >= 95) return "pro";
  if (avg >= 80) return "county";
  if (avg >= 62) return "club";
  if (avg >= 45) return "amateur";
  return "beginner";
}
// A Shadow falls back on its own level when it has no measured finishing, as it does in live games;
// only the opponent plays at the chosen tier.
const ownSkill = (p: ShadowDarts) => X01_TESTING_TIERS[testingTierForAverage(Number(p.computedAvg) || 0)];

function simulateLeg(
  model: Model,
  baselineProfile: ShadowDarts,
  experimentalProfile: ShadowDarts,
  skill: BotSkill,
  seed: string,
  legNumber: number,
): LegResult {
  let remaining: [number, number] = [501, 501];
  const darts: [number, number] = [0, 0];
  const scored: [number, number] = [0, 0];
  const random = [
    seededRandom(seed, "TEST_SUBJECT", legNumber, 0),
    seededRandom(seed, "SHARED_OPPONENT", legNumber, 1),
  ] as const;
  const firstThrower = (legNumber - 1) % 2 as 0 | 1;

  for (let visit = 0; visit < 240; visit++) {
    const player = (firstThrower + visit) % 2 as 0 | 1;
    const visitStart = remaining[player];
    const planned = player === 1
      ? planBotX01Visit(remaining[player], skill, { doubleOut: true, rng: random[player], gradedFinish: true })
      : model === "EXPERIMENTAL"
        ? planShadowX01Visit(remaining[player], experimentalProfile, { doubleOut: true, skill: ownSkill(experimentalProfile), rng: random[player] })
        : planShadowX01Visit(remaining[player], baselineProfile, { doubleOut: true, skill: ownSkill(baselineProfile), rng: random[player] });

    let bust = false;
    for (const dart of planned) {
      darts[player]++;
      const after = remaining[player] - dart.value;
      if (after < 0 || after === 1 || (after === 0 && dart.multiplier !== 2)) {
        remaining[player] = visitStart;
        bust = true;
        break;
      }
      remaining[player] = after;
      if (after === 0) {
        scored[player] += visitStart;
        return { winner: player, darts, scored };
      }
    }
    if (!bust) scored[player] += visitStart - remaining[player];
  }

  // A capped leg is reported as a draw rather than manufacturing a winner.
  return { winner: null, darts, scored };
}

function simulateMatch(model: Model, baselineProfile: ShadowDarts, experimentalProfile: ShadowDarts, skill: BotSkill, seed: string, match: number) {
  let legsWon: [number, number] = [0, 0];
  let darts = 0;
  let scored = 0;
  let draws = 0;
  let legsPlayed = 0;
  for (let leg = 1; leg <= 7 && legsWon[0] < 4 && legsWon[1] < 4; leg++) {
    const result = simulateLeg(model, baselineProfile, experimentalProfile, skill, `${seed}:${match}`, leg);
    legsPlayed++;
    if (result.winner === null) draws++;
    else legsWon[result.winner]++;
    darts += result.darts[0];
    scored += result.scored[0];
  }
  return {
    won: legsWon[0] > legsWon[1],
    drawn: legsWon[0] === legsWon[1],
    legsWon: legsWon[0],
    legsLost: legsWon[1],
    darts,
    scoredPoints: scored,
    draws,
    legsPlayed,
    threeDartAverage: darts ? Number((scored * 3 / darts).toFixed(2)) : 0,
    dartsPerLeg: legsPlayed ? Number((darts / legsPlayed).toFixed(1)) : 0,
  };
}

/**
 * Deterministic, read-only A/B test. The selected tier is the opponent and the
 * experimental checkout fallback; the baseline remains the existing bot planner.
 * No simulated dart is written to the evidence ledger or practice history.
 */
export function runX01TestingComparison(input: {
  baselineProfile: ShadowDarts;
  experimentalProfile: ShadowDarts;
  skill: BotSkill;
  seed: string;
  matches: number;
}) {
  if (!Number.isInteger(input.matches) || input.matches < 1 || input.matches > 100) {
    throw new Error("Match count must be between 1 and 100");
  }
  if (!input.seed || input.seed.length > 80) throw new Error("A seed of 1–80 characters is required");

  const run = (model: Model) => {
    const results = Array.from({ length: input.matches }, (_, index) =>
      simulateMatch(model, input.baselineProfile, input.experimentalProfile, input.skill, input.seed, index + 1));
    const wins = results.filter(result => result.won).length;
    const legsWon = results.reduce((sum, result) => sum + result.legsWon, 0);
    const legsLost = results.reduce((sum, result) => sum + result.legsLost, 0);
    const totalDarts = results.reduce((sum, result) => sum + result.darts, 0);
    const totalLegs = results.reduce((sum, result) => sum + result.legsPlayed, 0);
    const totalPoints = results.reduce((sum, result) => sum + result.scoredPoints, 0);
    return {
      matches: input.matches,
      matchWins: wins,
      drawnMatches: results.filter(result => result.drawn).length,
      winRate: Number((wins / input.matches * 100).toFixed(1)),
      legsWon,
      legsLost,
      drawnLegs: results.reduce((sum, result) => sum + result.draws, 0),
      threeDartAverage: totalDarts ? Number((totalPoints * 3 / totalDarts).toFixed(2)) : 0,
      dartsPerLeg: totalLegs ? Number((totalDarts / totalLegs).toFixed(1)) : 0,
    };
  };

  return {
    seed: input.seed,
    opponentTier: input.skill,
    baseline: run("BASELINE"),
    experimental: run("EXPERIMENTAL"),
    note: "Experimental scoring uses eligible measured replay darts; finishing is the player's own (their existing Shadow's measured doubles, or their own level where there are none), as it would be in live games. The chosen tier is the opponent.",
  };
}
