/**
 * The full story of an X01 league match (pure, unit-tested): the format picked before it started,
 * then every leg in order: which set it was in, who threw first, who won it, every visit (score and
 * what was left) and the finishing dart. Sides are "W" (the match winner) and "L" (the loser).
 *
 * From now on the scorer sends this with the match (fromScorerLog). Older live-scored matches never
 * saved it, so rebuildLegs() replays both players' saved darts as the match must have gone: legs
 * alternate who throws first, a visit is three darts unless it busts or checks out, a leg ends at a
 * checkout on a double. It tries both possible first throwers and only answers when the result is
 * unambiguous and the recorded winner won the most legs. Sets can't be recovered for old matches.
 */

export type Side = "W" | "L";
export type MatchFormat = { unit: "legs"; bestOf: number } | { unit: "sets"; bestOfSets: number; bestOfLegsPerSet: number };
export type LegVisit = { by: Side; score: number; left: number; n: number; bust?: boolean };
export type LegStory = {
  set: number | null; leg: number; starter: Side | null; winner: Side; visits: LegVisit[]; finish: string | null;
  /** false when only the leg winner's visits are known (an older match where who threw first is unclear). */
  loserVisits?: false;
};
export type MatchLog = { format: MatchFormat | null; legs: LegStory[]; source: "scorer" | "rebuilt" };

export type LogDart = { seg: number; mult: number; val: number; typed?: boolean };

const other = (s: Side): Side => (s === "W" ? "L" : "W");
const label = (d: LogDart) => d.seg === 25 ? (d.mult === 2 ? "Bull" : "25") : `${d.mult === 3 ? "T" : d.mult === 2 ? "D" : ""}${d.seg}`;

// ── Summaries the rest of the app uses ───────────────────────────────────────

/** Darts a side threw in one leg. */
export const legDartsFor = (leg: LegStory, side: Side) => leg.visits.filter(v => v.by === side).reduce((n, v) => n + v.n, 0);

/** Darts in each leg a side won (for Pace / Consistency). */
export const wonLegDarts = (log: MatchLog, side: Side) => log.legs.filter(l => l.winner === side).map(l => legDartsFor(l, side));

/** Legs and (in set play) sets won by each side. */
export function score(log: MatchLog): { legs: Record<Side, number>; sets: Record<Side, number> | null } {
  const legs = { W: 0, L: 0 };
  for (const l of log.legs) legs[l.winner]++;
  if (log.format?.unit !== "sets" || log.legs.some(l => l.set == null)) return { legs, sets: null };
  const sets = { W: 0, L: 0 };
  const bySet = new Map<number, Record<Side, number>>();
  for (const l of log.legs) { const s = bySet.get(l.set!) ?? { W: 0, L: 0 }; s[l.winner]++; bySet.set(l.set!, s); }
  for (const s of bySet.values()) { if (s.W !== s.L) sets[s.W > s.L ? "W" : "L"]++; }
  return { legs, sets };
}

// ── From the scorer ──────────────────────────────────────────────────────────

