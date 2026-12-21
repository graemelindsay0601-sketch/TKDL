/**
 * Online X01: the match state both devices see. Pure (no database), so the rules can be tested on their own.
 *
 * Each player types their own visit total on their own device; the server applies it here and both screens
 * update. Seats: 0 = the player who sent the challenge, 1 = the opponent.
 */

export type OnlineSettings = { start: 301 | 501; legs: number; doubleOut: boolean;
  /** League match: at the end both players confirm and it's submitted as a normal league match. */
  league?: boolean; stake?: number };
export type OnlineDart = { seg: number; mult: number; val: number };
/** d: the darts themselves when the visit was entered dart by dart (for the player's Shadow). */
export type OnlineVisit = { leg: number; seat: 0 | 1; score: number; left: number; bust: boolean; checkout: boolean; darts?: number; at: string; d?: OnlineDart[] };
export type OnlineState = {
  leg: number;                 // 1-based
  legStarter: 0 | 1;           // who threw first this leg
  turn: 0 | 1;
  remaining: [number, number];
  legsWon: [number, number];
  visits: OnlineVisit[];
  query: { visit: number; by: 0 | 1; at: string } | null;  // the other player queried a visit
  winner: 0 | 1 | null;
};

/** Scores no single visit can make. */
export const IMPOSSIBLE = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);
/** Finishes that can't be checked out in three darts with a double. */
const BOGEY = new Set([159, 162, 163, 165, 166, 168, 169]);

export function legsNeeded(s: OnlineSettings): number { return Math.floor(Math.max(1, s.legs) / 2) + 1; }

export function newState(s: OnlineSettings, firstSeat: 0 | 1 = 0): OnlineState {
  return { leg: 1, legStarter: firstSeat, turn: firstSeat, remaining: [s.start, s.start], legsWon: [0, 0], visits: [], query: null, winner: null };
}

export type VisitError = "not_your_turn" | "finished" | "bad_score" | "bad_checkout";

/** Apply a visit from `seat`. Returns the new state, or why it was refused. Busts go in as 0 (they still count as a visit). */
export function applyVisit(st: OnlineState, s: OnlineSettings, seat: 0 | 1, score: number, opts: { darts?: number; now?: string; bust?: boolean; dartList?: unknown } = {}): OnlineState | VisitError {
  if (st.winner !== null) return "finished";
  if (st.turn !== seat) return "not_your_turn";
  if (!Number.isInteger(score) || score < 0 || score > 180 || IMPOSSIBLE.has(score)) return "bad_score";
  const before = st.remaining[seat];
  const left = before - score;
  const at = opts.now ?? new Date().toISOString();
  // opts.bust: the scorer knows it was a bust even when the total looks fine (e.g. reached 0 on a single).
  const bust = !!opts.bust || left < 0 || (s.doubleOut && left === 1);
  const checkout = !bust && left === 0;
  if (checkout && s.doubleOut && (score > 170 || BOGEY.has(score))) return "bad_checkout";
  const next: OnlineState = structuredClone(st);
  next.query = null;
  const darts = Math.max(1, Math.min(3, Math.round(opts.darts ?? 3)));
  const d = cleanDarts(opts.dartList, score);
  next.visits.push({ leg: st.leg, seat, score: bust ? 0 : score, left: bust ? before : left, bust, checkout, darts: d ? d.length : darts, at, ...(d ? { d } : {}) });
  if (bust) { next.turn = (seat === 0 ? 1 : 0); return next; }
  next.remaining[seat] = left;
  if (!checkout) { next.turn = (seat === 0 ? 1 : 0); return next; }
  next.legsWon[seat] += 1;
  if (next.legsWon[seat] >= legsNeeded(s)) { next.winner = seat; return next; }
  // Next leg: the other player throws first.
  next.leg += 1;
  next.legStarter = (st.legStarter === 0 ? 1 : 0);
  next.turn = next.legStarter;
  next.remaining = [s.start, s.start];
  return next;
}

/** Take back your own last visit, only while it's still the last one thrown (the other player hasn't thrown since). */
export function undoLast(st: OnlineState, s: OnlineSettings, seat: 0 | 1): OnlineState | "nothing_to_undo" {
  const last = st.visits[st.visits.length - 1];
  if (!last || last.seat !== seat) return "nothing_to_undo";
  // Rebuild from the start: simplest way to be sure legs, starters and remaining all come back right.
  let rebuilt = newState(s, st.visits.length ? firstStarter(st) : 0);
  for (const v of st.visits.slice(0, -1)) {
    const r = applyVisit(rebuilt, s, v.seat, v.bust ? bustScore(rebuilt, s, v.seat) : v.score, { darts: v.darts, now: v.at, bust: v.bust });
    if (typeof r === "string") return "nothing_to_undo";
    rebuilt = r;
  }
  return rebuilt;
}

