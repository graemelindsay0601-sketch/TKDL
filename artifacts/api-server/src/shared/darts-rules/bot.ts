/**
 * X01 bot visit planner shared by GameScorer and the Career server.
 *
 * For straight-in play this is the long-standing TKDL bot (same probabilities and
 * the same Math.random call order when no rng is supplied). A2.5 adds:
 *  - an injectable rng so a Career match can be regenerated on the server;
 *  - double-in awareness: an unopened bot aims at a double dart by dart, and only
 *    the darts after the opening double score.
 */
import { corkDart, CHOICE_DARTS, type Dart, type PlayerIdx, type X01Format, type LegGame } from "./x01.ts";
import { applyCricketDart, copyCricket, cricketAim, cricketWon, type CricketBoard } from "./cricket.ts";
import { seededRandom, type Random } from "./random.ts";
import { botBullThrow, resolveBullUp, type BullThrow } from "./bull-up.ts";

export type BotSkill = { avg: number; sd: number; checkoutPct: number; hitAcc: number };

function makeDart(seg: number, mult: 1 | 2 | 3, ring?: "inner" | "outer"): Dart {
  const val = seg === 25 ? (mult === 2 ? 50 : 25) : seg * mult;
  const lbl = seg === 25 ? (mult === 2 ? "DB" : "Bull") : mult === 3 ? `T${seg}` : mult === 2 ? `D${seg}` : (ring === "inner" ? `${seg}i` : `${seg}`);
  return { segment: seg, multiplier: mult, value: val, label: lbl, ring: mult === 1 ? ring : undefined };
}
export const BOT_MISS: Dart = { segment: 0, multiplier: 1, value: 0, label: "Miss" };

function gauss(mean: number, sd: number, rng: Random): number {
  const u1 = Math.max(rng(), 1e-10);
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng());
  return mean + sd * z;
}

function dartForValue(v: number): Dart {
  if (v === 0) return BOT_MISS;
  if (v === 50) return makeDart(25, 2);
  if (v === 25) return makeDart(25, 1);
  if (v <= 20) return makeDart(v, 1);
  if (v <= 40 && v % 2 === 0) return makeDart(v / 2, 2);
  if (v <= 57 && v % 3 === 0) return makeDart(v / 3, 3);
  if (v <= 40) return makeDart(20, 1);
  return makeDart(20, 3);
}

const REACHABLE: number[] = (() => {
  const values = new Set<number>([0, 25, 50]);
  for (let seg = 1; seg <= 20; seg++) { values.add(seg); values.add(seg * 2); values.add(seg * 3); }
  return Array.from(values).sort((a, b) => b - a);
})();

/** Fat bull (soft-tip): an outer bull scores 50, so a planned 25 cannot exist. */
const REACHABLE_FAT = REACHABLE.filter(v => v !== 25);

/** k real dart values (k = 1..3) summing exactly to target, or null. */
function decompose(target: number, k: number, values: readonly number[] = REACHABLE): number[] | null {
  if (k === 1) return values.includes(target) ? [target] : null;
  for (const v of values) {
    if (v > target) continue;
    const rest = decompose(target - v, k - 1, values);
    if (rest) return [v, ...rest];
  }
  return null;
}

/** Split a scoring total into k legal darts summing exactly to it (stepping down over bogey totals). */
export function splitScore(total: number, k: number, fatBull = false): Dart[] {
  if (total <= 0) return Array.from({ length: k }, () => BOT_MISS);
  const target = Math.min(60 * k, total);
  for (let adjust = 0; adjust <= 3 && target - adjust >= 0; adjust++) {
    const hit = decompose(target - adjust, k, fatBull ? REACHABLE_FAT : REACHABLE);
    if (hit) return hit.map(dartForValue);
  }
  return [dartForValue(Math.min(60, target)), ...Array.from({ length: k - 1 }, () => BOT_MISS)];
}

function checkoutDarts(remaining: number): [Dart, Dart, Dart] | null {
  if (remaining === 50) return [BOT_MISS, BOT_MISS, makeDart(25, 2)];
  if (remaining >= 2 && remaining <= 40 && remaining % 2 === 0) return [BOT_MISS, BOT_MISS, makeDart(remaining / 2, 2)];
  if (remaining > 60 && remaining <= 110) {
    const rest = remaining - 60;
    if (rest === 50) return [makeDart(20, 3), BOT_MISS, makeDart(25, 2)];
    if (rest <= 40 && rest % 2 === 0) return [makeDart(20, 3), BOT_MISS, makeDart(rest / 2, 2)];
  }
  if (remaining > 57 && remaining <= 107) {
    const rest = remaining - 57;
    if (rest <= 40 && rest % 2 === 0) return [makeDart(19, 3), BOT_MISS, makeDart(rest / 2, 2)];
  }
  if (remaining % 2 === 1 && remaining >= 3 && remaining <= 41) return [makeDart(1, 1), BOT_MISS, makeDart((remaining - 1) / 2, 2)];
  if (remaining > 100 && remaining <= 170) {
    const r2 = remaining - 120;
    if (r2 === 50) return [makeDart(20, 3), makeDart(20, 3), makeDart(25, 2)];
    if (r2 >= 2 && r2 <= 40 && r2 % 2 === 0) return [makeDart(20, 3), makeDart(20, 3), makeDart(r2 / 2, 2)];
    const r3 = remaining - 117;
    if (r3 >= 2 && r3 <= 40 && r3 % 2 === 0) return [makeDart(20, 3), makeDart(19, 3), makeDart(r3 / 2, 2)];
    const r4 = remaining - 60 - 40;
    if (r4 >= 1 && r4 <= 20) return [makeDart(20, 3), makeDart(r4, 1), makeDart(20, 2)];
  }
  return null;
}

