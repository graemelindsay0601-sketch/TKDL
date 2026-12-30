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
  if (g.engine === "Cricket" || g.engine === "Killer" || g.engine === "DiceDarts") return true;
  if (g.engine === "Sequence") return GROUP_SEQUENCE_KEYS.includes(g.key) || g.key.startsWith("shanghai");
  return GROUP_ROUND_KEYS.includes(g.key);
}

// ── Round games: Halve-It, Bob's 27, Shanghai, Count-Up, Golf, Baseball ─────
// Same rules as the 2-player scorers in scorers.tsx, written once for any number of players.
// Each player throws one visit per round; after the last round the best total wins (lowest for
// Golf). Count-Up races have no rounds: first to the target wins. A Shanghai wins outright.

export type RoundPlayer = { score: number; last: number };
export type VisitResult = { player: RoundPlayer; flash?: string; instantWin?: string };
export type RoundGame = {
  key: string;
  rounds: number;          // 0 = a race to `target`
  target?: number;
  lowWins?: boolean;
  start: number;
  unit: string;
  labels: string[];        // one per round (empty for races)
  /** Segments to light up on the board this round. */
  aim: (round: number) => number[];
  /** What a single dart is worth this round, for the live visit counter. */
  dartValue: (d: Dart, round: number) => number;
  /** A cut-down pad of just the round's target (undefined = the full board). */
  pad?: (round: number) => { targets: number[]; labels?: string[]; mults?: (1 | 2 | undefined)[]; hi?: number[] } | undefined;
  /** Short labels for the round chips. */
  chips?: string[];
  /** Golf: hitting the hole ends the visit early. */
  endsVisit?: (d: Dart, round: number) => boolean;
  visit: (p: RoundPlayer, darts: Dart[], round: number) => VisitResult;
  note: (round: number, p: RoundPlayer) => string;
};

const bullseye = (d: Dart) => d.segment === 25 && d.value === 50;
const nums = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

type HalveT = number | "D" | "T" | "Bull" | "Bull25" | "Bull50";
const HALVE: Record<string, { t: HalveT[]; l: string[] }> = {
  halve_it: { t: [20, 16, "D", 17, "Bull", 18, 19, "T"], l: ["20", "16", "Any Double", "17", "Bull", "18", "19", "Any Treble"] },
  bermuda_triangle: { t: [12, 13, 14, "D", 15, 16, 17, "T", 18, 19, 20, "Bull25", "Bull50"],
    l: ["12", "13", "14", "Any Double", "15", "16", "17", "Any Treble", "18", "19", "20", "25 (either bull)", "Bullseye"] },
};
function halveHit(t: HalveT, d: Dart): boolean {
  if (t === "D") return d.multiplier === 2;
  if (t === "T") return d.multiplier === 3;
  if (t === "Bull" || t === "Bull25") return d.segment === 25;
  if (t === "Bull50") return bullseye(d);
  return d.segment === t;
}
const halveAim = (t: HalveT): number[] => (typeof t === "number" ? [t] : t === "D" || t === "T" ? [] : [25]);

export const GROUP_ROUND_KEYS = [
  "halve_it", "bermuda_triangle", "bobs_27",
  "shanghai", "shanghai_20", "shanghai_sudden_death",
  "count_up", "no_black", "high_score", "high_score_9", "accumulator", "bull_rush",
  "golf_darts", "golf_darts_18", "baseball",
];

