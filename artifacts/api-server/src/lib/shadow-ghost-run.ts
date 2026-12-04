/**
 * Ghost Run (pure, unit-tested): a one-leg 501 race against your own Shadow.
 *
 * Your ghost throws one solo leg, dart by dart, with the same planner the scorer and the Shadow Cup
 * use (shared/darts-rules), from a seed fixed for the day, so today's ghost is the same every time
 * you try. You enter your visits; finish in fewer darts than the ghost and you've beaten it.
 *
 * The client sends the visits it scored, so the server checks the leg is one a person could have
 * thrown before it counts (scores possible with three darts, adds up to exactly 501, a real finish).
 */
import { planShadowX01Visit, seededRandom, type ShadowDarts } from "../shared/darts-rules/index.ts";

export type GhostDart = { seg: number; mult: number; val: number };
export type GhostVisit = { darts: GhostDart[]; score: number; left: number; bust?: boolean; checkout?: boolean };
export type GhostLeg = { visits: GhostVisit[]; darts: number; finished: boolean };

export const GHOST_UNLOCK_DARTS = 250;
const MAX_VISITS = 60;

/** One solo 501 double-out leg for this Shadow, from a fixed seed. */
export function simulateGhostLeg(profile: ShadowDarts, seed: string): GhostLeg {
  const rng = seededRandom("ghost-run", seed);
  let left = 501, darts = 0;
  const visits: GhostVisit[] = [];
  for (let v = 0; v < MAX_VISITS; v++) {
    const plan = planShadowX01Visit(left, profile, { doubleOut: true, pressure: false, rng });
    let rem = left; const thrown: GhostDart[] = []; let bust = false, checkout = false;
    for (const d of plan) {
      thrown.push({ seg: d.segment, mult: d.multiplier, val: d.value });
      const after = rem - d.value;
      if (after < 0 || after === 1 || (after === 0 && d.multiplier !== 2)) { bust = true; break; }
      rem = after;
      if (rem === 0) { checkout = true; break; }
    }
    darts += thrown.length;
    const score = bust ? 0 : left - rem;
    if (!bust) left = rem;
    visits.push({ darts: thrown, score, left, ...(bust ? { bust: true } : {}), ...(checkout ? { checkout: true } : {}) });
    if (checkout) return { visits, darts, finished: true };
  }
  return { visits, darts, finished: false };
}

/** London calendar day, used for the daily seed. */
export function londonDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Visit totals no three darts can make. */
const IMPOSSIBLE = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);
/** Finishes no three darts can make on a double. */
const NO_FINISH = new Set([159, 162, 163, 165, 166, 168, 169]);

export type RunCheck = { ok: true; darts: number } | { ok: false; error: string };

/**
 * Is this a leg a person could have thrown? `visits` are visit totals (a bust is 0), the last one
 * the checkout; `lastDarts` is how many darts the finishing visit took.
 */
export function checkRun(visits: number[], lastDarts: number): RunCheck {
  if (!Array.isArray(visits) || visits.length === 0 || visits.length > MAX_VISITS) return { ok: false, error: "That leg has no visits" };
  if (![1, 2, 3].includes(lastDarts)) return { ok: false, error: "The finish takes 1, 2 or 3 darts" };
  let left = 501;
  for (let i = 0; i < visits.length; i++) {
    const v = visits[i];
    if (!Number.isInteger(v) || v < 0 || v > 180 || IMPOSSIBLE.has(v)) return { ok: false, error: `Visit ${i + 1} isn't a possible score` };
    const last = i === visits.length - 1;
    if (last) {
      if (v !== left) return { ok: false, error: "The last visit has to finish the leg" };
      if (v > 170 || NO_FINISH.has(v)) return { ok: false, error: `${v} isn't a finish` };
      if (lastDarts === 1 && !(v === 50 || (v <= 40 && v % 2 === 0))) return { ok: false, error: `${v} can't be finished with one dart` };
      if (lastDarts === 2 && v > 110) return { ok: false, error: `${v} can't be finished with two darts` };
    } else if (v >= left - 1 && v > 0) {
      return { ok: false, error: `Visit ${i + 1} would bust or finish; enter a bust as 0` };
    }
    left -= v;
  }
  return { ok: true, darts: (visits.length - 1) * 3 + lastDarts };
}

export type GhostVerdict = "BEAT" | "TIED" | "LOST";
/** Fewer darts wins. A ghost that never finished is beaten by any finish. */
export function verdict(yourDarts: number, ghost: Pick<GhostLeg, "darts" | "finished">): GhostVerdict {
  if (!ghost.finished || yourDarts < ghost.darts) return "BEAT";
  return yourDarts === ghost.darts ? "TIED" : "LOST";
}
