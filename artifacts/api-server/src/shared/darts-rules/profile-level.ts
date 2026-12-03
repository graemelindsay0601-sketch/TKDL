// Profile Level and prestige (Profile rewards, part B). XP comes from everything a player already
// does in TKDL, worked out from their records, so nothing has to be tracked separately and the whole
// history counts from day one. Level 1–50; at 50 a player can choose to prestige (I–X), going back to
// level 1 with a prestige star. Rewards are exclusive (-pl- infix): earned only, never in the Store.

export const MAX_LEVEL = 50;
export const MAX_PRESTIGE = 10;

/** XP to go from `level` to `level + 1`. */
export const stepXp = (level: number) => 200 + 12 * (level - 1);
/** Total XP to reach `level` from level 1. */
export const xpForLevel = (level: number) => {
  let t = 0;
  for (let l = 1; l < Math.min(level, MAX_LEVEL); l++) t += stepXp(l);
  return t;
};
/** XP for one full run from 1 to 50 (what each prestige costs). */
export const XP_PER_PRESTIGE = xpForLevel(MAX_LEVEL);

export type LevelState = {
  xp: number; prestige: number; level: number;
  /** XP into the current level, and how much the level needs (0 at 50). */
  into: number; need: number;
  canPrestige: boolean; maxed: boolean;
};

/** Where a player stands from total XP and how many times they've prestiged. */
export function levelState(xp: number, prestige: number): LevelState {
  const p = Math.max(0, Math.min(MAX_PRESTIGE, Math.floor(prestige)));
  const run = Math.max(0, xp - p * XP_PER_PRESTIGE);
  let level = 1, left = run;
  while (level < MAX_LEVEL && left >= stepXp(level)) { left -= stepXp(level); level++; }
  const at50 = level === MAX_LEVEL;
  return {
    xp, prestige: p, level,
    into: at50 ? run - XP_PER_PRESTIGE : left, need: at50 ? 0 : stepXp(level),
    canPrestige: at50 && p < MAX_PRESTIGE, maxed: at50 && p >= MAX_PRESTIGE,
  };
}

// ── Where XP comes from ──────────────────────────────────────────────────────

export type XpSource = { key: string; label: string; each: string; xp: (n: number) => number };
/** Achievement XP by unlock level (1 = Bronze ... 7). */
export const ACHIEVEMENT_XP = [0, 5, 15, 30, 60, 100, 150, 220];
export const MASTERY_XP: Record<string, number> = { silver: 75, gold: 150, elite: 300 };
export const XP_SOURCES: XpSource[] = [
  { key: "league", label: "League matches", each: "30 XP each", xp: n => n * 30 },
  { key: "wins", label: "League wins", each: "+20 XP each", xp: n => n * 20 },
  { key: "upsets", label: "Upset wins", each: "+10 XP each", xp: n => n * 10 },
  { key: "team", label: "Team & free-for-all games", each: "20 XP each, +10 for a win", xp: n => n },
  { key: "practice", label: "Practice sessions", each: "10 XP each (up to 6 a day)", xp: n => n * 10 },
  { key: "drills", label: "Drills", each: "10 XP each (up to 5 a day)", xp: n => n * 10 },
  { key: "daily", label: "Daily challenges", each: "25 XP each", xp: n => n * 25 },
  { key: "weekly", label: "Weekly challenges", each: "75 XP each", xp: n => n * 75 },
  { key: "achievements", label: "Achievements", each: "5–220 XP by tier", xp: n => n },
  { key: "mastery", label: "Card Mastery", each: "75 / 150 / 300 XP per card", xp: n => n },
  { key: "bosses", label: "Boss wins", each: "30 XP each", xp: n => n * 30 },
  { key: "curses", label: "Board Curse runs", each: "20 XP each", xp: n => n * 20 },
  { key: "rivals", label: "Rival series & grudge wins", each: "100 / 50 XP", xp: n => n },
  { key: "awards", label: "Season Awards won", each: "150 XP each", xp: n => n * 150 },
];
/** Counts per source (some sources pass XP already worked out, see XP_SOURCES). */
export type XpCounts = Partial<Record<string, number>>;
export function xpBreakdown(c: XpCounts) {
  // showCount: false where the count already is XP (sources with mixed rates).
  const rows = XP_SOURCES.map(s => ({ key: s.key, label: s.label, each: s.each, count: c[s.key] ?? 0, xp: s.xp(c[s.key] ?? 0), showCount: s.xp(7) !== 7 }));
  return { rows, total: rows.reduce((t, r) => t + r.xp, 0) };
}

