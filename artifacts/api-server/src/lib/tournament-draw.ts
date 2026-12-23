// Tournament draw and progression: pure rules, no database (see tournament-service.ts).
// Formats: straight knockout, or round-robin groups whose top finishers go into a knockout.
// Singles only. Results here never touch league matches, Elo or stats.
import { buildRoundRobinSchedule, buildSingleEliminationOpeningRound, type TournamentSeed } from "./tournament-scheduling.ts";

export type CompetitionFormat = "single_elimination" | "groups_then_knockout";
export type DrawSettings = {
  format: CompetitionFormat; groups?: number; qualifiersPerGroup?: number;
  /** Knockout only: pair players in the order given (1st v 2nd, 3rd v 4th…) instead of by seed. Byes go to the first players. */
  pairInOrder?: boolean;
};

/** A fixture in the plan. Knockout fixtures point at the fixture (and side) their winner goes to. */
export type PlannedFixture = {
  number: number;
  stage: "group" | "knockout";
  groupKey: string | null;
  round: number;
  sideA: string | null;
  sideB: string | null;
  next: { number: number; slot: "a" | "b" } | null;
  /** Knockout round 1 only: an entry with no opponent goes straight through. */
  byeWinner: string | null;
};

export type DrawPlan = {
  groups: { key: string; entryIds: string[] }[];
  fixtures: PlannedFixture[];
  knockoutSize: number;
};

export const GROUP_KEYS = "ABCDEFGHIJKLMNOP".split("");

export function validateDrawSettings(entryCount: number, s: DrawSettings): string | null {
  if (entryCount < 2) return "A tournament needs at least two players";
  if (s.format === "single_elimination") return null;
  if (s.pairInOrder) return "Your own pairings work for a straight knockout only";
  const g = s.groups ?? 0, q = s.qualifiersPerGroup ?? 0;
  if (!Number.isInteger(g) || g < 1 || g > GROUP_KEYS.length) return "Choose between 1 and 16 groups";
  if (!Number.isInteger(q) || q < 1) return "At least one player must go through from each group";
  if (entryCount < g * 2) return `${g} groups need at least ${g * 2} players`;
  const smallest = Math.floor(entryCount / g);
  if (q >= smallest) return `With ${entryCount} players in ${g} groups, the smallest group has ${smallest}, so fewer than ${smallest} can go through from each`;
  if (g * q < 2) return "At least two players must reach the knockout";
  return null;
}

/** Seeds in order (unseeded last, by the given order) then snake into groups: A B C C B A A B C … */
export function snakeGroups(entries: readonly TournamentSeed[], groups: number): { key: string; entryIds: string[] }[] {
  const ordered = orderBySeed(entries);
  const out = Array.from({ length: groups }, (_, i) => ({ key: GROUP_KEYS[i], entryIds: [] as string[] }));
  ordered.forEach((e, i) => {
    const lap = Math.floor(i / groups), pos = i % groups;
    out[lap % 2 === 0 ? pos : groups - 1 - pos].entryIds.push(e.id);
  });
  return out;
}

export const orderBySeed = (entries: readonly TournamentSeed[]) =>
  entries.map((e, i) => ({ e, i })).sort((a, b) => (a.e.seed ?? Infinity) - (b.e.seed ?? Infinity) || a.i - b.i).map(x => x.e);

const nextPow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(2, n)));

/**
 * The knockout skeleton: `size` slots (a power of two), fixtures numbered round by round from
 * `firstNumber`. Each fixture's winner goes to fixture floor(i/2) of the next round, side a for
 * even i, side b for odd.
 */
function knockoutSkeleton(size: number, firstNumber: number): PlannedFixture[] {
  const fixtures: PlannedFixture[] = [];
  const rounds = Math.log2(size);
  let number = firstNumber;
  const startOfRound: number[] = [];
  for (let r = 1; r <= rounds; r++) {
    startOfRound[r] = number;
    const count = size / 2 ** r;
    for (let i = 0; i < count; i++) {
      fixtures.push({ number: number++, stage: "knockout", groupKey: null, round: r, sideA: null, sideB: null, next: null, byeWinner: null });
    }
  }
  for (const f of fixtures) {
    if (f.round === rounds) continue;
    const i = f.number - startOfRound[f.round];
    f.next = { number: startOfRound[f.round + 1] + Math.floor(i / 2), slot: i % 2 === 0 ? "a" : "b" };
  }
  return fixtures;
}

export function planDraw(entries: readonly TournamentSeed[], s: DrawSettings): DrawPlan {
  const problem = validateDrawSettings(entries.length, s);
  if (problem) throw new Error(problem);
  if (s.format === "single_elimination") {
    const opening = s.pairInOrder ? pairedOpeningRound(entries) : buildSingleEliminationOpeningRound(entries);
    const size = nextPow2(entries.length);
    const fixtures = knockoutSkeleton(size, 1);
    opening.forEach((o, i) => { Object.assign(fixtures[i], { sideA: o.sideA, sideB: o.sideB, byeWinner: o.byeWinner }); });
    return { groups: [], fixtures, knockoutSize: size };
  }
  const groups = snakeGroups(entries, s.groups!);
  const fixtures: PlannedFixture[] = [];
  let number = 1;
  for (const g of groups) {
    const seeds = g.entryIds.map((id, i) => ({ id, seed: i + 1 }));
    for (const round of buildRoundRobinSchedule(seeds)) for (const p of round) {
      fixtures.push({ number: number++, stage: "group", groupKey: g.key, round: p.round, sideA: p.sideA, sideB: p.sideB, next: null, byeWinner: null });
    }
  }
  const qualifiers = s.groups! * s.qualifiersPerGroup!;
  const size = nextPow2(qualifiers);
  fixtures.push(...knockoutSkeleton(size, number));
  return { groups, fixtures, knockoutSize: size };
}

