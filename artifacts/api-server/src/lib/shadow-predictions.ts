/**
 * Shadow Predictions (pure, unit-tested): each week the Shadows play out the pairings that keep
 * happening for real (the most-played rivalries of the last couple of months), and the forecast is
 * scored against the first real match between the two that week.
 *
 * A forecast is the Shadow Cup's match simulation (same planner the scorer uses) run many times from
 * fixed seeds, so it's repeatable: who the Shadows favour, how often, and the most likely score.
 */
import { simulateMatch } from "./shadow-cup.ts";
import type { ShadowDarts } from "../shared/darts-rules/index.ts";

export const PREDICTION_SIMS = 200;
export const PREDICTION_PAIRS = 6;
export const LEGS_TO_WIN = 2; // best of three

export type Forecast = { pA: number; likely: string; pick: "A" | "B" };

/** Run the pairing PREDICTION_SIMS times. `pA` is how often A won; `likely` is the commonest score, winner first. */
export function forecast(a: ShadowDarts, b: ShadowDarts, seed: string, sims = PREDICTION_SIMS): Forecast {
  let winsA = 0;
  const scores = new Map<string, number>();
  for (let i = 0; i < sims; i++) {
    const m = simulateMatch(a, b, `${seed}:${i}`, LEGS_TO_WIN);
    if (m.winner === 0) winsA++;
    const k = `${m.winner === 0 ? "A" : "B"} ${Math.max(...m.score)}–${Math.min(...m.score)}`;
    scores.set(k, (scores.get(k) ?? 0) + 1);
  }
  const pA = Math.round((winsA / sims) * 100) / 100;
  const pick = pA >= 0.5 ? "A" : "B";
  // The commonest score for the side the Shadows pick.
  const likely = [...scores.entries()].filter(([k]) => k.startsWith(pick)).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]?.[0].slice(2) ?? `${LEGS_TO_WIN}–0`;
  return { pA, likely, pick };
}

export type Meeting = { a: number; b: number; at: string };
/** The pairings that keep happening: most meetings first, then most recent. Pairs are ordered low id first. */
export function topPairs(meetings: Meeting[], eligible: Set<number>, limit = PREDICTION_PAIRS): { a: number; b: number; n: number }[] {
  const by = new Map<string, { a: number; b: number; n: number; last: string }>();
  for (const m of meetings) {
    if (m.a === m.b || !eligible.has(m.a) || !eligible.has(m.b)) continue;
    const [a, b] = m.a < m.b ? [m.a, m.b] : [m.b, m.a];
    const k = `${a}:${b}`, cur = by.get(k) ?? { a, b, n: 0, last: "" };
    cur.n++; if (m.at > cur.last) cur.last = m.at;
    by.set(k, cur);
  }
  return [...by.values()].sort((x, y) => y.n - x.n || y.last.localeCompare(x.last) || x.a - y.a).slice(0, limit).map(({ a, b, n }) => ({ a, b, n }));
}

/** How a forecast went: did the Shadows' pick win the real match? */
export const called = (pickId: number, realWinnerId: number) => pickId === realWinnerId;

/** "64%" for the pick's side. */
export const confidence = (f: Pick<Forecast, "pA" | "pick">) => Math.round((f.pick === "A" ? f.pA : 1 - f.pA) * 100);