export function roundGameFor(key: string, engine: string, cfg: Record<string, unknown> = {}): RoundGame | null {
  if (HALVE[key]) {
    const { t, l } = HALVE[key];
    const value = (d: Dart, r: number) => (halveHit(t[r], d) ? (t[r] === "Bull25" ? 25 : d.value) : 0);
    return {
      key, rounds: t.length, start: 0, unit: "pts", labels: l, aim: r => halveAim(t[r]), dartValue: value,
      chips: l.map(x => x.replace("Any Double", "D").replace("Any Treble", "T").replace("25 (either bull)", "25").replace("Bullseye", "50")),
      pad: r => {
        const x = t[r];
        if (typeof x === "number") return { targets: [x] };
        if (x === "Bull") return { targets: [25] };
        if (x === "Bull25" || x === "Bull50") return { targets: [25, 25], labels: ["25", "Bullseye"], mults: [1, 2], hi: x === "Bull25" ? [0, 1] : [1] };
        return undefined;
      },
      visit: (p, darts, r) => {
        const hit = darts.some(d => halveHit(t[r], d));
        const add = darts.reduce((s, d) => s + value(d, r), 0);
        if (hit) return { player: { ...p, score: p.score + add, last: add } };
        const half = Math.floor(p.score / 2);
        return { player: { ...p, score: half, last: 0 }, flash: `Missed ${l[r]} — halved to ${half}` };
      },
      note: r => `Hit ${l[r]} or your score is halved`,
    };
  }
  if (key === "bobs_27") {
    const hit = (d: Dart, r: number) => d.segment === r + 1 && d.multiplier === 2;
    return {
      key, rounds: 20, start: 27, unit: "pts", labels: nums(20).map(n => `D${n}`), aim: r => [r + 1], pad: r => ({ targets: [r + 1] }),
      dartValue: (d, r) => (hit(d, r) ? (r + 1) * 2 : 0),
      visit: (p, darts, r) => {
        const n = darts.filter(d => hit(d, r)).length;
        if (n) return { player: { ...p, score: p.score + n * (r + 1) * 2, last: n * (r + 1) * 2 } };
        const score = p.score - (r + 1) * 2;
        return { player: { ...p, score, last: -(r + 1) * 2 }, flash: `Missed D${r + 1} — minus ${(r + 1) * 2}` };
      },
      note: r => `Each D${r + 1} scores ${(r + 1) * 2} · miss all three and lose ${(r + 1) * 2}`,
    };
  }
  if (engine === "Sequence" && key.startsWith("shanghai")) {
    const rounds = Number(cfg.rounds ?? (key === "shanghai_20" ? 20 : 7));
    return {
      key, rounds, start: 0, unit: "pts", labels: nums(rounds).map(String), aim: r => [r + 1], pad: r => ({ targets: [r + 1] }),
      dartValue: (d, r) => (d.segment === r + 1 ? d.value : 0),
      visit: (p, darts, r) => {
        const on = darts.filter(d => d.segment === r + 1);
        const add = on.reduce((s, d) => s + d.value, 0);
        const ms = new Set(on.map(d => d.multiplier));
        const player = { ...p, score: p.score + add, last: add };
        return ms.has(1) && ms.has(2) && ms.has(3) ? { player, instantWin: `SHANGHAI on ${r + 1}!` } : { player };
      },
      note: r => `Score on ${r + 1} · single, double and treble in one visit wins outright`,
    };
  }
  if (engine === "CountUp") {
    const target = Number(cfg.target ?? 501), rounds = Number(cfg.rounds ?? 0);
    const bulls = !!cfg.bullsOnly, acc = !!cfg.accumulate, noBlack = !!cfg.noOuterBull;
    const value = (d: Dart) => (bulls ? (d.segment === 25 ? 1 : 0) : noBlack && d.segment === 25 && d.multiplier === 1 ? 0 : d.value);
    return {
      key, rounds, target: rounds ? undefined : target, start: 0, unit: bulls ? "bulls" : "pts",
      labels: nums(rounds).map(n => `Round ${n}`), aim: () => (bulls ? [25] : []), dartValue: d => value(d),
      visit: (p, darts) => {
        const v = darts.reduce((s, d) => s + value(d), 0);
        if (acc && v <= p.last) {
          const half = Math.floor(p.score / 2);
          return { player: { score: half, last: v }, flash: `Only ${v} — halved to ${half}` };
        }
        return { player: { score: p.score + v, last: v } };
      },
      note: (_r, p) => acc ? (p.score === 0 && p.last === 0 ? "First visit — no target yet" : `Beat ${p.last} or it's halved`)
        : bulls ? `Bulls only · first to ${target}` : noBlack ? "Outer bull scores nothing" : rounds ? "Score as much as you can" : `First to ${target}`,
    };
  }
  if (key === "golf_darts" || key === "golf_darts_18") {
    const holes = Number(cfg.holes ?? (key === "golf_darts_18" ? 18 : 9));
    return {
      key, rounds: holes, start: 0, lowWins: true, unit: "strokes", labels: nums(holes).map(String), aim: r => [r + 1], pad: r => ({ targets: [r + 1] }),
      dartValue: () => 0, endsVisit: (d, r) => d.segment === r + 1,
      visit: (p, darts, r) => {
        const i = darts.findIndex(d => d.segment === r + 1);
        const strokes = i === -1 ? 4 : i + 1;
        return { player: { score: p.score + strokes, last: strokes } };
      },
      note: r => `Hit ${r + 1} · fewer darts is better, miss all three for a 4`,
    };
  }
  if (key === "baseball") {
    const innings = Number(cfg.innings ?? 9);
    const runs = (d: Dart, r: number) => (d.segment === r + 1 ? d.multiplier : 0);
    return {
      key, rounds: innings, start: 0, unit: "runs", labels: nums(innings).map(String), aim: r => [r + 1], pad: r => ({ targets: [r + 1] }), dartValue: runs,
      visit: (p, darts, r) => { const add = darts.reduce((s, d) => s + runs(d, r), 0); return { player: { ...p, score: p.score + add, last: add } }; },
      note: r => `Aim at ${r + 1} · S 1 · D 2 · T 3`,
    };
  }
  return null;
}

/** Who wins once everyone has thrown the last round. Ties go to the earliest thrower, as in the 2-player game. */
export function roundWinner(scores: number[], lowWins = false): number {
  let best = 0;
  scores.forEach((s, i) => { if (lowWins ? s < scores[best] : s > scores[best]) best = i; });
  return best;
}
