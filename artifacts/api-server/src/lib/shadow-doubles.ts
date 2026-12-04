/** Shadow Doubles (pure, unit-tested): checking a reported result before it's kept. */
export const DOUBLES_BEST_OF = [1, 3, 5] as const;
export type DoublesResult = { partnerId: number; opponentIds: [number, number]; bestOf: number; legsFor: number; legsAgainst: number };

/** Why a reported doubles result can't be kept, or null if it's fine. `eligible` are players whose Shadow can play. */
export function checkDoublesResult(me: number, r: Partial<DoublesResult>, eligible: Set<number>): string | null {
  const ids = [r.partnerId, ...(Array.isArray(r.opponentIds) ? r.opponentIds : [])].map(Number);
  if (ids.length !== 3 || ids.some(x => !Number.isInteger(x))) return "Pick a partner and two opponents";
  if (new Set([me, ...ids]).size !== 4) return "Four different players";
  if (ids.some(x => !eligible.has(x))) return "One of those Shadows isn't available";
  if (!DOUBLES_BEST_OF.includes(r.bestOf as 1 | 3 | 5)) return "Best of 1, 3 or 5 legs";
  const need = Math.floor(r.bestOf! / 2) + 1, f = Number(r.legsFor), a = Number(r.legsAgainst);
  if (!Number.isInteger(f) || !Number.isInteger(a) || f < 0 || a < 0) return "That score doesn't add up";
  if (!((f === need && a < need) || (a === need && f < need))) return "That score doesn't add up";
  return null;
}
