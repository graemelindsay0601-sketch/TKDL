// Hidden skill ranking. Never shown in the app; used in the background (e.g. to share out unpicked
// Showdown players fairly). Elo alone is order-dependent and swings on a lucky night, so this blends:
//   1. Head-to-head strength: a Bradley–Terry fit over every result in the last year, recent games
//      counting more (90-day half-life). Beating strong players counts more than beating weak ones,
//      and the order games happened in doesn't matter.
//   2. Darts skill: the Player Card overall ratings (scoring, finishing, pace, consistency…).
// A player with only a few games is pulled towards the middle until there's enough to go on.
// Pure (no database) so it can be unit tested.

export type SkillResult = { winnerId: number; loserId: number; daysAgo: number };
export type SkillInput = { playerIds: number[]; results: SkillResult[]; cardOverall?: Map<number, number | null> };
export type SkillRow = { playerId: number; score: number; games: number };

const HALF_LIFE_DAYS = 90;
const MAX_DAYS = 365;
/** Weighted games before we fully trust a player's results. */
const TRUST_GAMES = 8;
/** Share of the score from head-to-head results (the rest from Player Card ratings). */
const RESULT_SHARE = 0.6;

const weightOf = (daysAgo: number) => (daysAgo > MAX_DAYS ? 0 : Math.pow(0.5, Math.max(0, daysAgo) / HALF_LIFE_DAYS));

/** Bradley–Terry strengths (log scale, mean 0). Each player also gets one virtual win and loss against
 *  an average player, which keeps unbeaten / winless players finite and shrinks small samples. */
export function bradleyTerry(playerIds: number[], results: SkillResult[]): { strength: Map<number, number>; games: Map<number, number> } {
  const ids = [...new Set(playerIds)];
  const idx = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const wins = new Array(n).fill(1); // virtual win
  const games = new Array(n).fill(0);
  const pair = new Map<string, number>(); // weighted games between i<j
  for (const r of results) {
    const w = weightOf(r.daysAgo);
    const a = idx.get(r.winnerId), b = idx.get(r.loserId);
    if (!w || a == null || b == null || a === b) continue;
    wins[a] += w; games[a] += w; games[b] += w;
    const k = a < b ? `${a}:${b}` : `${b}:${a}`;
    pair.set(k, (pair.get(k) ?? 0) + w);
  }
  let p = new Array(n).fill(1);
  for (let it = 0; it < 200; it++) {
    const denom = new Array(n).fill(0);
    for (let i = 0; i < n; i++) denom[i] += 2 / (p[i] + 1); // virtual win + loss vs strength 1
    for (const [k, w] of pair) {
      const [i, j] = k.split(":").map(Number);
      const d = w / (p[i] + p[j]);
      denom[i] += d; denom[j] += d;
    }
    const next = p.map((_, i) => wins[i] / denom[i]);
    const g = Math.exp(next.reduce((s, v) => s + Math.log(v), 0) / Math.max(1, n));
    const norm = next.map(v => v / g);
    const moved = norm.reduce((m, v, i) => Math.max(m, Math.abs(Math.log(v) - Math.log(p[i]))), 0);
    p = norm;
    if (moved < 1e-7) break;
  }
  return { strength: new Map(ids.map((id, i) => [id, Math.log(p[i])])), games: new Map(ids.map((id, i) => [id, games[i]])) };
}

const zScores = (vals: Map<number, number>) => {
  const v = [...vals.values()];
  if (!v.length) return new Map<number, number>();
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) || 1;
  return new Map([...vals].map(([k, x]) => [k, (x - mean) / sd]));
};