/** Per-dart probability of hitting an aimed double, derived from the bot's per-visit checkout rate. */
export const perDartDoubleRate = (cfg: BotSkill) => 1 - Math.pow(1 - Math.max(0, Math.min(0.99, cfg.checkoutPct)), 1 / 3);

export type BotVisitOptions = { doubleOut: boolean; opened?: boolean; rng?: Random; masterOut?: boolean; fatBull?: boolean;
  /** Finishing gets harder the more darts it needs (Practice bots and Shadows). Off by default: Career bots and
   *  their seeded replays keep the original flat checkout chance. */
  gradedFinish?: boolean };

/**
 * The chance a bot takes out `remaining` this visit when finishing is graded: its checkout chance for a one-dart
 * finish, times its accuracy for every extra dart the finish needs (a 2-dart finish needs one more hit, a
 * 3-dart finish two). 0 when there's no finish.
 */
export function gradedCheckoutChance(remaining: number, cfg: BotSkill, options: Pick<BotVisitOptions, "masterOut" | "fatBull"> = {}): number {
  const plan = options.masterOut ? masterCheckoutDarts(remaining, !!options.fatBull) : checkoutDarts(remaining);
  if (!plan) return 0;
  const needed = plan.filter(d => d.value > 0).length;
  return Math.max(0, Math.min(1, cfg.checkoutPct * Math.pow(Math.max(0, Math.min(1, cfg.hitAcc)), needed - 1)));
}

/** Master-out finishing darts (double, treble, or the bull — with a fat bull any bull is the 50). */
const MASTER_FINISHERS: Dart[] = [makeDart(25, 2), ...Array.from({ length: 20 }, (_, i) => makeDart(20 - i, 3)), ...Array.from({ length: 20 }, (_, i) => makeDart(20 - i, 2))];
/** Soft-tip master-out checkout plan in the same shape as the steel-tip one (set-up darts, then the finisher). */
function masterCheckoutDarts(remaining: number, fatBull: boolean): [Dart, Dart, Dart] | null {
  const values = fatBull ? REACHABLE_FAT : REACHABLE;
  for (const finisher of MASTER_FINISHERS) {
    if (finisher.value === remaining) return [BOT_MISS, BOT_MISS, finisher];
  }
  for (const finisher of MASTER_FINISHERS) {
    const rest = remaining - finisher.value;
    if (rest > 0 && values.includes(rest)) return [dartForValue(rest), BOT_MISS, finisher];
  }
  for (const finisher of MASTER_FINISHERS) {
    const rest = remaining - finisher.value;
    const pair = rest > 0 ? decompose(rest, 2, values) : null;
    if (pair) return [dartForValue(pair[0]), dartForValue(pair[1]), finisher];
  }
  return null;
}

/**
 * Plan a bot's three darts for a visit. The scorer still applies every dart
 * through the shared rules, so a plan can never bend the rules.
 */
export function planBotX01Visit(remaining: number, cfg: BotSkill, options: BotVisitOptions): [Dart, Dart, Dart] {
  const rng = options.rng ?? Math.random;
  const opened = options.opened ?? true;
  if (!opened) return planDoubleInVisit(remaining, cfg, options.doubleOut, rng);
  // Steel-tip keeps its exact rng call order (<= 170), so existing seeded sessions replay identically.
  // Graded finishing only changes the threshold: the same single rng() call keeps every seeded order intact.
  if (remaining <= (options.masterOut ? 180 : 170) && rng() < (options.gradedFinish ? gradedCheckoutChance(remaining, cfg, options) : cfg.checkoutPct)) {
    const co = options.masterOut ? masterCheckoutDarts(remaining, !!options.fatBull) : checkoutDarts(remaining);
    if (co) return co;
  }
  const minLeft = options.doubleOut || options.masterOut ? 2 : 0;
  const maxScore = Math.max(0, Math.min(180, remaining - minLeft));
  const visitScore = Math.max(0, Math.min(maxScore, Math.round(gauss(cfg.avg, cfg.sd, rng))));
  return splitScore(visitScore, 3, !!options.fatBull) as [Dart, Dart, Dart];
}

