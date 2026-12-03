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

export type RivalTrack = "series" | "grudge" | "level" | "flip";
export type RivalReward = { id: string; category: "LEADERBOARD_TAG" | "FRAME" | "BANNER" | "NAME_STYLE" | "STICKER"; name: string; rarity: string;
  color?: string; glow?: string; gradient?: string; iconKey?: string; earnedBy: string; track: RivalTrack; need: number };
/**
 * The rivalry unlock ladder (exclusive: earned only, never in the Store). Series = season series won,
 * grudge = grudge matches won, level = best rivalry level reached with anyone (2 bitter, 3 arch),
 * flip = times you've taken the overall lead back in a rivalry.
 */
export const RIVAL_REWARDS: RivalReward[] = [
  { id: "tag-rv-rival-slayer", category: "LEADERBOARD_TAG", name: "RIVAL SLAYER", rarity: "EPIC", color: "#ff2d55", earnedBy: "Win a season series against your declared rival", track: "series", need: 1 },
  { id: "frame-rv-grudge", category: "FRAME", name: "Sworn Enemy", rarity: "LEGENDARY", color: "#ff005c", glow: "#ff6a00", earnedBy: "Win 3 season series against declared rivals", track: "series", need: 3 },
  { id: "banner-rv-blood-feud", category: "BANNER", name: "Blood Feud", rarity: "LEGENDARY", glow: "#ff2d55",
    gradient: "linear-gradient(125deg,rgba(127,0,32,0.9) 0%,rgba(18,6,14,0.96) 46%,rgba(255,106,0,0.28) 100%)", earnedBy: "Win 5 season series against declared rivals", track: "series", need: 5 },
  { id: "name-rv-undisputed", category: "NAME_STYLE", name: "Undisputed", rarity: "LEGENDARY", glow: "#ff2d55",
    gradient: "linear-gradient(90deg,#7f0020,#ff2d55,#ffd24a,#ff2d55,#7f0020)", earnedBy: "Win 10 season series against declared rivals", track: "series", need: 10 },
  { id: "sticker-rv-settled", category: "STICKER", name: "Settled It", rarity: "RARE", iconKey: "🥊", earnedBy: "Win a grudge match", track: "grudge", need: 1 },
  { id: "tag-rv-bad-blood", category: "LEADERBOARD_TAG", name: "BAD BLOOD", rarity: "EPIC", color: "#ff6a00", earnedBy: "Win 5 grudge matches", track: "grudge", need: 5 },
  { id: "frame-rv-bare-knuckle", category: "FRAME", name: "Bare Knuckle", rarity: "LEGENDARY", color: "#ffb36b", glow: "#ff6a00", earnedBy: "Win 15 grudge matches", track: "grudge", need: 15 },
  { id: "sticker-rv-crossed", category: "STICKER", name: "Crossed Swords", rarity: "RARE", iconKey: "⚔️", earnedBy: "Become Bitter Rivals with someone", track: "level", need: 2 },
  { id: "tag-rv-arch-rival", category: "LEADERBOARD_TAG", name: "ARCH RIVAL", rarity: "LEGENDARY", color: "#ffd24a", earnedBy: "Become Arch Rivals with someone", track: "level", need: 3 },
  { id: "tag-rv-table-turner", category: "LEADERBOARD_TAG", name: "TABLE TURNER", rarity: "EPIC", color: "#7fe9ff", earnedBy: "Take back the overall lead in a rivalry", track: "flip", need: 1 },
];
export const RIVAL_EARNED_BY: Record<string, string> = Object.fromEntries(RIVAL_REWARDS.map(r => [r.id, r.earnedBy]));
/** Unlock ids earned on one track at a count. */
export const rivalRewardsOn = (track: RivalTrack, count: number) => RIVAL_REWARDS.filter(r => r.track === track && count >= r.need).map(r => r.id);
export const rivalRewardsFor = (seriesWon: number) => rivalRewardsOn("series", seriesWon);