/** The match length picked before the match started. */
export function validFormat(x: unknown): MatchFormat | null {
  const o = x as Record<string, unknown> | null;
  const odd = (n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 25 && (n as number) % 2 === 1;
  if (o?.unit === "legs" && odd(o.bestOf)) return { unit: "legs", bestOf: o.bestOf as number };
  if (o?.unit === "sets" && odd(o.bestOfSets) && odd(o.bestOfLegsPerSet)) return { unit: "sets", bestOfSets: o.bestOfSets as number, bestOfLegsPerSet: o.bestOfLegsPerSet as number };
  return null;
}

type ScorerLeg = { winner: 0 | 1; start?: [number, number]; visits: { p: 0 | 1; score: number; left: number; darts: unknown[] }[]; set?: number; legInSet?: number; starter?: 0 | 1; finish?: string };

/**
 * Check and convert the scorer's leg log (players 0/1) into a MatchLog (sides W/L). Returns null if
 * anything doesn't add up, or if the legs don't make the recorded winner the winner of the format.
 */
export function fromScorerLog(raw: unknown, winnerIdx: 0 | 1, formatRaw: unknown, start: number): MatchLog | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > 60) return null;
  const side = (p: unknown): Side | null => (p === winnerIdx ? "W" : p === 0 || p === 1 ? "L" : null);
  const format = validFormat(formatRaw);
  const legs: LegStory[] = [];
  for (let i = 0; i < raw.length; i++) {
    const l = raw[i] as ScorerLeg;
    const winner = side(l?.winner);
    if (!winner || !Array.isArray(l.visits) || !l.visits.length || l.visits.length > 120) return null;
    // Each leg's starting scores (a handicap start differs from the game's), else the game's.
    const st = (p: 0 | 1) => (Array.isArray(l.start) && Number.isInteger(l.start[p]) && l.start[p] > 1 && l.start[p] <= 1001 ? l.start[p] : start);
    const left: Record<Side, number> = { W: st(winnerIdx), L: st((1 - winnerIdx) as 0 | 1) };
    const visits: LegVisit[] = [];
    for (const v of l.visits) {
      const by = side(v?.p); const sc = Number(v?.score), lf = Number(v?.left), n = Array.isArray(v?.darts) ? v.darts.length : 0;
      if (!by || !Number.isInteger(sc) || sc < 0 || sc > 180 || !Number.isInteger(lf) || lf < 0 || n > 3) return null;
      if (left[by] - sc !== lf) return null; // the running scores must add up
      left[by] = lf;
      visits.push({ by, score: sc, left: lf, n: n || 3 });
    }
    if (left[winner] !== 0 || left[other(winner)] === 0) return null; // the winner checked out, the other didn't
    const set = format?.unit === "sets" ? (Number.isInteger(l.set) && l.set! > 0 ? l.set! : null) : null;
    const leg = Number.isInteger(l.legInSet) && l.legInSet! > 0 ? l.legInSet! : i + 1;
    const starter = l.starter === 0 || l.starter === 1 ? side(l.starter) : null;
    const finish = typeof l.finish === "string" && /^(D\d{1,2}|Bull|T?\d{1,2}|25)$/.test(l.finish) ? l.finish : null;
    legs.push({ set, leg, starter, winner, visits, finish });
  }
  const log: MatchLog = { format, legs, source: "scorer" };
  return winsFormat(log) ? log : null;
}

/** The recorded winner won the match as the format says (or at least won more legs, if unknown). */
function winsFormat(log: MatchLog): boolean {
  const s = score(log);
  const f = log.format;
  if (f?.unit === "legs") return s.legs.W === Math.ceil(f.bestOf / 2) && s.legs.L < s.legs.W;
  if (f?.unit === "sets") return !!s.sets && s.sets.W === Math.ceil(f.bestOfSets / 2) && s.sets.L < s.sets.W;
  return s.legs.W > s.legs.L;
}

// ── Rebuilt from saved darts (older matches) ─────────────────────────────────

/** sets: first to this many legs wins a set, and the first throw of each set alternates (null = plain legs). */
function simulate(logs: Record<Side, LogDart[]>, start: number, firstThrower: Side, sets: number | null = null): LegStory[] | null {
  let set = 1, inSet: Record<Side, number> = { W: 0, L: 0 };
  const ptr: Record<Side, number> = { W: 0, L: 0 };
  const legs: LegStory[] = [];
  let starter = firstThrower;
  for (let guard = 0; guard < 99; guard++) {
    if (ptr.W >= logs.W.length && ptr.L >= logs.L.length) break;
    const rem: Record<Side, number> = { W: start, L: start };
    const visits: LegVisit[] = [];
    let turn = starter, winner: Side | null = null, finish: string | null = null;
    while (!winner) {
      if (ptr[turn] >= logs[turn].length) return null; // ran out of darts mid-leg: not how the match went
      const before = rem[turn]; let n = 0, bust = false;
      for (let k = 0; k < 3 && ptr[turn] < logs[turn].length; k++) {
        const d = logs[turn][ptr[turn]++]; n++;
        const after = rem[turn] - d.val;
        if (after < 0 || after === 1 || (after === 0 && d.mult !== 2 && !d.typed)) { bust = true; rem[turn] = before; break; }
        rem[turn] = after;
        if (after === 0) { winner = turn; finish = d.typed ? null : label(d); break; }
      }
      visits.push({ by: turn, score: before - rem[turn], left: rem[turn], n, ...(bust ? { bust: true } : {}) });
      if (!winner) turn = other(turn);
    }
    if (sets === null) { legs.push({ set: null, leg: legs.length + 1, starter, winner, visits, finish }); starter = other(starter); continue; }
    legs.push({ set, leg: inSet.W + inSet.L + 1, starter, winner, visits, finish });
    inSet[winner]++;
    if (inSet[winner] >= sets) { set++; inSet = { W: 0, L: 0 }; starter = set % 2 === 1 ? firstThrower : other(firstThrower); }
    else starter = other(starter);
  }
  if (ptr.W !== logs.W.length || ptr.L !== logs.L.length) return null;
  return legs;
}

