/**
 * Scoring moments for Clips (23 Dec 2026). The scorers report every visit here; the board camera
 * (if one is on) decides whether it's worth a clip: a 180, or a finish of 100 or more.
 */
export type Visit = { player: string; score: number; checkout: boolean; source?: string };
type Fn = (v: Visit) => void;
const listeners = new Set<Fn>();
let lastVisit: Visit | null = null;

export function reportVisit(v: Visit): void {
  lastVisit = v;
  for (const fn of listeners) { try { fn(v); } catch { /* one bad listener can't stop the scorer */ } }
}
export function onVisit(fn: Fn): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
/** Who threw last (for the "Save clip" button). */
export function lastThrower(): string | null { return lastVisit?.player ?? null; }

export type Moment = { kind: "180" | "checkout"; value: number; player: string };
export function momentOf(v: Visit): Moment | null {
  if (v.score === 180) return { kind: "180", value: 180, player: v.player };
  if (v.checkout && v.score >= 100) return { kind: "checkout", value: v.score, player: v.player };
  return null;
}
