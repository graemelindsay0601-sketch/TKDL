/**
 * Online Cricket (Graeme, 20 Dec 2026): the match state both devices see, like online-x01.ts. Pure (no
 * database), so the rules can be tested on their own.
 *
 * Standard Cricket on 20 to 15 and the bull. Each player enters their own three darts on their own device
 * (a number and a ring, or a miss). Three marks close a number; once you've closed it, more hits score its
 * value while the other player still has it open. The leg goes to whoever closes everything with at least
 * as many points. The outer bull is one mark, the bullseye two.
 */

export const CRICKET_NUMS = [20, 19, 18, 17, 16, 15, 25] as const;
export type CricketDart = { seg: number; mult: 0 | 1 | 2 | 3 };
export type CricketVisit = { leg: number; seat: 0 | 1; darts: CricketDart[]; marks: number; points: number; closedLeg: boolean; at: string };
export type CricketSettings = { game: "cricket"; legs: number; league?: boolean; stake?: number };
export type CricketState = {
  leg: number;
  legStarter: 0 | 1;
  turn: 0 | 1;
  /** Marks per number (CRICKET_NUMS order), capped at 3. */
  marks: [number[], number[]];
  points: [number, number];
  legsWon: [number, number];
  visits: CricketVisit[];
  query: { visit: number; by: 0 | 1; at: string } | null;
  winner: 0 | 1 | null;
};

export function legsNeeded(s: { legs: number }): number { return Math.floor(Math.max(1, s.legs) / 2) + 1; }
const zero = () => CRICKET_NUMS.map(() => 0);

export function newCricketState(firstSeat: 0 | 1 = 0): CricketState {
  return { leg: 1, legStarter: firstSeat, turn: firstSeat, marks: [zero(), zero()], points: [0, 0], legsWon: [0, 0], visits: [], query: null, winner: null };
}

export type CricketError = "not_your_turn" | "finished" | "bad_darts";

/** A dart is a miss (seg 0) or a number 1–20 / 25 with a ring; the bull has no treble. Numbers off the board's cricket set count as misses. */
function validDart(d: CricketDart): boolean {
  if (!d || !Number.isInteger(d.seg) || !Number.isInteger(d.mult)) return false;
  if (d.seg === 0) return d.mult === 0;
  if (d.seg === 25) return d.mult === 1 || d.mult === 2;
  return d.seg >= 1 && d.seg <= 20 && d.mult >= 1 && d.mult <= 3;
}

/** Apply one visit (up to three darts) from `seat`. Returns the new state, or why it was refused. */
export function applyCricketVisit(st: CricketState, s: CricketSettings, seat: 0 | 1, darts: CricketDart[], now = new Date().toISOString()): CricketState | CricketError {
  if (st.winner !== null) return "finished";
  if (st.turn !== seat) return "not_your_turn";
  if (!Array.isArray(darts) || darts.length < 1 || darts.length > 3 || !darts.every(validDart)) return "bad_darts";
  const next: CricketState = structuredClone(st);
  next.query = null;
  const me = seat, them = (seat === 0 ? 1 : 0) as 0 | 1;
  let marks = 0, points = 0, closedLeg = false;
  for (const d of darts) {
    const i = CRICKET_NUMS.indexOf(d.seg as typeof CRICKET_NUMS[number]);
    if (i < 0 || d.mult === 0) continue;
    marks += d.mult;
    const mine = next.marks[me][i];
    const toClose = Math.max(0, 3 - mine);
    const used = Math.min(d.mult, toClose);
    next.marks[me][i] = mine + used;
    const extra = d.mult - used;
    if (extra > 0 && next.marks[them][i] < 3) { const p = extra * d.seg; next.points[me] += p; points += p; }
    if (isLegWon(next, me)) { closedLeg = true; break; } // darts after the winning one don't count
  }
  next.visits.push({ leg: st.leg, seat, darts, marks, points, closedLeg, at: now });
  if (!closedLeg) { next.turn = them; return next; }
  next.legsWon[me] += 1;
  if (next.legsWon[me] >= legsNeeded(s)) { next.winner = me; return next; }
  next.leg += 1;
  next.legStarter = (st.legStarter === 0 ? 1 : 0);
  next.turn = next.legStarter;
  next.marks = [zero(), zero()];
  next.points = [0, 0];
  return next;
}

function isLegWon(st: CricketState, seat: 0 | 1): boolean {
  const other = seat === 0 ? 1 : 0;
  return st.marks[seat].every(m => m >= 3) && st.points[seat] >= st.points[other];
}

/** Take back your own last visit while it's still the last one (rebuilds the leg from its visits). */
export function undoCricket(st: CricketState, s: CricketSettings, seat: 0 | 1): CricketState | "nothing_to_undo" {
  const last = st.visits[st.visits.length - 1];
  if (!last || last.seat !== seat) return "nothing_to_undo";
  // Replay everything except the last visit from the start of the match.
  let out = newCricketState(st.visits.length ? firstStarter(st) : 0);
  for (const v of st.visits.slice(0, -1)) {
    const n = applyCricketVisit(out, s, v.seat, v.darts, v.at);
    if (typeof n === "string") return "nothing_to_undo";
    out = n;
  }
  return out;
}
function firstStarter(st: CricketState): 0 | 1 { return st.visits[0]?.seat ?? 0; }

/** Marks per round (3 darts), the usual Cricket measure. */
export function mpr(st: CricketState, seat: 0 | 1): number {
  const v = st.visits.filter(x => x.seat === seat);
  return v.length ? Math.round((v.reduce((t, x) => t + x.marks, 0) / v.length) * 100) / 100 : 0;
}

export function cricketMatchStats(st: CricketState, seat: 0 | 1) {
  const v = st.visits.filter(x => x.seat === seat);
  return { darts: v.reduce((t, x) => t + x.darts.length, 0), visits: v.length, marks: v.reduce((t, x) => t + x.marks, 0), mpr: mpr(st, seat) };
}
