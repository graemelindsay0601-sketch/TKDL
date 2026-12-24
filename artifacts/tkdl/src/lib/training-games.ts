/**
 * Training games (Graeme, 23 Dec 2026): six practice games in the style of GoDartsPro and the newer darts apps.
 * Where the original rules aren't published, these are TKDL's own versions, written down here and on each game's rules.
 *
 *  - Two Thirds: a double each round (D1–D20 and the bull, shuffled). Hit it with two of your three darts to pass.
 *    Fail and you lose a life; 3 lives. Score = doubles passed.
 *  - Big Fish: 10 visits. Darts 1 and 2 score as much as they can; dart 3 goes at the bull. Bull (50) doubles the
 *    visit, 25 is worth half again, anything else and the visit is just the first two darts. T20 T20 Bull = Big Fish (240).
 *  - Doubles Lock: D20 down to D1, then the bull. One visit at each, played like a checkout (miss into the single
 *    and you need the half double). Finish it to lock it. Score = doubles locked (out of 21).
 *  - Catch 40: finish every number from 61 to 100 (double out), two visits each. 3 points in 2 darts, 2 in 3 darts,
 *    1 in the second visit. A bust ends that visit (it counts as 3 darts). Max 120.
 *  - 121: 10 rounds, three visits (9 darts) to finish. Finish it and the next one goes up by 1; miss and you go again
 *    on the same number. Score = finishes.
 *  - Matchplay Checkouts: 10 finishes picked at random from 61–120, two visits each, like getting a shot in a match.
 *    2 points first visit, 1 point second.
 *
 * Every game is replayed from each player's darts, so undo and recovery are just "drop the last dart". Turn order:
 * players take a round each (a round can be more than one visit); whoever has played fewest rounds goes next.
 * Pure: no React, so it can be tested on its own.
 */
import type { Dart } from "./dartboard";

export const TRAINING_KEYS = ["two_thirds", "big_fish", "doubles_lock", "catch_40", "nine_dart_121", "matchplay_checkouts"] as const;
export type TrainingKey = typeof TRAINING_KEYS[number];
export const isTrainingKey = (k: string): k is TrainingKey => (TRAINING_KEYS as readonly string[]).includes(k);

export type RoundNote = "PASS" | "FAIL" | "CHECKOUT" | "MISSED" | "SCORE" | "BIG_FISH";
export type Round = { target: string; darts: Dart[]; points: number; note: RoundNote };
export type PlayerState = {
  rounds: Round[];
  score: number;
  /** Two Thirds only. */
  lives: number | null;
  done: boolean;
  /** The current round: what to aim at ("D16", "Bull", "87"), the darts so far, and for checkout games what's left. */
  target: string;
  /** Board numbers to light up (25 = bull). */
  aim: number[];
  roundDarts: Dart[];
  visitDarts: Dart[];
  remaining: number | null;
  /** Visit within the round (checkout games) and how many it allows. */
  visit: number; visits: number;
  /** Rounds in the game (null = until out of lives). */
  totalRounds: number;
  /** 121: the highest number finished. */
  best: number | null;
};

export type GameInfo = { name: string; short: string; unit: string; rules: string };
export const TRAINING_INFO: Record<TrainingKey, GameInfo> = {
  two_thirds: { name: "Two Thirds", short: "Two of three darts in the double", unit: "doubles",
    rules: "Each round you get a double (D1–D20 and the bull, in a random order). Hit it with two of your three darts to pass. Miss and you lose a life; you have 3. Your score is the number of doubles you pass." },
  big_fish: { name: "Big Fish", short: "Two to score, one at the bull", unit: "pts",
    rules: "10 visits. Throw your first two darts for as much as you can, then your third at the bull. Bullseye doubles the visit, 25 adds half again, anything else and the visit is just your first two darts. T20 T20 Bull is the Big Fish: 240." },
  doubles_lock: { name: "Doubles Lock", short: "D20 down to the bull, like a checkout", unit: "locked",
    rules: "Start on D20 and work down to D1, then the bull. One visit at each, played like a finish: hit the single and you need the half double (S20 leaves D10). Finish it to lock it. Your score is the doubles you lock, out of 21." },
  catch_40: { name: "Catch 40", short: "Finish 61 to 100, two visits each", unit: "pts",
    rules: "Check out every number from 61 to 100 (double out) with up to two visits each. Finish in 2 darts for 3 points, in 3 darts for 2, in the second visit for 1. A bust ends that visit. Best possible is 120." },
  nine_dart_121: { name: "121", short: "Nine darts to finish, then go up one", unit: "finishes",
    rules: "Start on 121 with three visits (9 darts) to check out, double out. Finish it and the next one is 122; miss and you go again on the same number. 10 rounds. Your score is how many you finish." },
  matchplay_checkouts: { name: "Matchplay Checkouts", short: "Random 61–120 finishes, match pressure", unit: "pts",
    rules: "10 finishes picked at random from 61 to 120, two visits each, like getting a shot in a match. Finish in your first visit for 2 points, in your second for 1. Everyone gets the same finishes." },
};

