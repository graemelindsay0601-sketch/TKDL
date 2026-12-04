/**
 * Rehearsal (pure, unit-tested): a warm-up leg against your next opponent's Shadow, then a look back
 * once the real match is played.
 *
 * The opponent's Shadow throws one 501 leg with the same planner as Ghost Run, from a seed fixed for
 * you, them and the day, so every attempt that day faces the same leg. Your visits are checked with
 * Ghost Run's checkRun before they count. Nothing here feeds anyone's Shadow profile.
 *
 * The look back links a rehearsal to the first real league match between the two of you that starts
 * after it, within REHEARSAL_LINK_DAYS, and compares only measured facts: who won each, and darts per
 * leg where the real match's legs are known.
 */
export { simulateGhostLeg as simulateRehearsalLeg, checkRun, verdict, londonDay } from "./shadow-ghost-run.ts";
import type { GhostVerdict } from "./shadow-ghost-run.ts";

export const REHEARSAL_LINK_DAYS = 7;

export type RehearsalTake = { verdict: GhostVerdict; yourDarts: number; shadowDarts: number; shadowFinished: boolean };
export type RealMatch = {
  youWon: boolean;
  /** Legs won by each side, when the real match's legs are known. */
  legs: { you: number; them: number } | null;
  /** Darts in each leg won, when known. */
  yourLegDarts: number[];
  theirLegDarts: number[];
};
export type Comparison = { called: boolean | null; headline: string; lines: string[] };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Compare the best rehearsal take with the real match. `them` is the opponent's name. */
export function compare(take: RehearsalTake, real: RealMatch, them: string): Comparison {
  const score = real.legs && real.legs.you + real.legs.them > 1 ? ` ${Math.max(real.legs.you, real.legs.them)}–${Math.min(real.legs.you, real.legs.them)}` : "";
  const called = take.verdict === "TIED" ? null : (take.verdict === "BEAT") === real.youWon;
  const headline = called === null
    ? `Rehearsal was a dead heat; you ${real.youWon ? "won" : "lost"}${score} for real`
    : called
      ? (real.youWon ? `Rehearsal called it: you beat ${them}${score}` : `Rehearsal called it: ${them} won${score}`)
      : (real.youWon ? `Lost the rehearsal, won the real one${score}` : `Won the rehearsal, but ${them} won${score} for real`);
  const lines: string[] = [];
  lines.push(`Rehearsal: you ${plural(take.yourDarts, "dart")}, ${them}'s Shadow ${take.shadowFinished ? plural(take.shadowDarts, "dart") : "didn't finish"}.`);
  if (real.yourLegDarts.length) {
    const best = Math.min(...real.yourLegDarts), d = best - take.yourDarts;
    lines.push(`Your best real leg: ${plural(best, "dart")}${d === 0 ? ", the same as your rehearsal" : `, ${plural(Math.abs(d), "dart")} ${d < 0 ? "quicker" : "slower"} than your rehearsal`}.`);
  }
  if (real.theirLegDarts.length && take.shadowFinished) {
    const best = Math.min(...real.theirLegDarts), d = best - take.shadowDarts;
    lines.push(`${them}'s best real leg: ${plural(best, "dart")}${d === 0 ? ", exactly what their Shadow threw" : `; their Shadow threw ${plural(take.shadowDarts, "dart")}`}.`);
  }
  return { called, headline, lines };
}

/** Darts in each leg won by each side, from a match log ("W"/"L" sides) seen from one player. */
export function legDartsFromLog(legs: { winner: "W" | "L"; visits: { by: "W" | "L"; n: number }[] }[], playerSide: "W" | "L") {
  const mine: number[] = [], theirs: number[] = [];
  for (const leg of legs) {
    const d = leg.visits.filter(v => v.by === leg.winner).reduce((n, v) => n + v.n, 0);
    (leg.winner === playerSide ? mine : theirs).push(d);
  }
  return { mine, theirs };
}