/**
 * The admin's own pairings: players in the order given, 1st v 2nd, 3rd v 4th and so on. When the
 * numbers don't fill the bracket, the first players listed get the byes.
 */
export function pairedOpeningRound(entries: readonly TournamentSeed[]): { sideA: string | null; sideB: string | null; byeWinner: string | null }[] {
  const size = nextPow2(entries.length), byes = size - entries.length;
  const out: { sideA: string | null; sideB: string | null; byeWinner: string | null }[] = [];
  let k = 0;
  for (let i = 0; i < size / 2; i++) {
    if (i < byes) { const a = entries[k++].id; out.push({ sideA: a, sideB: null, byeWinner: a }); }
    else { out.push({ sideA: entries[k++].id, sideB: entries[k++].id, byeWinner: null }); }
  }
  return out;
}

/** Most nights won; level after every night is played means a deciding leg. */
export type NightResult = { kind: "night" | "decider"; winner: "a" | "b" };
export function tieState(nights: number, played: readonly NightResult[]) {
  const n = played.filter(p => p.kind === "night");
  const a = n.filter(p => p.winner === "a").length, b = n.length - a;
  const decider = played.find(p => p.kind === "decider") ?? null;
  const allPlayed = n.length >= nights;
  // Decided as soon as one side has won more than half the nights: nobody can catch them (23 Dec 2026).
  const clinched: "a" | "b" | null = a > nights / 2 ? "a" : b > nights / 2 ? "b" : null;
  const winner: "a" | "b" | null = clinched ?? (!allPlayed ? null : a !== b ? (a > b ? "a" : "b") : decider ? decider.winner : null);
  // Nights left after it's decided can still be played for the stats ("dead rubber"); they can't change the winner.
  const deadRubber = !!winner && !allPlayed && !decider;
  const next: "night" | "decider" | null = deadRubber ? "night" : winner ? null : allPlayed ? "decider" : "night";
  return { nightsA: a, nightsB: b, played: n.length, winner, next, nextNight: n.length + 1, deadRubber };
}

export type GroupResult = { sideA: string; sideB: string; winner: string | null; legsA: number | null; legsB: number | null };
export type StandingRow = { entryId: string; played: number; won: number; lost: number; legsFor: number; legsAgainst: number; points: number };

/**
 * Group table: 2 points a win. Ties: leg difference, then legs won, then the result between the
 * tied players (when exactly two are level), then seed order (the order entryIds are given in).
 */
export function groupStandings(entryIds: readonly string[], results: readonly GroupResult[]): StandingRow[] {
  const rows = new Map(entryIds.map(id => [id, { entryId: id, played: 0, won: 0, lost: 0, legsFor: 0, legsAgainst: 0, points: 0 }]));
  for (const r of results) {
    if (!r.winner) continue;
    const a = rows.get(r.sideA), b = rows.get(r.sideB);
    if (!a || !b) continue;
    a.played++; b.played++;
    const aWon = r.winner === r.sideA;
    (aWon ? a : b).won++; (aWon ? b : a).lost++;
    (aWon ? a : b).points += 2;
    if (r.legsA != null && r.legsB != null) { a.legsFor += r.legsA; a.legsAgainst += r.legsB; b.legsFor += r.legsB; b.legsAgainst += r.legsA; }
  }
  const order = new Map(entryIds.map((id, i) => [id, i]));
  const beat = (x: string, y: string) => results.some(r => r.winner === x && ((r.sideA === x && r.sideB === y) || (r.sideA === y && r.sideB === x)));
  return [...rows.values()].sort((x, y) => {
    const d = y.points - x.points || (y.legsFor - y.legsAgainst) - (x.legsFor - x.legsAgainst) || y.legsFor - x.legsFor;
    if (d) return d;
    if (beat(x.entryId, y.entryId)) return -1;
    if (beat(y.entryId, x.entryId)) return 1;
    return order.get(x.entryId)! - order.get(y.entryId)!;
  });
}

/**
 * Knockout seeding from finished groups: all group winners first (group A, B, …), then all
 * runners-up, and so on. Standard seeding then keeps players from the same group apart in the
 * first knockout round whenever the bracket allows it.
 */
export function knockoutQualifiers(tables: { key: string; standings: StandingRow[] }[], qualifiersPerGroup: number): TournamentSeed[] {
  const out: TournamentSeed[] = [];
  for (let place = 0; place < qualifiersPerGroup; place++) for (const t of tables) {
    const row = t.standings[place];
    if (row) out.push({ id: row.entryId, seed: out.length + 1 });
  }
  return out;
}

export function knockoutRoundName(round: number, totalRounds: number): string {
  const left = totalRounds - round;
  if (left === 0) return "Final";
  if (left === 1) return "Semi-finals";
  if (left === 2) return "Quarter-finals";
  return `Last ${2 ** (left + 1)}`;
}
