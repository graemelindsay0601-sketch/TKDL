// Group games in Practice (3–8 players on one device): the pure rules for X01, Cricket and the
// Around the World family. The scorers in group-game-scorers.tsx keep the state and draw it with
// ModernParty; everything that decides a dart lives here so it can be unit tested.
import type { Dart } from "@/lib/dartboard";

// ── X01 ──────────────────────────────────────────────────────────────────────

export type X01Rules = {
  start: number; doubleIn?: boolean; doubleOut?: boolean; trebleOut?: boolean; masterOut?: boolean;
  bullFinish?: boolean; noTrebles?: boolean; bustResetTo?: number;
};

export function x01RulesFrom(cfg: Record<string, unknown>): X01Rules {
  const trebleOut = !!cfg.trebleOut, masterOut = !!cfg.masterOut, bullFinish = !!cfg.bullFinish;
  return {
    start: Number(cfg.startingScore ?? 501), doubleIn: !!cfg.doubleIn,
    // Double out unless the game says otherwise (or uses a different finish).
    doubleOut: typeof cfg.doubleOut === "boolean" ? cfg.doubleOut : !(trebleOut || masterOut || bullFinish),
    trebleOut, masterOut, bullFinish, noTrebles: !!cfg.noTrebles,
    bustResetTo: typeof cfg.bustResetTo === "number" ? cfg.bustResetTo : undefined,
  };
}

const isBullseye = (d: Dart) => d.segment === 25 && d.value === 50;
export function validOut(r: X01Rules, d: Dart): boolean {
  if (r.bullFinish) return isBullseye(d);
  if (r.doubleOut) return d.multiplier === 2 || isBullseye(d);
  if (r.trebleOut) return d.multiplier === 3;
  if (r.masterOut) return d.multiplier >= 2 || isBullseye(d);
  return true;
}
/** Lowest score you can still finish from under these rules (below it is a bust). */
const minLeave = (r: X01Rules) => (r.bullFinish ? 50 : r.trebleOut ? 3 : r.doubleOut || r.masterOut ? 2 : 1);

export type X01Dart = { kind: "score"; left: number; started: boolean } | { kind: "bust"; left: number; started: boolean } | { kind: "win" };

/**
 * One dart. `left` is the score before it, `visitStart` the score at the start of the visit and
 * `startedAtVisit` whether they were already "in" (double-in) when the visit began.
 */
export function x01Dart(r: X01Rules, left: number, started: boolean, visitStart: number, startedAtVisit: boolean, raw: Dart): X01Dart {
  const d = r.noTrebles && raw.multiplier === 3 ? { ...raw, multiplier: 1 as const, value: raw.segment } : raw;
  if (r.doubleIn && !started) {
    if (!(d.multiplier === 2 || isBullseye(d))) return { kind: "score", left, started: false };
    started = true;
  }
  const rem = left - d.value;
  const bust = (): X01Dart => ({ kind: "bust", left: r.bustResetTo ?? visitStart, started: startedAtVisit });
  if (rem < 0) return bust();
  if (rem === 0) return validOut(r, d) ? { kind: "win" } : bust();
  if (rem < minLeave(r) && minLeave(r) > 1) return bust();
  return { kind: "score", left: rem, started };
}

// ── Cricket ──────────────────────────────────────────────────────────────────

export type CricketRules = { nums: number[]; cutThroat: boolean };
export const cricketRulesFrom = (cfg: Record<string, unknown>, key: string): CricketRules => ({
  nums: key === "tactics" ? [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 25] : cfg.includesBull === false ? [20, 19, 18, 17, 16, 15] : [20, 19, 18, 17, 16, 15, 25],
  cutThroat: !!cfg.cutThroat,
});

export type CricketState = { marks: number[][]; points: number[] };
export const newCricket = (n: number, r: CricketRules): CricketState => ({ marks: Array.from({ length: n }, () => r.nums.map(() => 0)), points: Array(n).fill(0) });