const isDbl = (d: Dart) => d.multiplier === 2;
const dblName = (t: number) => (t === 25 ? "Bull" : `D${t}`);

/** Small seeded random (mulberry32) so every player gets the same shuffled targets. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function twoThirdsTargets(seed: number): number[] {
  const r = rng(seed), t = [...Array.from({ length: 20 }, (_, i) => i + 1), 25];
  for (let i = t.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [t[i], t[j]] = [t[j], t[i]]; }
  return t;
}
export function matchplayTargets(seed: number): number[] {
  const r = rng(seed ^ 0x5bd1e995);
  return Array.from({ length: 10 }, () => 61 + Math.floor(r() * 60));
}
const LOCK_TARGETS = [...Array.from({ length: 20 }, (_, i) => 20 - i), 25];

const base = (over: Partial<PlayerState>): PlayerState => ({ rounds: [], score: 0, lives: null, done: false, target: "", aim: [], roundDarts: [], visitDarts: [],
  remaining: null, visit: 1, visits: 1, totalRounds: 0, best: null, ...over });

/** A checkout round: finish `start` (double out) within `visits` visits. Returns null while it's still going. */
function checkoutRound(start: number, darts: Dart[], visits: number): { done: false; remaining: number; visit: number; visitDarts: Dart[] }
  | { done: true; finished: boolean; dartsUsed: number; visitNo: number; used: number } {
  let remaining = start, visitStart = start, visit = 1, inVisit: Dart[] = [], used = 0;
  for (let i = 0; i < darts.length; i++) {
    const d = darts[i]; used++;
    inVisit.push(d);
    const left = remaining - d.value;
    if (left === 0 && isDbl(d)) return { done: true, finished: true, dartsUsed: (visit - 1) * 3 + inVisit.length, visitNo: visit, used };
    if (left < 2) { remaining = visitStart; inVisit = []; if (visit >= visits) return { done: true, finished: false, dartsUsed: visit * 3, visitNo: visit, used }; visit++; continue; }
    remaining = left;
    if (inVisit.length === 3) { visitStart = remaining; inVisit = []; if (visit >= visits) return { done: true, finished: false, dartsUsed: visit * 3, visitNo: visit, used }; visit++; }
  }
  return { done: false, remaining, visit, visitDarts: inVisit };
}

