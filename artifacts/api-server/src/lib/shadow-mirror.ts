/**
 * Mirror Season (pure, unit-tested): every unlocked Shadow plays a full round robin through the month,
 * a few results revealed each day. Before one of your Shadow's matches is revealed, you can step in
 * and play it yourself against the other Shadow; your result replaces your Shadow's.
 *
 * Shadow-v-Shadow results use the Shadow Cup's match simulation (best of three, seeded per fixture),
 * played when the fixture is revealed, with both Shadows as they are on that day.
 */
export const MIRROR_LEGS_TO_WIN = 2; // best of three
export const WIN_POINTS = 2;

/** Round robin by the circle method: every pair once, spread over rounds so nobody plays twice in a round. */
export function roundRobin(ids: number[]): [number, number][][] {
  const list: (number | null)[] = [...ids];
  if (list.length < 2) return [];
  if (list.length % 2) list.push(null);
  const n = list.length, rounds: [number, number][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const round: [number, number][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i], b = list[n - 1 - i];
      if (a != null && b != null) round.push(r % 2 ? [b, a] : [a, b]);
    }
    rounds.push(round);
    list.splice(1, 0, list.pop()!); // keep the first fixed, rotate the rest
  }
  return rounds;
}

/** When each round is revealed: spread evenly from `from` to `to` (exclusive), at least a minute apart. */
export function revealTimes(rounds: number, from: Date, to: Date): Date[] {
  const span = Math.max(to.getTime() - from.getTime(), rounds * 60000);
  return Array.from({ length: rounds }, (_, i) => new Date(from.getTime() + Math.round(((i + 1) * span) / (rounds + 1))));
}

export type MirrorResult = { a: number; b: number; legsA: number; legsB: number };
export type Standing = { playerId: number; played: number; won: number; lost: number; legsFor: number; legsAgainst: number; points: number };

export function standings(ids: number[], results: MirrorResult[]): Standing[] {
  const t = new Map<number, Standing>(ids.map(id => [id, { playerId: id, played: 0, won: 0, lost: 0, legsFor: 0, legsAgainst: 0, points: 0 }]));
  for (const r of results) {
    for (const [me, mine, theirs] of [[r.a, r.legsA, r.legsB], [r.b, r.legsB, r.legsA]] as const) {
      const s = t.get(me); if (!s) continue;
      s.played++; s.legsFor += mine; s.legsAgainst += theirs;
      if (mine > theirs) { s.won++; s.points += WIN_POINTS; } else s.lost++;
    }
  }
  return [...t.values()].sort((x, y) => y.points - x.points || (y.legsFor - y.legsAgainst) - (x.legsFor - x.legsAgainst) || y.legsFor - x.legsFor || x.playerId - y.playerId);
}

/** Is this a finished best-of-three score? */
export const validScore = (f: number, a: number) =>
  Number.isInteger(f) && Number.isInteger(a) && f >= 0 && a >= 0 && ((f === MIRROR_LEGS_TO_WIN && a < MIRROR_LEGS_TO_WIN) || (a === MIRROR_LEGS_TO_WIN && f < MIRROR_LEGS_TO_WIN));
