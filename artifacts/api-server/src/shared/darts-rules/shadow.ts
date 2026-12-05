/**
 * Shadow Bot visit planner, shared by the scorer (vs a shadow in practice) and
 * the server (Shadow Cup simulations), so a shadow plays the same everywhere.
 *
 * Scoring darts are sampled from the player's real outcomes. Checkout routes are
 * replanned after every dart: a missed double can leave a new, easier double and
 * the bot uses its remaining darts rather than burning them on placeholder misses.
 */
import type { Dart } from "./x01.ts";
import type { Random } from "./random.ts";
import { BOT_MISS, makeBotDart, botCheckoutPlan, planBotX01Visit, perDartDoubleRate, type BotSkill } from "./bot.ts";

export type ShadowDarts = {
  primarySeg: number; treblePct: number; singlePct: number; doubleHitPct: number; computedAvg: number;
  scoringDist?: { seg: number; mult: number; n: number }[];
  doubleRates?: Record<string, number>;
  /** Raw per-double sample sizes let us shrink small samples towards the player's overall rate. */
  doubleRateAttempts?: Record<string, number>;
  doubleRateHits?: Record<string, number>;
  doubleAttempts?: number;
  doubleHits?: number;
  pressureDoubleHitPct?: number | null;
  thin?: boolean;
};

const BOARD = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const neighbour = (seg: number, rng: Random) => {
  const i = BOARD.indexOf(seg);
  if (i === -1) return 20;
  return BOARD[(i + (rng() < 0.5 ? 19 : 1)) % 20];
};

export const MIN_REPLAY_DARTS = 60;
const DOUBLE_RATE_PRIOR_ATTEMPTS = 8;
const DEFAULT_SKILL_DOUBLE_RATE = 0.08;

function scoringDart(p: ShadowDarts, rng: Random): Dart {
  const total = p.scoringDist?.reduce((n, d) => n + d.n, 0) ?? 0;
  if (p.scoringDist && total >= MIN_REPLAY_DARTS) {
    let r = rng() * total;
    for (const d of p.scoringDist) { r -= d.n; if (r < 0) return d.seg === 0 ? BOT_MISS : makeBotDart(d.seg, d.mult as 1 | 2 | 3); }
  }
  const r = rng();
  if (r < p.treblePct) return makeBotDart(p.primarySeg, 3);
  if (r < p.treblePct + p.singlePct) return makeBotDart(p.primarySeg, 1);
  return makeBotDart(neighbour(p.primarySeg, rng), 1);
}

function skillDoubleRate(skill?: BotSkill): number {
  return skill ? perDartDoubleRate(skill) : DEFAULT_SKILL_DOUBLE_RATE;
}

/** Small per-number samples are shrunk towards the overall rate instead of trusted raw. */
function doubleRate(seg: number, p: ShadowDarts, skill?: BotSkill): number {
  const fallback = skillDoubleRate(skill);
  const globalAttempts = p.doubleAttempts ?? 0;
  const globalHits = p.doubleHits ?? (p.doubleHitPct * globalAttempts);
  const overall = globalAttempts >= DOUBLE_RATE_PRIOR_ATTEMPTS
    ? p.doubleHitPct
    : globalAttempts > 0
      ? (globalHits + fallback * DOUBLE_RATE_PRIOR_ATTEMPTS) / (globalAttempts + DOUBLE_RATE_PRIOR_ATTEMPTS)
      : fallback;
  const attempts = p.doubleRateAttempts?.[String(seg)];
  const hits = p.doubleRateHits?.[String(seg)];
  if (attempts != null && attempts >= DOUBLE_RATE_PRIOR_ATTEMPTS && hits != null) return hits / attempts;
  if (attempts != null && attempts > 0 && hits != null) {
    return (hits + overall * DOUBLE_RATE_PRIOR_ATTEMPTS) / (attempts + DOUBLE_RATE_PRIOR_ATTEMPTS);
  }
  // Backwards compatibility for older profiles which only carried rates with >=8 attempts.
  if (p.doubleRates?.[String(seg)] != null) return p.doubleRates[String(seg)];
  return Math.max(0, Math.min(1, overall));
}

function doubleDart(seg: number, p: ShadowDarts, pressure: boolean, rng: Random, skill?: BotSkill): Dart {
  const rate = pressure && p.pressureDoubleHitPct != null ? p.pressureDoubleHitPct : doubleRate(seg, p, skill);
  if (rng() < rate) return makeBotDart(seg, 2);
  // A missed double commonly clips the single bed; otherwise it misses the board.
  return rng() < 0.75 ? makeBotDart(seg, 1) : BOT_MISS;
}

function setupDart(target: Dart, p: ShadowDarts, rng: Random): Dart {
  if (target.multiplier === 2) return target;
  if (target.multiplier === 3) {
    const same = target.segment === p.primarySeg;
    const tp = same ? p.treblePct : Math.min(p.treblePct, 0.35);
    const sp = same ? p.singlePct : 0.45;
    const r = rng();
    return r < tp ? target : r < tp + sp ? makeBotDart(target.segment, 1) : makeBotDart(neighbour(target.segment, rng), 1);
  }
  return target;
}

function finishVisit(darts: Dart[]): [Dart, Dart, Dart] {
  while (darts.length < 3) darts.push(BOT_MISS);
  return darts.slice(0, 3) as [Dart, Dart, Dart];
}

export function planShadowX01Visit(remaining: number, p: ShadowDarts, options: { doubleOut: boolean; pressure?: boolean; rng?: Random; skill?: BotSkill }): [Dart, Dart, Dart] {
  const rng = options.rng ?? Math.random;
  if (p.thin) return planBotX01Visit(remaining, { ...(options.skill ?? { avg: 50, sd: 15, checkoutPct: 0.3, hitAcc: 0.45 }), avg: p.computedAvg || 50 }, { doubleOut: options.doubleOut, rng, gradedFinish: true });

  let rem = remaining;
  const darts: Dart[] = [];

  for (let i = 0; i < 3; i++) {
    // Recalculate the best legal route from the actual remaining score after every dart.
    const route = options.doubleOut && rem <= 170 ? botCheckoutPlan(rem) : null;
    const target = route?.find(d => d.value > 0);
    const dart = target
      ? target.multiplier === 2
        ? doubleDart(target.segment, p, !!options.pressure, rng, options.skill)
        : setupDart(target, p, rng)
      : scoringDart(p, rng);

    const after = rem - dart.value;
    darts.push(dart);

    // Keep real busts real. The scorer ends the visit on this dart and restores its start score.
    if (after < 0 || (options.doubleOut && (after === 1 || (after === 0 && dart.multiplier !== 2)))) return finishVisit(darts);
    if (after === 0) return finishVisit(darts);
    rem = after;
  }
  return finishVisit(darts);
}

/** Which boss the latest Shadow Cup champion possesses: picked from the cup week so it stays put all week. */
export function possessedBossIndex(week: string, bossCount: number): number {
  let h = 0; for (const c of week) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return bossCount ? h % bossCount : 0;
}