/** Replay one player's darts. Darts past the end of the game are ignored. */
export function replayTraining(key: TrainingKey, darts: readonly Dart[], seed: number): PlayerState {
  const rounds: Round[] = [];
  let i = 0;
  const take = (n: number) => { const s = darts.slice(i, i + n); return s; };

  if (key === "two_thirds") {
    const targets = twoThirdsTargets(seed);
    let lives = 3, score = 0;
    for (const t of targets) {
      if (lives <= 0) break;
      const avail = take(3); let hits = 0, n = 0;
      for (const d of avail) { n++; if (d.segment === t && isDbl(d)) hits++; if (hits >= 2) break; }
      if (hits < 2 && n < 3) return base({ rounds, score, lives, target: dblName(t), aim: [t], roundDarts: avail, visitDarts: avail, totalRounds: targets.length });
      i += n;
      const pass = hits >= 2; if (pass) score++; else lives--;
      rounds.push({ target: dblName(t), darts: avail.slice(0, n), points: pass ? 1 : 0, note: pass ? "PASS" : "FAIL" });
    }
    return base({ rounds, score, lives, done: true, totalRounds: targets.length });
  }

  if (key === "big_fish") {
    let score = 0;
    for (let r = 0; r < 10; r++) {
      const v = take(3);
      if (v.length < 3) return base({ rounds, score, target: v.length < 2 ? "T20" : "Bull", aim: v.length < 2 ? [20] : [25], roundDarts: v, visitDarts: v, totalRounds: 10 });
      i += 3;
      const two = v[0].value + v[1].value, b = v[2];
      const mult = b.segment === 25 ? (b.value === 50 ? 2 : 1.5) : 1;
      const pts = Math.round(two * mult);
      const fish = v[0].value === 60 && v[1].value === 60 && b.value === 50;
      score += pts;
      rounds.push({ target: `Visit ${r + 1}`, darts: v, points: pts, note: fish ? "BIG_FISH" : "SCORE" });
    }
    return base({ rounds, score, done: true, totalRounds: 10 });
  }

  if (key === "doubles_lock") {
    let score = 0;
    for (const t of LOCK_TARGETS) {
      const start = t === 25 ? 50 : t * 2;
      const res = checkoutRound(start, darts.slice(i), 1);
      if (!res.done) return base({ rounds, score, target: dblName(t), aim: [t === 25 ? 25 : res.remaining % 2 === 0 && res.remaining <= 40 ? res.remaining / 2 : t], roundDarts: res.visitDarts,
        visitDarts: res.visitDarts, remaining: res.remaining, totalRounds: LOCK_TARGETS.length });
      const used = darts.slice(i, i + res.used); i += res.used;
      if (res.finished) score++;
      rounds.push({ target: dblName(t), darts: used, points: res.finished ? 1 : 0, note: res.finished ? "CHECKOUT" : "MISSED" });
    }
    return base({ rounds, score, done: true, totalRounds: LOCK_TARGETS.length });
  }

  // Checkout games: Catch 40, 121, Matchplay Checkouts.
  const total = key === "catch_40" ? 40 : 10;
  const visits = key === "nine_dart_121" ? 3 : 2;
  const fixed = key === "matchplay_checkouts" ? matchplayTargets(seed) : null;
  let score = 0, next = 121, best: number | null = null;
  for (let r = 0; r < total; r++) {
    const start = key === "catch_40" ? 61 + r : key === "nine_dart_121" ? next : fixed![r];
    const res = checkoutRound(start, darts.slice(i), visits);
    if (!res.done) {
      const rd = darts.slice(i);
      return base({ rounds, score, target: String(start), aim: res.remaining <= 40 && res.remaining % 2 === 0 ? [res.remaining / 2] : res.remaining === 50 ? [25] : [20],
        roundDarts: rd, visitDarts: res.visitDarts, remaining: res.remaining, visit: res.visit, visits, totalRounds: total, best });
    }
    const used = darts.slice(i, i + res.used); i += res.used;
    let pts = 0;
    if (res.finished) {
      if (key === "catch_40") pts = res.dartsUsed <= 2 ? 3 : res.dartsUsed <= 3 ? 2 : 1;
      else if (key === "matchplay_checkouts") pts = res.visitNo === 1 ? 2 : 1;
      else { pts = 1; best = Math.max(best ?? 0, start); next = start + 1; }
    }
    score += pts;
    rounds.push({ target: String(start), darts: used, points: pts, note: res.finished ? "CHECKOUT" : "MISSED" });
  }
  return base({ rounds, score, done: true, totalRounds: total, visits, best });
}

/** Who throws next: the player still going with the fewest rounds played (ties: the earlier seat). -1 when everyone is done. */
export function nextThrower(states: PlayerState[]): number {
  let who = -1;
  states.forEach((s, k) => { if (!s.done && (who < 0 || s.rounds.length < states[who].rounds.length)) who = k; });
  return who;
}

/** Result line: "7 doubles", "1,240 pts", "4 finishes (best 124)". */
export function scoreText(key: TrainingKey, s: PlayerState): string {
  const u = TRAINING_INFO[key].unit;
  if (key === "nine_dart_121") return `${s.score} ${s.score === 1 ? "finish" : "finishes"}${s.best ? ` (best ${s.best})` : ""}`;
  if (key === "doubles_lock") return `${s.score}/21 locked`;
  return `${s.score.toLocaleString("en-GB")} ${u}`;
}

/** The darts for a Shadow: what each dart was aimed at where the game says (doubles drills, Big Fish). */
export function shadowLog(key: TrainingKey, s: PlayerState): { seg: number; mult: number; val: number; phase: "scoring" | "checkout"; aim?: string }[] {
  return s.rounds.flatMap(r => r.darts.map((d, k) => {
    const out: { seg: number; mult: number; val: number; phase: "scoring" | "checkout"; aim?: string } = { seg: d.segment, mult: d.multiplier, val: d.value, phase: key === "big_fish" ? "scoring" : "checkout" };
    if (key === "two_thirds") out.aim = r.target === "Bull" ? "DB" : r.target;
    if (key === "big_fish") out.aim = k < 2 ? "T20" : "DB";
    return out;
  }));
}