// ── Rewards ──────────────────────────────────────────────────────────────────

export type LevelReward = { id: string; category: string; name: string; rarity: string; color?: string; glow?: string; gradient?: string; iconKey?: string;
  level?: number; prestige?: number; earnedBy: string };

const L = (level: number, r: Omit<LevelReward, "level" | "earnedBy">): LevelReward => ({ ...r, level, earnedBy: `Reach Profile Level ${level}` });
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
export const roman = (n: number) => ROMAN[n] ?? String(n);
const P = (prestige: number, r: Omit<LevelReward, "prestige" | "earnedBy">): LevelReward => ({ ...r, prestige, earnedBy: `Reach Prestige ${roman(prestige)}` });

export const LEVEL_REWARDS: LevelReward[] = [
  L(3, { id: "sticker-pl-on-the-board", category: "STICKER", name: "On the Board", rarity: "COMMON", iconKey: "🎯" }),
  L(5, { id: "tag-pl-regular", category: "LEADERBOARD_TAG", name: "REGULAR", rarity: "COMMON", color: "#9fb4d6" }),
  L(8, { id: "glow-pl-climber", category: "GLOW", name: "Climber Row Glow", rarity: "RARE", color: "#19c3c8" }),
  L(10, { id: "badge-pl-ten", category: "AVATAR_BADGE", name: "Level 10", rarity: "RARE", color: "#cd7f32", iconKey: "medal" }),
  L(13, { id: "sticker-pl-on-the-up", category: "STICKER", name: "On the Up", rarity: "RARE", iconKey: "📈" }),
  L(15, { id: "frame-pl-climber", category: "FRAME", name: "Climber", rarity: "EPIC", color: "#9fe6e8", glow: "#19c3c8" }),
  L(18, { id: "tag-pl-grinder", category: "LEADERBOARD_TAG", name: "GRINDER", rarity: "EPIC", color: "#ffb36b" }),
  L(20, { id: "banner-pl-twenty-up", category: "BANNER", name: "Twenty Up", rarity: "EPIC", glow: "#19c3c8",
    gradient: "linear-gradient(125deg,rgba(25,195,200,.75) 0%,rgba(10,16,26,.95) 48%,rgba(13,110,253,.35) 100%)" }),
  L(25, { id: "name-pl-quarter-century", category: "NAME_STYLE", name: "Quarter Century", rarity: "EPIC", glow: "#19c3c8",
    gradient: "linear-gradient(90deg,#dfe6f2,#19c3c8,#ffffff,#19c3c8,#dfe6f2)" }),
  L(30, { id: "badge-pl-thirty", category: "AVATAR_BADGE", name: "Level 30", rarity: "EPIC", color: "#dfe6f2", iconKey: "crown" }),
  L(35, { id: "glow-pl-veteran", category: "GLOW", name: "Veteran Row Glow", rarity: "EPIC", color: "#ff8c00" }),
  L(40, { id: "frame-pl-veteran", category: "FRAME", name: "Veteran", rarity: "LEGENDARY", color: "#ffd24a", glow: "#ff8c00" }),
  L(45, { id: "tag-pl-oche-veteran", category: "LEADERBOARD_TAG", name: "OCHE VETERAN", rarity: "LEGENDARY", color: "#ffd24a" }),
  L(50, { id: "banner-pl-max-level", category: "BANNER", name: "Max Level", rarity: "LEGENDARY", glow: "#ffd24a",
    gradient: "linear-gradient(120deg,rgba(255,210,74,.85) 0%,rgba(24,16,4,.95) 46%,rgba(255,140,0,.45) 85%,rgba(255,246,207,.35) 100%)" }),
  L(50, { id: "badge-pl-fifty", category: "AVATAR_BADGE", name: "Level 50", rarity: "LEGENDARY", color: "#ffd24a", iconKey: "star" }),
];