/** Hidden skill score for each player, 0–100 (50 = league average), strongest first. */
export function skillRanks(input: SkillInput): SkillRow[] {
  const { strength, games } = bradleyTerry(input.playerIds, input.results);
  const bt = zScores(strength);
  const cards = new Map<number, number>();
  for (const id of input.playerIds) { const c = input.cardOverall?.get(id); if (c != null) cards.set(id, c); }
  const cz = zScores(cards);
  return input.playerIds.map(id => {
    const g = games.get(id) ?? 0;
    const trust = g / (g + TRUST_GAMES);
    const res = (bt.get(id) ?? 0) * trust;
    const card = cz.get(id);
    const z = card == null ? res : RESULT_SHARE * res + (1 - RESULT_SHARE) * card * Math.max(trust, 0.5);
    return { playerId: id, score: Math.round(Math.max(0, Math.min(100, 50 + z * 15)) * 10) / 10, games: Math.round(g * 10) / 10 };
  }).sort((a, b) => b.score - a.score);
}

/**
 * Share players between two teams so the teams end up as even as possible: equal numbers (or one
 * apart) and the closest total skill. Players already on a team stay put. Tries every split for
 * up to 16 players to share out, then falls back to strongest-first into the weaker team.
 */
export function balanceTeams(a: number[], b: number[], pool: number[], skill: Map<number, number>): { a: number[]; b: number[] } {
  const s = (id: number) => skill.get(id) ?? 50;
  const sum = (xs: number[]) => xs.reduce((t, id) => t + s(id), 0);
  const total = a.length + b.length + pool.length;
  const sizesOk = (na: number) => Math.abs(na - (total - na)) <= 1;
  const sorted = [...pool].sort((x, y) => s(y) - s(x));
  if (sorted.length <= 16) {
    let best: { mask: number; diff: number; sizeGap: number } | null = null;
    for (let mask = 0; mask < 1 << sorted.length; mask++) {
      let na = a.length, sa = sum(a), sb = sum(b);
      for (let i = 0; i < sorted.length; i++) if (mask & (1 << i)) { na++; sa += s(sorted[i]); } else sb += s(sorted[i]);
      // When the picks already left the sizes uneven, even numbers come first, then skill.
      const sizeGap = sizesOk(na) ? 0 : Math.abs(na - (total - na));
      const diff = Math.abs(sa - sb);
      if (!best || sizeGap < best.sizeGap || (sizeGap === best.sizeGap && diff < best.diff - 1e-9)) best = { mask, diff, sizeGap };
    }
    const m = best?.mask ?? 0;
    return { a: [...a, ...sorted.filter((_, i) => m & (1 << i))], b: [...b, ...sorted.filter((_, i) => !(m & (1 << i)))] };
  }
  const ra = [...a], rb = [...b];
  for (const id of sorted) {
    const toA = ra.length < rb.length || (ra.length === rb.length && sum(ra) <= sum(rb));
    (toA ? ra : rb).push(id);
  }
  return { a: ra, b: rb };
}

/** Snake order: pick 1 to the first-pick captain, then two each (A, B, B, A, A, B, B…). */
export function snakeTeam(pickNo: number, first: "a" | "b"): "a" | "b" {
  const other = first === "a" ? "b" : "a";
  if (pickNo <= 1) return first;
  return Math.floor(pickNo / 2) % 2 === 1 ? other : first;
}

/**
 * Showdown teams drawn automatically (Graeme, 20 Dec 2026): two teams as even as the hidden skill
 * ranking allows, but random, and as different from last month's teams as possible.
 *
 * 1. Every split into two equal-sized teams (one apart when the numbers are odd) is scored on its
 *    skill gap (up to 20 players every split is tried; above that, 40,000 random splits).
 * 2. Only splits within a small margin of the fairest are kept, so the teams stay even.
 * 3. Of those, the half that keeps the fewest of last month's team-mates together is kept.
 * 4. One is picked at random. `avoid` (the split just shown) is skipped when there's any other choice,
 *    so a reroll always changes something.
 */
