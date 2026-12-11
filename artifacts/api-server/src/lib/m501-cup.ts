/**
 * The weekly Master 501 Cup (pure, unit-tested). Every won ladder round scores
 * points (see m501Points in m501-ladder.ts); the week runs Monday to Sunday,
 * London time. The top scorer when the week ends wins the Cup and an earned-only tag.
 */
export const M501_CUP_UNLOCK = { id: "tag-m501-cup", category: "LEADERBOARD_TAG", name: "MASTER 501 CUP WINNER", rarity: "EPIC", color: "#ffd24a", sortOrder: 221 };
export const M501_CUP_EARNED_BY: Record<string, string> = { [M501_CUP_UNLOCK.id]: "Top the weekly Master 501 Cup" };

export type CupRow = { playerId: number; name: string; points: number; wins: number; lastAt: string };
export type CupStanding = CupRow & { pos: number };

/** Most points first; level on points, more wins, then whoever got there first. */
export function rankCup(rows: CupRow[]): CupStanding[] {
  const sorted = rows.filter(r => r.points > 0).sort((a, b) => b.points - a.points || b.wins - a.wins || a.lastAt.localeCompare(b.lastAt) || a.playerId - b.playerId);
  return sorted.map((r, i) => ({ ...r, pos: i + 1 }));
}

/** The week's winner, or null if nobody scored. */
export const cupChampion = (rows: CupRow[]): CupStanding | null => rankCup(rows)[0] ?? null;