/** Apply one dart for player `p`. Extra marks on a number you've closed score while anyone else still has it open. */
export function cricketDart(r: CricketRules, s: CricketState, p: number, d: Dart): CricketState {
  const i = r.nums.indexOf(d.segment);
  if (i === -1 || d.multiplier < 1) return s;
  const hits = d.segment === 25 ? (d.value === 50 ? 2 : 1) : d.multiplier;
  const marks = s.marks.map(m => [...m]);
  const points = [...s.points];
  const before = marks[p][i];
  const toClose = Math.max(0, 3 - before);
  marks[p][i] = Math.min(3, before + hits);
  const extra = Math.max(0, hits - toClose);
  if (extra > 0) {
    const value = (d.segment === 25 ? 25 : d.segment) * extra;
    const open = marks.map((m, q) => q !== p && m[i] < 3);
    if (r.cutThroat) open.forEach((o, q) => { if (o) points[q] += value; });
    else if (open.some(Boolean)) points[p] += value;
  }
  return { marks, points };
}

/** The winner, if any: closed everything and best on points (most, or fewest in cut-throat), ties included. */
export function cricketWinner(r: CricketRules, s: CricketState, p: number): boolean {
  if (!s.marks[p].every(m => m >= 3)) return false;
  return s.points.every((x, q) => q === p || (r.cutThroat ? s.points[p] <= x : s.points[p] >= x));
}

// ── Around the World family ──────────────────────────────────────────────────

export type SeqTarget = { seg: number; mult: 1 | 2 | 3; label: string };

/** Group games support these sequence games (Shanghai, Straight Line and Grand National come later). */
export const GROUP_SEQUENCE_KEYS = ["around_the_world", "round_the_clock", "around_clock_quick", "around_world_trebles", "round_clock_doubles", "doubles_challenge", "round_the_board", "chase_the_dragon"];

export function sequenceFor(key: string): SeqTarget[] {
  const nums = (m: 1 | 2 | 3, pre = "") => Array.from({ length: 20 }, (_, i) => ({ seg: i + 1, mult: m, label: `${pre}${i + 1}` }));
  switch (key) {
    case "around_the_world": return [...nums(1), { seg: 25, mult: 1, label: "25" }, { seg: 25, mult: 2, label: "Bullseye" }];
    case "round_the_clock": case "around_clock_quick": return nums(1);
    case "around_world_trebles": return nums(3, "T");
    case "round_clock_doubles": return nums(2, "D");
    case "doubles_challenge": return [...nums(2, "D"), { seg: 25, mult: 2, label: "DB" }];
    case "round_the_board": return [...nums(1), ...Array.from({ length: 19 }, (_, i) => ({ seg: 19 - i, mult: 1 as const, label: `${19 - i}` }))];
    case "chase_the_dragon": return [
      ...Array.from({ length: 11 }, (_, i) => ({ seg: i + 10, mult: 3 as const, label: `T${i + 10}` })),
      ...Array.from({ length: 11 }, (_, i) => ({ seg: 20 - i, mult: 2 as const, label: `D${20 - i}` })),
      { seg: 25, mult: 2, label: "DB" }];
    default: return [];
  }
}

/** Where one dart takes you. Same rules as the 2-player scorer: doubles/trebles on a number target skip ahead, never past a bull step. */
export function sequenceDart(key: string, seq: SeqTarget[], pos: number, d: Dart): number {
  const t = seq[pos];
  if (!t || d.segment !== t.seg) return pos;
  const atwBull = key === "around_the_world" && t.seg === 25;
  if (atwBull ? d.multiplier !== t.mult : d.multiplier < t.mult) return pos;
  let next = pos + 1;
  if (t.mult === 1 && t.seg !== 25) {
    next += d.multiplier - 1;
    const bull = seq.findIndex((x, i) => i > pos && x.seg === 25);
    if (bull !== -1) next = Math.min(next, bull);
  }
  return Math.min(next, seq.length);
}

// ── Which games can be played as a group ─────────────────────────────────────

export const GROUP_MIN = 3, GROUP_MAX = 8;
export function groupCapable(g: { key: string; engine: string; config?: string | null }): boolean {
  if (g.engine === "X01") return !g.key.startsWith("pairs_") && g.key !== "double_or_nothing";
  if (g.engine === "Cricket" || g.engine === "Killer") return true;
  if (g.engine === "Sequence") return GROUP_SEQUENCE_KEYS.includes(g.key);
  return false;
}