/** Who threw first in leg 1. */
function firstStarter(st: OnlineState): 0 | 1 {
  const first = st.visits.find(v => v.leg === 1);
  return first ? first.seat : st.legStarter;
}

/** A score that busts from this position (used when replaying a recorded bust). */
function bustScore(st: OnlineState, s: OnlineSettings, seat: 0 | 1): number {
  const rem = st.remaining[seat];
  if (s.doubleOut && rem - 1 >= 0 && rem - 1 <= 180 && !IMPOSSIBLE.has(rem - 1)) return rem - 1; // leaves 1
  for (let x = Math.min(180, rem + 1); x <= 180; x++) if (!IMPOSSIBLE.has(x) && x > rem) return x;
  return 180;
}

/** Three-dart average for a seat over the whole match (by darts thrown; older visits count as 3). */
export function average(st: OnlineState, seat: 0 | 1): number {
  const mine = st.visits.filter(v => v.seat === seat);
  const darts = mine.reduce((a, v) => a + (v.darts ?? 3), 0);
  if (!darts) return 0;
  return Math.round((mine.reduce((a, v) => a + v.score, 0) / darts) * 3 * 10) / 10;
}

/** Match stats in the shape league submissions use (same thresholds as the in-person scorer). */
export function matchStats(st: OnlineState, seat: 0 | 1, s: OnlineSettings) {
  const mine = st.visits.filter(v => v.seat === seat);
  // A checkout attempt: a visit started on a finish you can actually check out (≤170, not a bogey number).
  let attempts = 0;
  for (const v of mine) {
    const before = v.bust ? v.left : v.left + v.score;
    if (before <= 170 && !(s.doubleOut && BOGEY.has(before)) && before > (s.doubleOut ? 1 : 0)) attempts++;
  }
  return {
    darts: mine.reduce((a, v) => a + (v.darts ?? 3), 0),
    s100: mine.filter(v => v.score >= 100).length,
    s140: mine.filter(v => v.score >= 140).length,
    s170: mine.filter(v => v.score >= 170).length,
    s180: mine.filter(v => v.score === 180).length,
    coAttempts: attempts,
    coHits: mine.filter(v => v.checkout).length,
  };
}

/**
 * The darts of a visit entered dart by dart: kept only when they add up to the visit's score
 * (a bust's darts can add up to more). Anything odd is dropped, never trusted.
 */
export function cleanDarts(list: unknown, score: number): OnlineDart[] | undefined {
  if (!Array.isArray(list) || list.length < 1 || list.length > 3) return undefined;
  const out: OnlineDart[] = [];
  for (const x of list as { seg?: unknown; mult?: unknown; val?: unknown }[]) {
    const seg = Number(x?.seg), mult = Number(x?.mult), val = Number(x?.val);
    if (!Number.isInteger(seg) || !Number.isInteger(mult) || !Number.isInteger(val)) return undefined;
    const ok = (seg === 0 && val === 0) || (seg >= 1 && seg <= 20 && mult >= 1 && mult <= 3 && val === seg * mult) || (seg === 25 && (mult === 1 || mult === 2) && val === 25 * mult);
    if (!ok) return undefined;
    out.push({ seg, mult: seg === 0 ? 0 : mult, val });
  }
  return out.reduce((t, x) => t + x.val, 0) >= score ? out : undefined;
}

/** Each player's per-dart darts from a finished online match, in the Shadow's dart-log shape. */
export function shadowDartsOf(st: OnlineState, seat: 0 | 1) {
  const log: { seg: number; mult: number; val: number; phase: "scoring" | "checkout" }[] = [];
  let darts = 0, score = 0, s180 = 0, hits = 0, attempts = 0;
  for (const v of st.visits) {
    if (v.seat !== seat || !v.d) continue;
    // What was left before this visit (a bust keeps the score it started from).
    let rem = v.bust ? v.left : v.left + v.score;
    for (const x of v.d) {
      const finishable = (rem <= 40 && rem % 2 === 0) || rem === 50;
      if (finishable) attempts += 1;
      log.push({ seg: x.seg, mult: x.mult, val: x.val, phase: rem > 170 ? "scoring" : "checkout" });
      rem -= x.val;
      if (rem === 0 && finishable) hits += 1;
    }
    darts += v.d.length; score += v.score; if (v.score === 180) s180 += 1;
  }
  return { darts, score, s180, checkoutHits: hits, checkoutAttempts: attempts, dartLog: log };
}
