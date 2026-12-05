/**
 * Records from recorded legs (pure, unit-tested). Every leg stored in match_legs says who won it and every
 * visit, so a record is about one leg, never a whole match: "fewest darts in a leg of 501" and "highest
 * checkout" (the visit that won any leg, not just the last one).
 */
export type StoredVisit = { by: "W" | "L"; score: number; left: number; n: number; bust?: boolean };
export type StoredLeg = { winner: "W" | "L"; visits: StoredVisit[] };
export type LegFact = { matchId: number; playerId: number; opponentId: number; start: number; darts: number; checkout: number | null; at: string; leg: number };

/** One fact per leg won: who won it, from what start, in how many darts, and the visit that finished it. */
export function legFacts(m: { matchId: number; winnerId: number; loserId: number; at: string }, legs: StoredLeg[]): LegFact[] {
  const out: LegFact[] = [];
  legs.forEach((leg, i) => {
    const first = leg.visits[0];
    if (!first) return;
    // A bust is stored as scoring 0 with the score unchanged, so score + left is the start either way.
    const start = first.score + first.left;
    const mine = leg.visits.filter(v => v.by === leg.winner);
    const last = mine.at(-1);
    if (!last || last.left !== 0) return; // only legs that were actually finished
    const playerId = leg.winner === "W" ? m.winnerId : m.loserId, opponentId = leg.winner === "W" ? m.loserId : m.winnerId;
    const checkout = last.score >= 2 && last.score <= 170 ? last.score : null;
    out.push({ matchId: m.matchId, playerId, opponentId, start, darts: mine.reduce((n, v) => n + v.n, 0), checkout, at: m.at, leg: i + 1 });
  });
  return out;
}

/** Fewest darts is only fair from 501 or 301; anything below the perfect leg is a recording error and is ignored. */
export const PERFECT_DARTS: Record<number, number> = { 501: 9, 301: 6 };
export const fairLeg = (f: LegFact) => PERFECT_DARTS[f.start] != null && f.darts >= PERFECT_DARTS[f.start];

/** Best of a list: lowest darts (ties go to the earlier leg), or highest checkout (ties go earlier too). */
export function fastest<T extends LegFact>(facts: T[], start: number): T | null {
  return facts.filter(f => f.start === start && fairLeg(f)).sort((a, b) => a.darts - b.darts || a.at.localeCompare(b.at) || a.leg - b.leg)[0] ?? null;
}
export function biggestCheckout<T extends LegFact>(facts: T[]): T | null {
  return facts.filter(f => f.checkout != null).sort((a, b) => b.checkout! - a.checkout! || a.at.localeCompare(b.at) || a.leg - b.leg)[0] ?? null;
}