/** Unopened: aim at D20 dart by dart; once a double lands, the remaining darts score normally. */
function planDoubleInVisit(remaining: number, cfg: BotSkill, doubleOut: boolean, rng: Random): [Dart, Dart, Dart] {
  const p = perDartDoubleRate(cfg);
  const darts: Dart[] = [];
  let left = remaining;
  for (let i = 0; i < 3; i++) {
    const roll = rng();
    if (roll < p && left - 40 >= (doubleOut ? 2 : 0)) {
      darts.push(makeDart(20, 2));
      left -= 40;
      const k = 2 - i;
      if (k > 0) {
        const minLeft = doubleOut ? 2 : 0;
        const max = Math.max(0, Math.min(60 * k, left - minLeft));
        const total = Math.max(0, Math.min(max, Math.round(gauss(cfg.avg * k / 3, cfg.sd * Math.sqrt(k / 3), rng))));
        darts.push(...splitScore(total, k));
      }
      break;
    }
    // A missed double usually lands in the single or outside the wire.
    darts.push(rng() < 0.6 ? makeDart(20, 1) : BOT_MISS);
  }
  return darts as [Dart, Dart, Dart];
}

/** Bot planning options for a match format (soft-tip adds master out and the fat bull). */
export const botOptionsFor = (format: Pick<X01Format, "outRule" | "bull">) =>
  ({ doubleOut: format.outRule === "DOUBLE", masterOut: format.outRule === "MASTER", fatBull: format.bull === "FAT" });

/** The bot's cork dart for a leg: seeded by leg and throw index, so the server regenerates exactly the same dart. */
export const botCorkDart = (cfg: BotSkill, seed: string, legNo: number, throwIndex: number, kind: "limit" | "choice" = "limit"): Dart =>
  corkDart(botBullThrow(cfg.hitAcc, seededRandom(seed, kind === "choice" ? "choice-cork" : "cork", legNo, throwIndex)));

/** The bot's game for a Choice leg it won the cork for: Cricket if it marks better than it scores, else 01. */
export function botChoiceDart(cfg: BotSkill, seed: string, legNo: number): Dart {
  const lean = seededRandom(seed, "choice", legNo)();
  const prefersCricket = cfg.hitAcc >= 0.5 ? lean < 0.65 : lean < 0.35;
  const game: LegGame = prefersCricket ? "CRICKET" : "X01";
  return CHOICE_DARTS[game];
}

/**
 * Cricket visit for the bot: aims like a sensible player (close the highest open number, score when
 * behind) and lands trebles, singles or neighbours from its accuracy. Planned dart by dart from the
 * board at the start of the visit, so the server regenerates exactly the same visit.
 */
export function planBotCricketVisit(start: CricketBoard, me: PlayerIdx, cfg: BotSkill, rng: Random): [Dart, Dart, Dart] {
  const board = copyCricket(start), acc = Math.max(0, Math.min(1, cfg.hitAcc));
  const darts: Dart[] = [];
  for (let i = 0; i < 3; i++) {
    const target = cricketAim(board, me), r = rng();
    let d: Dart;
    if (target === 25) {
      const inner = 0.05 + 0.2 * acc, outer = 0.18 + 0.3 * acc;
      d = r < inner ? makeDart(25, 2) : r < inner + outer ? makeDart(25, 1) : r < 0.85 ? makeDart(BOARD_ORDER_SHARED[Math.floor(rng() * 20)], 1) : BOT_MISS;
    } else {
      const treble = 0.06 + 0.3 * acc, single = 0.35 + 0.25 * acc;
      const idx = BOARD_ORDER_SHARED.indexOf(target);
      const neighbour = BOARD_ORDER_SHARED[(idx + (rng() < 0.5 ? 19 : 1)) % 20];
      d = r < treble ? makeDart(target, 3) : r < treble + single ? makeDart(target, 1) : r < 0.97 ? makeDart(neighbour, 1) : BOT_MISS;
    }
    darts.push(d);
    applyCricketDart(board, me, d);
    if (cricketWon(board, me)) { while (darts.length < 3) darts.push(BOT_MISS); break; }
  }
  return darts as [Dart, Dart, Dart];
}
const BOARD_ORDER_SHARED = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

/** Who threw each cork dart, replaying the cork order (starter first, re-throws reversed). */
export function corkThrowers(starter: PlayerIdx, throws: readonly BullThrow[]): PlayerIdx[] {
  return throws.map((_, i) => resolveBullUp(starter, throws.slice(0, i)).nextThrower!);
}

// For the Shadow Bot planner (shadow.ts): the same dart maker and checkout routes.
export { makeDart as makeBotDart, checkoutDarts as botCheckoutPlan };