/** Rebuild an older match's legs from each player's darts, in throw order. Sets can't be recovered.
 *  typed: also accept visits typed as a total (their scores are real; only the single darts are made up, so no finishing dart). */
export function rebuildLegs(winnerDarts: LogDart[], loserDarts: LogDart[], start: number, opts: { typed?: boolean } = {}): MatchLog | null {
  if (!winnerDarts.length || (!opts.typed && (winnerDarts.some(d => d.typed) || loserDarts.some(d => d.typed)))) return null;
  const wins = (legs: LegStory[]) => { const s = score({ format: null, legs, source: "rebuilt" }).legs; return s.W > s.L; };
  const results = (["W", "L"] as const).map(f => simulate({ W: winnerDarts, L: loserDarts }, start, f))
    .filter((legs): legs is LegStory[] => !!legs && wins(legs));
  if (!results.length) return null;
  // If both first throwers fit, only answer when each leg's winner and their darts come out the same
  // either way. Then who threw first, and the loser's visits, aren't known, so they're left out.
  const shape = (legs: LegStory[]) => JSON.stringify(legs.map(l => [l.winner, legDartsFor(l, l.winner), l.finish]));
  if (results.length === 2 && shape(results[0]) !== shape(results[1])) return null;
  const legs = results.length === 2
    ? results[0].map(l => ({ ...l, starter: null, visits: l.visits.filter(v => v.by === l.winner), loserVisits: false as const }))
    : results[0];
  return { format: null, legs, source: "rebuilt" };
}

/**
 * The same for a match played in sets, when its final sets score is known ("3–2 sets"). Tries every set length
 * and both first throwers, and answers only when one version fits every dart and the score.
 */
export function rebuildSets(winnerDarts: LogDart[], loserDarts: LogDart[], start: number, setsScore: [number, number], opts: { typed?: boolean } = {}): MatchLog | null {
  if (!winnerDarts.length || (!opts.typed && (winnerDarts.some(d => d.typed) || loserDarts.some(d => d.typed)))) return null;
  const fits: MatchLog[] = [];
  for (let firstTo = 1; firstTo <= 7; firstTo++) for (const first of ["W", "L"] as const) {
    const legs = simulate({ W: winnerDarts, L: loserDarts }, start, first, firstTo);
    if (!legs) continue;
    const log: MatchLog = { format: { unit: "sets", bestOfSets: setsScore[0] * 2 - 1, bestOfLegsPerSet: firstTo * 2 - 1 }, legs, source: "rebuilt" };
    const s = score(log).sets, last = legs.filter(l => l.set === legs[legs.length - 1].set && l.winner === "W").length;
    if (s && s.W === setsScore[0] && s.L === setsScore[1] && last === firstTo) fits.push(log);
  }
  return fits.length === 1 ? fits[0] : null;
}

/** The starting score for a match's game type, if it's an X01 double-out game. */
export function x01Start(gameType: string): number | null {
  const m = /^(301|501|701)(?:_double_out)?$/.exec(gameType);
  return m ? Number(m[1]) : null;
}