export function drawFairTeams(
  pool: number[], skill: Map<number, number>,
  opts: { lastMonth?: { a: number[]; b: number[] } | null; avoid?: { a: number[]; b: number[] } | null; random?: () => number } = {},
): { a: number[]; b: number[] } {
  const rnd = opts.random ?? Math.random;
  const ids = [...new Set(pool)];
  if (ids.length < 2) return { a: ids, b: [] };
  const s = (id: number) => skill.get(id) ?? 50;
  const n = ids.length, half = Math.floor(n / 2);
  const total = ids.reduce((t, id) => t + s(id), 0);

  // Pairs who were team-mates last month.
  const lastTeam = new Map<number, "a" | "b">();
  for (const id of opts.lastMonth?.a ?? []) lastTeam.set(id, "a");
  for (const id of opts.lastMonth?.b ?? []) lastTeam.set(id, "b");
  const key = (inA: boolean[]) => inA.map(x => (x ? 1 : 0)).join("");
  const avoidSet = opts.avoid ? new Set(opts.avoid.a) : null;
  const sameAsAvoid = (inA: boolean[]) => !!avoidSet && ids.every((id, i) => inA[i] === avoidSet.has(id)) ||
    !!avoidSet && ids.every((id, i) => !inA[i] === avoidSet.has(id));

  type Cand = { inA: boolean[]; gap: number; kept: number };
  const cands: Cand[] = [];
  const seen = new Set<string>();
  const consider = (inA: boolean[]) => {
    const k = key(inA); if (seen.has(k)) return; seen.add(k);
    let sa = 0, kept = 0;
    for (let i = 0; i < n; i++) if (inA[i]) sa += s(ids[i]);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const li = lastTeam.get(ids[i]), lj = lastTeam.get(ids[j]);
      if (li && li === lj && inA[i] === inA[j]) kept++;
    }
    cands.push({ inA, gap: Math.abs(sa - (total - sa)), kept });
  };
  const sizeOk = (k: number) => k === half || k === n - half;
  if (n <= 20) {
    // Player 0 always in team A: each split counted once, not twice as mirror images.
    for (let mask = 0; mask < 1 << (n - 1); mask++) {
      const inA = [true];
      let k = 1;
      for (let i = 1; i < n; i++) { const b = !!(mask & (1 << (i - 1))); inA.push(b); if (b) k++; }
      if (sizeOk(k)) consider(inA);
    }
  } else {
    for (let t = 0; t < 40000; t++) {
      const order = ids.map((_, i) => i).sort(() => rnd() - 0.5);
      const inA = new Array(n).fill(false);
      for (let i = 0; i < half; i++) inA[order[i]] = true;
      if (!inA[0]) for (let i = 0; i < n; i++) inA[i] = !inA[i];
      consider(inA);
    }
  }
  const best = Math.min(...cands.map(c => c.gap));
  const margin = Math.max(1, total * 0.03);
  let fair = cands.filter(c => c.gap <= best + margin);
  // Keep the half that breaks up last month's team-mates the most: mixed up, but still plenty of
  // different splits to choose from (keeping only the very fewest made the same core always land together).
  const keptSorted = fair.map(c => c.kept).sort((x, y) => x - y);
  const median = keptSorted[Math.floor((keptSorted.length - 1) / 2)];
  fair = fair.filter(c => c.kept <= median);
  const fresh = fair.filter(c => !sameAsAvoid(c.inA));
  const pickFrom = fresh.length ? fresh : fair;
  const pick = pickFrom[Math.floor(rnd() * pickFrom.length)] ?? pickFrom[0];
  // Which side is "A" is random too.
  const flip = rnd() < 0.5;
  const a = ids.filter((_, i) => pick.inA[i] !== flip), b = ids.filter((_, i) => pick.inA[i] === flip);
  return { a, b };
}

/** How even two teams are on the hidden ranking, in plain words only (the numbers stay hidden). */
export function balanceWord(a: number[], b: number[], skill: Map<number, number>): string {
  const s = (xs: number[]) => xs.reduce((t, id) => t + (skill.get(id) ?? 50), 0);
  const sa = s(a), sb = s(b), tot = sa + sb || 1;
  const gap = Math.abs(sa - sb) / tot;
  return gap <= 0.02 ? "Very even" : gap <= 0.05 ? "Even" : "Slightly uneven (best possible with these players)";
}