export const PRESTIGE_REWARDS: LevelReward[] = [
  P(1, { id: "tag-pl-prestige", category: "LEADERBOARD_TAG", name: "PRESTIGE", rarity: "LEGENDARY", color: "#ff4fd8" }),
  P(2, { id: "frame-pl-prestige-ii", category: "FRAME", name: "Prestige II", rarity: "LEGENDARY", color: "#ff9cf0", glow: "#ff4fd8" }),
  P(3, { id: "name-pl-prestige-iii", category: "NAME_STYLE", name: "Prestige III", rarity: "LEGENDARY", glow: "#ff4fd8",
    gradient: "linear-gradient(90deg,#7f5bff,#ff4fd8,#ffd24a,#ff4fd8,#7f5bff)" }),
  P(4, { id: "glow-pl-prestige-iv", category: "GLOW", name: "Prestige Row Glow", rarity: "LEGENDARY", color: "#ff4fd8" }),
  P(5, { id: "banner-pl-prestige-v", category: "BANNER", name: "Prestige V", rarity: "LEGENDARY", glow: "#ff4fd8",
    gradient: "linear-gradient(125deg,rgba(127,91,255,.85) 0%,rgba(14,8,28,.95) 45%,rgba(255,79,216,.6) 80%,rgba(255,210,74,.35) 100%)" }),
  P(6, { id: "sticker-pl-prestige-vi", category: "STICKER", name: "Six Stars", rarity: "LEGENDARY", iconKey: "💠" }),
  P(7, { id: "frame-pl-prestige-vii", category: "FRAME", name: "Prestige VII", rarity: "LEGENDARY", color: "#ffd24a", glow: "#ff4fd8" }),
  P(8, { id: "tag-pl-eternal", category: "LEADERBOARD_TAG", name: "ETERNAL", rarity: "LEGENDARY", color: "#ffd24a" }),
  P(9, { id: "banner-pl-prestige-ix", category: "BANNER", name: "Prestige IX", rarity: "LEGENDARY", glow: "#ffd24a",
    gradient: "linear-gradient(120deg,rgba(255,246,207,.6) 0%,rgba(255,79,216,.55) 30%,rgba(14,8,28,.95) 60%,rgba(255,210,74,.7) 100%)" }),
  P(10, { id: "name-pl-prestige-master", category: "NAME_STYLE", name: "Prestige Master", rarity: "LEGENDARY", glow: "#ffd24a",
    gradient: "linear-gradient(90deg,#ffd24a,#ff4fd8,#7f5bff,#00d9ff,#ffd24a)" }),
  P(10, { id: "badge-pl-prestige-master", category: "AVATAR_BADGE", name: "Prestige Master", rarity: "LEGENDARY", color: "#ff4fd8", iconKey: "crown" }),
];

export const ALL_LEVEL_REWARDS = [...LEVEL_REWARDS, ...PRESTIGE_REWARDS];
export const LEVEL_EARNED_BY: Record<string, string> = Object.fromEntries(ALL_LEVEL_REWARDS.map(r => [r.id, r.earnedBy]));

/** Every reward a level/prestige has earned. Prestiging means level 50 was reached, so all level rewards stay. */
export function levelUnlocks(level: number, prestige: number): string[] {
  const top = prestige > 0 ? MAX_LEVEL : level;
  return [
    ...LEVEL_REWARDS.filter(r => (r.level ?? 99) <= top).map(r => r.id),
    ...PRESTIGE_REWARDS.filter(r => (r.prestige ?? 99) <= prestige).map(r => r.id),
  ];
}
