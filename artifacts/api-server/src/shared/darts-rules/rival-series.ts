// Declared rivals (Rivalries part 2): name one official rival for the singles season. If they
// accept, you play a season series: first to SERIES_TARGET wins in singles league games between you,
// counted from when they accepted. If the season ends first, whoever leads takes it; level is a draw.

export const SERIES_TARGET = 2;
/** A declaration not answered in this many days lapses. */
export const PENDING_DAYS = 7;

export type SeriesStatus = "pending" | "active" | "declined" | "expired" | "won" | "drawn" | "cancelled";

export type SeriesScore = { challengerWins: number; rivalWins: number };

/** Where a live series stands. `seasonOver` settles it on the lead. */
export function seriesOutcome(s: SeriesScore, seasonOver: boolean): { done: boolean; winner: "challenger" | "rival" | null } {
  if (s.challengerWins >= SERIES_TARGET) return { done: true, winner: "challenger" };
  if (s.rivalWins >= SERIES_TARGET) return { done: true, winner: "rival" };
  if (!seasonOver) return { done: false, winner: null };
  if (s.challengerWins === s.rivalWins) return { done: true, winner: null };
  return { done: true, winner: s.challengerWins > s.rivalWins ? "challenger" : "rival" };
}

export type RivalReward = { id: string; category: "LEADERBOARD_TAG" | "FRAME"; name: string; rarity: string; color?: string; glow?: string; earnedBy: string; wins: number };
/** Unlocks for season series won (exclusive: earned only). */
export const RIVAL_REWARDS: RivalReward[] = [
  { id: "tag-rv-rival-slayer", category: "LEADERBOARD_TAG", name: "RIVAL SLAYER", rarity: "EPIC", color: "#ff2d55", earnedBy: "Win a season series against your declared rival", wins: 1 },
  { id: "frame-rv-grudge", category: "FRAME", name: "Grudge", rarity: "LEGENDARY", color: "#ff005c", glow: "#ff6a00", earnedBy: "Win 3 season series against declared rivals", wins: 3 },
];
export const RIVAL_EARNED_BY: Record<string, string> = Object.fromEntries(RIVAL_REWARDS.map(r => [r.id, r.earnedBy]));
export const rivalRewardsFor = (seriesWon: number) => RIVAL_REWARDS.filter(r => seriesWon >= r.wins).map(r => r.id);
