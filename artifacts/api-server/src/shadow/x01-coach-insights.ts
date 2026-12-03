/**
 * X01 coach insights (Shadow Stage 4, experimental).
 *
 * Plain-language observations built only from what an X01 profile has actually measured. Each one
 * needs an explicit minimum sample (the constants below) and always carries its denominator, so a
 * lightly sampled number is never presented as a finding. Anything the evidence can't support is
 * listed as withheld, with what's missing, rather than guessed.
 *
 * Deliberately NOT inferred (see docs/shadow-bot/SB2.1B-X01-player-dna-plan.md):
 *  - finishing / doubles: the sources don't mark genuine checkout attempts, and score proximity is
 *    not allowed as a stand-in;
 *  - what the player was aiming at: physical hits only, so nothing here claims intent;
 *  - consistency and pressure.
 */
import type { EvidenceConfidence, X01PlayerProfile } from "./x01-player-profile.ts";

/** Same gate as the Shadow replay adapter: one long match can't unlock a finding on its own. */
export const COACH_MIN_SCORING_DARTS = 100;
export const COACH_MIN_ACTIVITIES = 3;
export const COACH_MIN_TREBLE_DARTS = 150;
export const COACH_MIN_TWENTY_AREA_DARTS = 100;
export const COACH_MIN_ELIGIBLE_DARTS = 100;

/** Practice/bot skill bands (3-dart averages), as used by the Testing Grounds tiers. */
const BANDS: [string, number][] = [["Beginner", 26], ["Amateur", 45], ["Club", 62], ["County", 80], ["Pro", 95], ["Elite", 108]];

export type CoachInsight = {
  id: "SCORING_AVERAGE" | "TREBLE_RATE" | "TWENTY_AREA_SPREAD" | "OFF_BOARD";
  title: string;
  detail: string;
  value: number;
  sampleSize: number;
  activities: number;
  confidence: EvidenceConfidence;
  basis: "MEASURED";
};
export type WithheldInsight = {
  id: "SCORING_AVERAGE" | "TREBLE_RATE" | "TWENTY_AREA_SPREAD" | "OFF_BOARD" | "FINISHING" | "CONSISTENCY" | "PRESSURE";
  title: string;
  reason: string;
  have?: { darts: number; activities: number };
  need?: { darts: number; activities: number };
};
export type CoachReport = { insights: CoachInsight[]; withheld: WithheldInsight[] };

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const r1 = (v: number) => Math.round(v * 10) / 10;
const conf = (darts: number, activities: number): EvidenceConfidence =>
  darts >= 500 && activities >= 10 ? "HIGH" : darts >= 100 && activities >= 3 ? "MEDIUM" : "LOW";
const from = (darts: number, activities: number) => `from ${darts.toLocaleString("en-GB")} darts in ${activities} game${activities === 1 ? "" : "s"}`;

export function buildCoachReport(p: X01PlayerProfile): CoachReport {
  const insights: CoachInsight[] = [];
  const withheld: WithheldInsight[] = [];
  const replay = p.scoring.replayDistribution.status === "MEASURED" ? p.scoring.replayDistribution.value : [];
  const n = replay.reduce((s, d) => s + d.count, 0);
  const games = p.scoring.replayActivityCount;
  const short = (id: WithheldInsight["id"], title: string, have: number, need: number) =>
    withheld.push({ id, title, reason: "Not enough evidence yet", have: { darts: have, activities: games }, need: { darts: need, activities: COACH_MIN_ACTIVITIES } });
  const enough = (need: number, have = n) => have >= need && games >= COACH_MIN_ACTIVITIES;

  // Scoring average: ordinary scoring visits only (no busts, no checkout visits).
  if (enough(COACH_MIN_SCORING_DARTS)) {
    const avg = replay.reduce((s, d) => s + d.count * d.segment * d.multiplier, 0) / n * 3;
    const band = [...BANDS].reverse().find(([, b]) => avg >= b);
    insights.push({ id: "SCORING_AVERAGE", title: "Scoring average", value: r1(avg), sampleSize: n, activities: games, confidence: conf(n, games), basis: "MEASURED",
      detail: `${r1(avg)} per 3 darts on ordinary scoring visits, ${from(n, games)}. ${band ? `That's in the ${band[0]} band (${band[1]}+).` : "That's below the Beginner band."} Busts and finishing visits aren't counted.` });
  } else short("SCORING_AVERAGE", "Scoring average", n, COACH_MIN_SCORING_DARTS);

  // Trebles: any treble, and T20 on its own.
  if (enough(COACH_MIN_TREBLE_DARTS)) {
    const trebles = replay.filter(d => d.multiplier === 3).reduce((s, d) => s + d.count, 0);
    const t20 = replay.find(d => d.segment === 20 && d.multiplier === 3)?.count ?? 0;
    insights.push({ id: "TREBLE_RATE", title: "Trebles", value: r1(trebles / n * 100), sampleSize: n, activities: games, confidence: conf(n, games), basis: "MEASURED",
      detail: `${pct(trebles / n)} of scoring darts land in a treble (${trebles} of ${n}); T20 alone is ${pct(t20 / n)}.` });
  } else short("TREBLE_RATE", "Trebles", n, COACH_MIN_TREBLE_DARTS);

  // The 20 area: where darts in 20, 1 and 5 actually land. Describes hits, never aim.
  const area = replay.filter(d => d.segment === 20 || d.segment === 1 || d.segment === 5);
  const areaN = area.reduce((s, d) => s + d.count, 0);
  if (enough(COACH_MIN_TWENTY_AREA_DARTS, areaN)) {
    const spill = area.filter(d => d.segment !== 20).reduce((s, d) => s + d.count, 0);
    insights.push({ id: "TWENTY_AREA_SPREAD", title: "Around the 20", value: r1(spill / areaN * 100), sampleSize: areaN, activities: games, confidence: conf(areaN, games), basis: "MEASURED",
      detail: `Of ${areaN} scoring darts in 20, 1 or 5, ${pct(spill / areaN)} are in 1 or 5. This only shows where darts landed, not what you aimed at.` });
  } else short("TWENTY_AREA_SPREAD", "Around the 20", areaN, COACH_MIN_TWENTY_AREA_DARTS);

  // Off the board, across every eligible dart (including finishing visits).
  const all = p.evidence.dartCount, allGames = p.evidence.activityCount;
  if (p.scoring.missRate.status === "MEASURED" && all >= COACH_MIN_ELIGIBLE_DARTS && allGames >= COACH_MIN_ACTIVITIES) {
    const v = p.scoring.missRate.value;
    insights.push({ id: "OFF_BOARD", title: "Off the board", value: r1(v * 100), sampleSize: all, activities: allGames, confidence: conf(all, allGames), basis: "MEASURED",
      detail: `${pct(v)} of darts scored nothing (${Math.round(v * all)} of ${all}).` });
  } else withheld.push({ id: "OFF_BOARD", title: "Off the board", reason: "Not enough evidence yet",
    have: { darts: all, activities: allGames }, need: { darts: COACH_MIN_ELIGIBLE_DARTS, activities: COACH_MIN_ACTIVITIES } });

  withheld.push(
    { id: "FINISHING", title: "Finishing and doubles", reason: "Games don't record when a double was really being attempted, so it isn't guessed from the score." },
    { id: "CONSISTENCY", title: "Consistency", reason: "Needs verified game-by-game comparisons first." },
    { id: "PRESSURE", title: "Under pressure", reason: "Needs the opponent's checkout situation recorded for each dart." },
  );
  return { insights, withheld };
}
