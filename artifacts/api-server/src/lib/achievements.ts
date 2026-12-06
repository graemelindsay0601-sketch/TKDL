import { seedIfChanged } from "./seed-gate";
import { db } from "@workspace/db";
import { achievementsTable, playerAchievementsTable, playersTable, matchesTable, seasonStandingsTable, seasonsTable } from "@workspace/db";
import { eq, and, count, sql, or, inArray } from "drizzle-orm";
import { logger } from "./logger";
import { PRACTICE_ACHIEVEMENT_DEFINITIONS, checkPracticeAchievements } from "./practice-achievements";
import { FORMAT_AND_MEME_ACHIEVEMENT_DEFINITIONS } from "./format-and-meme-achievements";
import { checkAndAwardShadowBotAchievements } from "./shadow-bot-achievements";
import { MASTER501_ACHIEVEMENT_DEFINITIONS } from "./master501-achievements";
import { BOARD_CURSE_ACHIEVEMENT_DEFINITIONS } from "./board-curse-achievements";
import { BOSS_BATTLE_ACHIEVEMENT_DEFINITIONS } from "./boss-battle-achievements";
import { SHIFT_WARS_ACHIEVEMENT_DEFINITIONS } from "./shift-wars-achievements";
import { DOUBLES_ACHIEVEMENT_DEFINITIONS } from "./doubles-achievements";
import { grantIfNotHas, invalidateAchievementDefinitions } from "./achievement-grant";

export type AchievementDef = {
  key: string;
  name: string;
  description: string;
  icon: string;
  rarity: string;
  category: string;
  hidden: boolean;
  priority: number;
  criteriaType: string;
  criteriaValue: number;
  engineType: string;
  secondaryCriteria?: string;
  secondaryValue?: number;
  coinReward?: number;
  packReward?: 'SINGLE' | 'FIVE' | 'TEN';
  /** True for a genuinely seasonal achievement that can be earned again in a
   *  later season (Season MVP, Climber, Most Active, etc.) — grantIfNotHas
   *  is called with that season's real id for these. Everything else is a
   *  one-time lifetime badge (grantIfNotHas defaults to season 0). */
  repeatable?: boolean;
};

export const ACHIEVEMENT_DEFINITIONS: AchievementDef[] = [
  // === CAREER ===
  { key: "FIRST_BLOOD",       name: "🩸 First Blood",       description: "Win your first TKDL match",                    icon: "🩸", rarity: "Common",    category: "Career",    hidden: false, priority: 20, criteriaType: "CAREER_WINS",      criteriaValue: 1,   engineType: "STAT_BASED", coinReward: 25 },
  { key: "WARMED_UP",         name: "🎯 Warm-Up",           description: "Play 10 TKDL matches",                         icon: "🎯", rarity: "Common",    category: "Career",    hidden: false, priority: 20, criteriaType: "CAREER_GAMES",     criteriaValue: 10,  engineType: "STAT_BASED", coinReward: 50, packReward: 'SINGLE' },
  { key: "FIGHTER",           name: "🥊 Fighter",           description: "Play 5 matches",                               icon: "🥊", rarity: "Common",    category: "Career",    hidden: false, priority: 20, criteriaType: "CAREER_GAMES",     criteriaValue: 5,   engineType: "STAT_BASED", coinReward: 30 },
  { key: "DUELIST",           name: "⚔ Duelist",            description: "Play 25 matches",                              icon: "⚔",  rarity: "Common",    category: "Career",    hidden: false, priority: 20, criteriaType: "CAREER_GAMES",     criteriaValue: 25,  engineType: "STAT_BASED", coinReward: 75, packReward: 'SINGLE' },
  { key: "HEAT_CHECK",        name: "🔥 Heat Check",        description: "Win 3 in a row",                               icon: "🔥", rarity: "Common",    category: "Career",    hidden: false, priority: 20, criteriaType: "WIN_STREAK",       criteriaValue: 3,   engineType: "MATCH_EVENT",  secondaryCriteria: "CAREER_GAMES", secondaryValue: 5, coinReward: 40 },
  { key: "VETERAN",           name: "🎖 Veteran",           description: "Play 50 TKDL matches",                         icon: "🎖", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "CAREER_GAMES",     criteriaValue: 50,  engineType: "STAT_BASED", coinReward: 100, packReward: 'SINGLE' },
  { key: "HIGH_ROLLER",       name: "💰 High Roller",       description: "Win a match wagering 25+ points",              icon: "💰", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "HIGH_STAKE_WIN",   criteriaValue: 25,  engineType: "MATCH_EVENT", coinReward: 75 },
  { key: "PAY_DAY",           name: "💵 Pay Day",           description: "Win a match wagering 10+ points",              icon: "💵", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "HIGH_STAKE_WIN",   criteriaValue: 10,  engineType: "MATCH_EVENT", coinReward: 50 },
  { key: "BULLSEYE",          name: "🏹 Bullseye",          description: "Reach 60% win rate over 10 games",             icon: "🏹", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "WIN_RATE",         criteriaValue: 60,  engineType: "STAT_BASED",   secondaryCriteria: "CAREER_GAMES", secondaryValue: 10, coinReward: 100, packReward: 'SINGLE' },
  { key: "ROCK_SOLID",        name: "🪨 Rock Solid",        description: "Survive a season (never eliminated)",          icon: "🪨", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "SEASON_UNELIMINATED", criteriaValue: 1, engineType: "SEASON_EVENT", secondaryCriteria: "SEASON_GAMES", secondaryValue: 10, coinReward: 150, packReward: 'FIVE' },
  { key: "RISK_TAKER",        name: "🎲 Risk Taker",        description: "Play 5 matches with 10+ points wagered",       icon: "🎲", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "HIGH_STAKES_TOTAL",criteriaValue: 5,   engineType: "MATCH_EVENT", coinReward: 75 },
  { key: "GAMBLER",           name: "🎰 Gambler",           description: "Play 10 matches with 10+ points wagered",      icon: "🎰", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "HIGH_STAKES_MATCHES", criteriaValue: 10, engineType: "MATCH_EVENT", coinReward: 125, packReward: 'SINGLE' },
  { key: "TACTICAL",          name: "🧠 Tactical",          description: "Win despite being underdog in points",         icon: "🧠", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "UPSET_WIN",        criteriaValue: 1,   engineType: "MATCH_EVENT", coinReward: 60 },
  { key: "PRECISION",         name: "🎯 Precision",         description: "Reach 70% win rate over 20 games",             icon: "🎯", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "WIN_RATE",         criteriaValue: 70,  engineType: "STAT_BASED",   secondaryCriteria: "CAREER_GAMES", secondaryValue: 20, coinReward: 150, packReward: 'FIVE' },
  { key: "TARGET_LOCKED",     name: "🎯 Target Locked",     description: "Beat same opponent 3 times",                   icon: "🎯", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "SAME_OPPONENT_WINS", criteriaValue: 3, engineType: "MATCH_EVENT", coinReward: 100 },
  { key: "WIN_COLLECTOR",     name: "⚡ Win Collector",     description: "Win matches in 4+ different seasons",          icon: "⚡", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "MULTI_SEASON_WINS",criteriaValue: 4,   engineType: "SEASON_EVENT", coinReward: 200, packReward: 'FIVE' },
  { key: "HISTORIAN",         name: "📚 Historian",         description: "Play in 3+ seasons",                          icon: "📚", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "MULTI_SEASON_PLAYS",criteriaValue: 3,  engineType: "SEASON_EVENT", coinReward: 125 },
  { key: "PROFESSIONAL",      name: "💼 Professional",      description: "Play 75 career matches",                       icon: "💼", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "CAREER_GAMES",     criteriaValue: 75,  engineType: "STAT_BASED", coinReward: 150, packReward: 'FIVE' },
  { key: "COLLECTOR",         name: "📦 Collector",         description: "Unlock 10 achievements",                       icon: "📦", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "TOTAL_ACHIEVEMENTS",criteriaValue: 10,  engineType: "STAT_BASED", coinReward: 100 },
  { key: "RED_HOT",           name: "🔥 Red Hot",           description: "Win 7 in a row",                               icon: "🔥", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "WIN_STREAK",       criteriaValue: 7,   engineType: "MATCH_EVENT",  secondaryCriteria: "CAREER_GAMES", secondaryValue: 20, coinReward: 150, packReward: 'SINGLE' },
  { key: "ELO_1050",          name: "🔷 Elite Threshold",   description: "Reach 1050 ELO rating",                        icon: "🔷", rarity: "Rare",      category: "Career",    hidden: false, priority: 40, criteriaType: "PEAK_ELO",         criteriaValue: 1050, engineType: "STAT_BASED", coinReward: 250, packReward: 'FIVE' },
  { key: "HOT_STREAK",        name: "🔥 Hot Streak",        description: "Win 5 consecutive matches",                    icon: "🔥", rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "WIN_STREAK",       criteriaValue: 5,   engineType: "MATCH_EVENT",  secondaryCriteria: "CAREER_GAMES", secondaryValue: 10, coinReward: 200, packReward: 'FIVE' },
  { key: "ELIMINATOR",        name: "⚔ Eliminator",         description: "Eliminate a player (reduce to 0 points)",     icon: "⚔",  rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "ELIMINATIONS",     criteriaValue: 1,   engineType: "MATCH_EVENT", coinReward: 150 },
  { key: "GIANT_KILLER",      name: "⚔ Giant Killer",       description: "Beat a top-ranked player 3 times",            icon: "⚔",  rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "TOP_RANKED_WINS",  criteriaValue: 3,   engineType: "MATCH_EVENT", coinReward: 250, packReward: 'FIVE' },
  { key: "IRON_WALL",         name: "🧱 Iron Wall",         description: "Finish season with no eliminations (stay active)", icon: "🧱", rarity: "Epic", category: "Career",    hidden: false, priority: 60, criteriaType: "SEASON_UNELIMINATED", criteriaValue: 1, engineType: "SEASON_EVENT", secondaryCriteria: "SEASON_GAMES", secondaryValue: 15, coinReward: 300, packReward: 'TEN' },
  { key: "SHARPSHOOTER_ACH",  name: "🏹 Sharpshooter",     description: "Maintain 75% win rate over 30 games",          icon: "🏹", rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "WIN_RATE",         criteriaValue: 75,  engineType: "STAT_BASED",   secondaryCriteria: "CAREER_GAMES", secondaryValue: 30, coinReward: 350, packReward: 'TEN' },
  { key: "COMEBACK_KING",     name: "🩹 Comeback King",     description: "Win 3 matches after losing 2+",               icon: "🩹", rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "COMEBACK_STREAK",  criteriaValue: 3,   engineType: "MATCH_EVENT", coinReward: 200, packReward: 'FIVE' },
  { key: "KING_SLAYER",       name: "👑 King Slayer",       description: "Beat the top-ranked player 3 times",          icon: "👑", rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "TOP_RANKED_WINS",  criteriaValue: 3,   engineType: "MATCH_EVENT", coinReward: 300, packReward: 'TEN' },
  { key: "SHOCKWAVE",         name: "⚡ Shockwave",          description: "Win 100+ points in a season",                 icon: "⚡", rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "SEASON_POINTS",    criteriaValue: 100, engineType: "SEASON_EVENT", coinReward: 250, packReward: 'FIVE' },
  { key: "DETONATOR",         name: "🧨 Detonator",         description: "Win a 100-point+ ELO swing match",            icon: "🧨", rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "MASSIVE_SWING",    criteriaValue: 100, engineType: "MATCH_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  { key: "MARATHON",          name: "⏳ Marathon",           description: "Play 100 matches",                            icon: "⏳", rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "CAREER_GAMES",     criteriaValue: 100, engineType: "STAT_BASED" , coinReward: 75, packReward: 'SINGLE' },
  // Milestone Plaques — a longer career-length ladder above Marathon, so a
  // player's commitment keeps getting recognised past the 100-match mark
  // instead of the trail going cold. Pinnable to the Trophy Case like any
  // other achievement (see components/TrophyCase.tsx) — no separate "plaque"
  // display mechanism needed, this reuses the existing pin infrastructure.
  { key: "MARATHON_250",      name: "🛡 Ironclad",          description: "Play 250 matches",                            icon: "🛡", rarity: "Legendary", category: "Career",    hidden: false, priority: 80, criteriaType: "CAREER_GAMES",     criteriaValue: 250, engineType: "STAT_BASED" , coinReward: 150, packReward: 'FIVE' },
  { key: "MARATHON_500",      name: "🏛 Living Legend",     description: "Play 500 matches",                            icon: "🏛", rarity: "Mythic",    category: "Career",    hidden: false, priority: 90, criteriaType: "CAREER_GAMES",     criteriaValue: 500, engineType: "STAT_BASED" , coinReward: 300, packReward: 'TEN' },
  { key: "SNIPER",            name: "🎯 Sniper",            description: "Maintain 80% win rate over 50 games",         icon: "🎯", rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "WIN_RATE",         criteriaValue: 80,  engineType: "STAT_BASED",   secondaryCriteria: "CAREER_GAMES", secondaryValue: 50 , coinReward: 75, packReward: 'SINGLE' },
  { key: "FORTRESS",          name: "🛑 Fortress",          description: "Never be eliminated all season (20+ games)",  icon: "🛑", rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "SEASON_UNELIMINATED", criteriaValue: 1, engineType: "SEASON_EVENT", secondaryCriteria: "SEASON_GAMES", secondaryValue: 20 , coinReward: 75, packReward: 'SINGLE' },
  { key: "STORM_BRINGER",     name: "🌪 Storm Bringer",     description: "Win 20+ matches in a season",                 icon: "🌪", rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "SEASON_WINS",      criteriaValue: 20,  engineType: "SEASON_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  { key: "POINT_MASTER",      name: "💯 Point Master",      description: "Win 500+ total points in career",             icon: "💯", rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "CAREER_POINTS",    criteriaValue: 500, engineType: "STAT_BASED" , coinReward: 75, packReward: 'SINGLE' },
  { key: "CONQUEROR",         name: "👑 Conqueror",         description: "Beat all top 5 ranked players",               icon: "👑", rarity: "Epic",      category: "Rank",      hidden: false, priority: 60, criteriaType: "TOP_RANKED_WINS",  criteriaValue: 5,   engineType: "MATCH_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  // FORTRESS_KING ("stay top 3 in points ALL season") was retired 2026-09-25 —
  // never granted anywhere despite its own TOP3_FULL_SEASON criteriaType
  // existing in routes/players.ts's getProgress() display helper. That
  // display code just checks "finished a season in the top 3 at least once"
  // (top3Finishes >= 1) — the same weaker signal UNBREAKABLE/SEASON_TOP3
  // already grant for — not "stayed top 3 for the entire season," which
  // would need a per-week/per-match ranking snapshot this app doesn't keep.
  // Wiring the real criteria up isn't a small fix; wiring up the easier,
  // already-available one would just be a third copy of UNBREAKABLE.

  // ASSASSIN/APOCALYPSE ("eliminate N top-ranked opponents") were retired —
  // see the removal note near REAPER_SEASONAL/MOMENTUM/GHOST below. Unlike
  // GIANT_KILLER/KING_SLAYER/CONQUEROR (which only need to know who you beat
  // and how they finished that season — both already stored), these need to
  // know WHICH of your past eliminations specifically hit a top-ranked
  // opponent, and matches don't store an elimination flag or point-before
  // snapshot at all — only a lifetime elimination counter, with no opponent
  // attribution kept once the match record is written. Un-reconstructable
  // for anyone's match history to date; would need a new per-match
  // elimination log going forward before either could be honestly wired up.
  { key: "RIVAL_BREAKER",     name: "⚔ Rival Breaker",      description: "Defeat a rival 10 times",                     icon: "⚔",  rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "RIVAL_WINS",       criteriaValue: 10,  engineType: "MATCH_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  { key: "SURVIVOR_ACH",      name: "🛡 Survivor",          description: "Play 20+ matches in a single season",         icon: "🛡", rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "SEASON_GAMES",     criteriaValue: 20,  engineType: "SEASON_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  { key: "ELO_1200",          name: "🔶 Master Level",      description: "Reach 1200 ELO rating",                       icon: "🔶", rarity: "Epic",      category: "Career",    hidden: false, priority: 60, criteriaType: "PEAK_ELO",         criteriaValue: 1200, engineType: "STAT_BASED",  secondaryCriteria: "CAREER_GAMES", secondaryValue: 30 , coinReward: 75, packReward: 'SINGLE' },
  // ELO_1050 (1050) → ELO_1200 (1200) → ELO_1300 (1300) → ASCENDED (1400,
  // below) is meant to be one continuous ladder. ASCENDED used to also
  // require 1200 — identical to ELO_1200 in every respect and always
  // granted alongside it — which made it a pure duplicate rather than the
  // ladder's actual top rung. Bumped to 1400 so it's a real, harder-to-reach
  // milestone above ELO_1300 instead of a second copy of ELO_1200.
  // === TIER ===
  { key: "BRONZE_BLOODED",    name: "🥉 Bronze Blooded",    description: "Reach 10 career wins",                        icon: "🥉", rarity: "Common",    category: "Tier",      hidden: false, priority: 20, criteriaType: "CAREER_WINS",      criteriaValue: 10,  engineType: "STAT_BASED" , coinReward: 15 },
  { key: "SILVER_STANDARD",   name: "🥈 Silver Standard",   description: "Reach 30 career wins",                        icon: "🥈", rarity: "Rare",      category: "Tier",      hidden: false, priority: 40, criteriaType: "CAREER_WINS",      criteriaValue: 30,  engineType: "STAT_BASED" , coinReward: 35, packReward: 'SINGLE' },
  { key: "GOLDEN_ERA",        name: "🥇 Golden Era",        description: "Reach 75 career wins",                        icon: "🥇", rarity: "Epic",      category: "Tier",      hidden: false, priority: 60, criteriaType: "CAREER_WINS",      criteriaValue: 75,  engineType: "STAT_BASED" , coinReward: 75, packReward: 'SINGLE' },
  // === LEGENDARY ===
  { key: "CROWNED",           name: "👑 Crowned",           description: "Finish a season with most points",            icon: "👑", rarity: "Legendary", category: "Career",    hidden: false, priority: 80, criteriaType: "SEASON_POINTS_LEADER", criteriaValue: 1, engineType: "SEASON_EVENT" , coinReward: 150, packReward: 'FIVE' },
  // MVP and CROWNED used to be granted by the exact same two lines of code
  // every time, despite MVP being tagged "Seasonal" and CROWNED "Career" —
  // making MVP a duplicate of CROWNED rather than the repeatable badge its
  // own category says it should be. Now: CROWNED stays a one-time "you've
  // topped a season at least once" lifetime badge; MVP is genuinely
  // seasonal and can be earned again each time you top the points table.
  { key: "MVP",               name: "🎖 Season MVP",        description: "Finish a season with the most points overall",icon: "🎖", rarity: "Legendary", category: "Seasonal",  hidden: false, priority: 80, criteriaType: "SEASON_POINTS_LEADER", criteriaValue: 1, engineType: "SEASON_EVENT" , coinReward: 150, packReward: 'FIVE', repeatable: true },
  { key: "INFERNO",           name: "🔥 Inferno",           description: "Win 10 in a row",                             icon: "🔥", rarity: "Legendary", category: "Career",    hidden: false, priority: 80, criteriaType: "WIN_STREAK",       criteriaValue: 10,  engineType: "MATCH_EVENT",  secondaryCriteria: "CAREER_GAMES", secondaryValue: 30 , coinReward: 150, packReward: 'FIVE' },
  { key: "IMMORTAL",          name: "🐐 Immortal",          description: "Reach 100 career wins",                       icon: "🐐", rarity: "Legendary", category: "Career",    hidden: false, priority: 80, criteriaType: "CAREER_WINS",      criteriaValue: 100, engineType: "STAT_BASED" , coinReward: 150, packReward: 'FIVE' },
  { key: "DECORATED",         name: "🎖 Decorated",         description: "Unlock 25 achievements",                      icon: "🎖", rarity: "Legendary", category: "Career",    hidden: false, priority: 80, criteriaType: "TOTAL_ACHIEVEMENTS",criteriaValue: 25,  engineType: "STAT_BASED" , coinReward: 150, packReward: 'FIVE' },
  { key: "SURVIVOR_ELITE",    name: "🪖 Survivor Elite",    description: "Survive 5+ seasons (never eliminated)",       icon: "🪖", rarity: "Legendary", category: "Career",    hidden: false, priority: 80, criteriaType: "MULTI_SEASON_SURVIVOR", criteriaValue: 5, engineType: "SEASON_EVENT" , coinReward: 150, packReward: 'FIVE' },
  { key: "ELO_1300",          name: "🔸 Legendary Rank",    description: "Reach 1300 ELO rating",                       icon: "🔸", rarity: "Legendary", category: "Career",    hidden: false, priority: 80, criteriaType: "PEAK_ELO",         criteriaValue: 1300, engineType: "STAT_BASED",  secondaryCriteria: "CAREER_GAMES", secondaryValue: 50 , coinReward: 150, packReward: 'FIVE' },
  { key: "BREAKTHROUGH",      name: "💥 Breakthrough",      description: "Reach 50 career wins",                        icon: "💥", rarity: "Legendary", category: "Career",    hidden: false, priority: 80, criteriaType: "CAREER_WINS",      criteriaValue: 50,  engineType: "STAT_BASED",   secondaryCriteria: "CAREER_GAMES", secondaryValue: 10 , coinReward: 150, packReward: 'FIVE' },
  { key: "SUPERSTAR",         name: "🌟 Superstar",         description: "Reach 100 career wins",                       icon: "🌟", rarity: "Legendary", category: "Career",    hidden: false, priority: 80, criteriaType: "CAREER_WINS",      criteriaValue: 100, engineType: "STAT_BASED",   secondaryCriteria: "CAREER_GAMES", secondaryValue: 30 , coinReward: 150, packReward: 'FIVE' },
  // === MYTHIC ===
  { key: "DYNASTY",           name: "🏆 Dynasty",           description: "Be season champion 3 times",                  icon: "🏆", rarity: "Mythic",    category: "Career",    hidden: false, priority: 90, criteriaType: "SEASON_CHAMPION_COUNT", criteriaValue: 3, engineType: "SEASON_EVENT" , coinReward: 300, packReward: 'TEN' },
  { key: "UNTOUCHABLE",       name: "💎 Untouchable",       description: "Maintain 85% win rate over 50 games",         icon: "💎", rarity: "Mythic",    category: "Career",    hidden: false, priority: 90, criteriaType: "WIN_RATE",         criteriaValue: 85,  engineType: "STAT_BASED",   secondaryCriteria: "CAREER_GAMES", secondaryValue: 50 , coinReward: 300, packReward: 'TEN' },
  { key: "ASCENDED",          name: "🌌 ELO Legend",        description: "Reach 1400 ELO rating",                       icon: "🌌", rarity: "Mythic",    category: "Career",    hidden: false, priority: 90, criteriaType: "PEAK_ELO",         criteriaValue: 1400, engineType: "STAT_BASED",  secondaryCriteria: "CAREER_GAMES", secondaryValue: 50 , coinReward: 300, packReward: 'TEN' },
  { key: "NIGHTMARE",         name: "👹 Nightmare",         description: "Eliminate 10 players total",                  icon: "👹", rarity: "Mythic",    category: "Career",    hidden: false, priority: 90, criteriaType: "ELIMINATIONS",     criteriaValue: 10,  engineType: "MATCH_EVENT" , coinReward: 300, packReward: 'TEN' },
  { key: "WARPATH",           name: "⚔ Warpath",            description: "Win 15 in a row",                             icon: "⚔",  rarity: "Mythic",    category: "Career",    hidden: false, priority: 90, criteriaType: "WIN_STREAK",       criteriaValue: 15,  engineType: "MATCH_EVENT",  secondaryCriteria: "CAREER_GAMES", secondaryValue: 50 , coinReward: 300, packReward: 'TEN' },
  { key: "HALL_OF_FAME",      name: "🧬 Hall of Fame",      description: "Reach 200 career wins",                       icon: "🧬", rarity: "Mythic",    category: "Career",    hidden: false, priority: 90, criteriaType: "CAREER_WINS",      criteriaValue: 200, engineType: "STAT_BASED" , coinReward: 300, packReward: 'TEN' },
  { key: "LEGEND",            name: "🏛 Legend",            description: "Unlock 50 achievements",                      icon: "🏛", rarity: "Mythic",    category: "Career",    hidden: false, priority: 90, criteriaType: "TOTAL_ACHIEVEMENTS",criteriaValue: 50,  engineType: "STAT_BASED" , coinReward: 300, packReward: 'TEN' },
  // UNTOUCHABLE_PLUS was an exact duplicate of UNTOUCHABLE (same rate, same
  // game count, granted together on the same line) rather than a harder
  // next tier. Bumped to require sustaining it twice as long (100+ games),
  // so it's a real "still Untouchable, much later" follow-up badge.
  { key: "UNTOUCHABLE_PLUS",  name: "🧿 Untouchable+",      description: "Maintain 85% win rate over 100 games",        icon: "🧿", rarity: "Mythic",    category: "Career",    hidden: false, priority: 90, criteriaType: "WIN_RATE",         criteriaValue: 85,  engineType: "STAT_BASED",   secondaryCriteria: "CAREER_GAMES", secondaryValue: 100, coinReward: 300, packReward: 'TEN' },
  // === SEASONAL ===
  // RISING_STAR/COLLAPSING/MOST_ACTIVE/ROCKET_START/CLIMBER/FREEFALL/METEOR
  // were defined here but never actually granted anywhere in the codebase —
  // now wired up in retroactiveSweep() and checkSeasonAchievements().
  //
  // REAPER_SEASONAL ("most eliminations in a season") and MOMENTUM ("win
  // streaks in 3 consecutive weeks") were retired outright rather than left
  // sitting here unwired — the app doesn't track per-season elimination
  // counts or weekly win-streak history at all, so there was no honest way
  // to compute either without adding new tracking neither has a clear owner
  // for today. GHOST ("play once, never return" — see the Hidden section)
  // was retired for the same reason: the only "did they ever come back"
  // signal would be inferring absence from a lack of future matches, which
  // can't be verified until enough time has passed to call it, and nothing
  // in this app currently timestamps that kind of decision.
  { key: "RISING_STAR",       name: "📈 Rising Star",       description: "Gain 100+ points in your first season",       icon: "📈", rarity: "Rare",      category: "Seasonal",  hidden: false, priority: 40, criteriaType: "FIRST_SEASON_POINTS", criteriaValue: 100, engineType: "SEASON_EVENT" , coinReward: 35, packReward: 'SINGLE' },
  { key: "COLLAPSING",        name: "📉 Collapse",          description: "Lose 50+ points in a season",                 icon: "📉", rarity: "Rare",      category: "Seasonal",  hidden: false, priority: 40, criteriaType: "SEASON_POINTS_LOSS",criteriaValue: 50,  engineType: "SEASON_EVENT" , coinReward: 35, packReward: 'SINGLE', repeatable: true },
  { key: "MOST_ACTIVE",       name: "🎯 Most Active",       description: "Play 50+ matches in a season",                icon: "🎯", rarity: "Rare",      category: "Seasonal",  hidden: false, priority: 40, criteriaType: "SEASON_GAMES",     criteriaValue: 50,  engineType: "SEASON_EVENT" , coinReward: 35, packReward: 'SINGLE', repeatable: true },
  { key: "ROCKET_START",      name: "🚀 Rocket Start",      description: "Win your first 3 matches of a season",        icon: "🚀", rarity: "Rare",      category: "Seasonal",  hidden: false, priority: 40, criteriaType: "SEASON_START_WINS",criteriaValue: 3,   engineType: "SEASON_EVENT" , coinReward: 35, packReward: 'SINGLE', repeatable: true },
  { key: "CLIMBER",           name: "🪜 Climber",           description: "Gain 75+ points in a season",                 icon: "🪜", rarity: "Common",    category: "Seasonal",  hidden: false, priority: 20, criteriaType: "SEASON_POINTS",    criteriaValue: 75,  engineType: "SEASON_EVENT" , coinReward: 15, repeatable: true },
  { key: "FREEFALL",          name: "🕳 Freefall",          description: "Lose 75+ points in a season",                 icon: "🕳", rarity: "Rare",      category: "Seasonal",  hidden: false, priority: 40, criteriaType: "SEASON_POINTS_LOSS",criteriaValue: 75,  engineType: "SEASON_EVENT" , coinReward: 35, packReward: 'SINGLE', repeatable: true },
  { key: "METEOR",            name: "☄ Meteor",             description: "Finish top 3 in your first season",           icon: "☄",  rarity: "Epic",      category: "Seasonal",  hidden: false, priority: 60, criteriaType: "FIRST_SEASON_TOP3",criteriaValue: 1,   engineType: "SEASON_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  // === HIDDEN ===
  { key: "LAST_MAN_STANDING", name: "☠ Last Man Standing",  description: "Never be eliminated across entire career",    icon: "☠",  rarity: "Mythic",    category: "Hidden",    hidden: true,  priority: 90, criteriaType: "NEVER_ELIMINATED",  criteriaValue: 1,  engineType: "STAT_BASED" , coinReward: 300, packReward: 'TEN' },
  // ICE_COLD ("win 3 consecutive matches in a difficult season") was retired
  // 2026-09-25 — never granted anywhere, and "difficult season" isn't a
  // concept this app defines or tracks (no per-season difficulty rating,
  // average-opponent-Elo figure, or anything similar exists to check
  // against). As written it's indistinguishable from HEAT_CHECK ("win 3 in a
  // row"), just re-scoped to a season with no way to tell which seasons
  // qualify as "difficult" — not a small fix without inventing that concept
  // from scratch.

  { key: "PERFECT_RUN",       name: "🎯 Perfect Run",       description: "Win 10 consecutive matches",                  icon: "🎯", rarity: "Mythic",    category: "Hidden",    hidden: true,  priority: 90, criteriaType: "WIN_STREAK",       criteriaValue: 10,  engineType: "MATCH_EVENT",  secondaryCriteria: "CAREER_GAMES", secondaryValue: 20 , coinReward: 300, packReward: 'TEN' },
  { key: "PHOENIX",           name: "🪙 Phoenix Rising",    description: "Win a match starting with only 1 point left", icon: "🪙", rarity: "Legendary", category: "Hidden",    hidden: true,  priority: 80, criteriaType: "LOW_POINT_WIN",    criteriaValue: 1,   engineType: "MATCH_EVENT" , coinReward: 150, packReward: 'FIVE' },
  { key: "SNAKE",             name: "🐍 Snake",             description: "Beat the same player 5 times",               icon: "🐍", rarity: "Epic",      category: "Hidden",    hidden: true,  priority: 60, criteriaType: "SAME_OPPONENT_WINS", criteriaValue: 5, engineType: "MATCH_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  { key: "POINT_THIEF",       name: "💣 Point Thief",       description: "Win 200+ points in a single season",          icon: "💣", rarity: "Mythic",    category: "Hidden",    hidden: true,  priority: 90, criteriaType: "SEASON_POINTS",    criteriaValue: 200, engineType: "SEASON_EVENT" , coinReward: 300, packReward: 'TEN' },
  { key: "UNBREAKABLE",       name: "🔒 Unbreakable",       description: "Finish season in top 3 points",               icon: "🔒", rarity: "Legendary", category: "Hidden",    hidden: true,  priority: 80, criteriaType: "SEASON_TOP3",      criteriaValue: 1,   engineType: "SEASON_EVENT" , coinReward: 150, packReward: 'FIVE' },
  { key: "LONE_WOLF",         name: "🐺 Lone Wolf",         description: "Win 15+ matches in a season with low participation", icon: "🐺", rarity: "Epic", category: "Hidden",  hidden: true,  priority: 60, criteriaType: "SEASON_WINS",      criteriaValue: 15,  engineType: "SEASON_EVENT",  secondaryCriteria: "SEASON_GAMES", secondaryValue: 12 , coinReward: 75, packReward: 'SINGLE' },
  // CHAOS_AGENT/TOXIC/BLOOD_HUNTER/PREDATOR/GRAVE_DIGGER/DOUBLE_TROUBLE
  // (elimination-count achievements above and below this comment) and
  // SHOWMAN ("featured" match wins) were retired 2026-09-25 — defined here
  // but had no grant call anywhere in the codebase, the same "never
  // earnable" bug ASSASSIN/APOCALYPSE were retired for. The elimination
  // ones need per-opponent attribution matches never stored (only a
  // lifetime counter survives past match-write time); SHOWMAN needed a
  // "featured match" concept that doesn't exist anywhere in this app. See
  // retiredKeys in seedAchievements() below for the DB-side cleanup.
  { key: "FROZEN_OUT",        name: "🥶 Frozen Out",        description: "Be eliminated in a season",                   icon: "🥶", rarity: "Epic",      category: "Hidden",    hidden: true,  priority: 60, criteriaType: "ELIMINATED_SEASON",criteriaValue: 1,   engineType: "SEASON_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  { key: "GENIUS",            name: "💡 Genius",            description: "Win 3 times as underdog (lower points)",      icon: "💡", rarity: "Epic",      category: "Hidden",    hidden: true,  priority: 60, criteriaType: "UPSET_WIN",        criteriaValue: 3,   engineType: "MATCH_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  { key: "COLD_SNAP",         name: "❄ Cold Snap",          description: "Lose 7 in a row",                             icon: "❄",  rarity: "Rare",      category: "Hidden",    hidden: true,  priority: 40, criteriaType: "LOSS_STREAK",      criteriaValue: 7,   engineType: "MATCH_EVENT",  secondaryCriteria: "CAREER_GAMES", secondaryValue: 20 , coinReward: 35, packReward: 'SINGLE' },
  { key: "MYSTIC",            name: "🪬 Mystic",            description: "Unlock every hidden achievement",             icon: "🪬", rarity: "Mythic",    category: "Hidden",    hidden: true,  priority: 90, criteriaType: "ALL_HIDDEN_UNLOCKED", criteriaValue: 1, engineType: "STAT_BASED" , coinReward: 300, packReward: 'TEN' },
  // === FORMAT MASTERY ===
  { key: "CRICKET_KING",       name: "🦗 Cricket King",         description: "Win 5 Cricket matches",                              icon: "🦗", rarity: "Rare",      category: "Format",  hidden: false, priority: 40, criteriaType: "CRICKET_WINS",             criteriaValue: 5,  engineType: "STAT_BASED" , coinReward: 35, packReward: 'SINGLE' },
  { key: "THREE_O_ONE",        name: "🎯 301 Certified",         description: "Win 10 matches at 301",                              icon: "🎯", rarity: "Rare",      category: "Format",  hidden: false, priority: 40, criteriaType: "WINS_301",                 criteriaValue: 10, engineType: "STAT_BASED" , coinReward: 35, packReward: 'SINGLE' },
  { key: "FIVE_O_ONE",         name: "⚡ 501 Specialist",        description: "Win 5 matches at 501",                               icon: "⚡", rarity: "Rare",      category: "Format",  hidden: false, priority: 40, criteriaType: "WINS_501",                 criteriaValue: 5,  engineType: "STAT_BASED" , coinReward: 35, packReward: 'SINGLE' },
  { key: "TREBLE_MASTER",      name: "⚔️ Treble Master",        description: "Win 3 Treble matches",                               icon: "⚔️", rarity: "Rare",     category: "Format",  hidden: false, priority: 40, criteriaType: "TREBLE_WINS",              criteriaValue: 3,  engineType: "STAT_BASED" , coinReward: 35, packReward: 'SINGLE' },
  { key: "WORLD_TOUR",         name: "🌍 World Tour",            description: "Win matches in 4 different game formats",            icon: "🌍", rarity: "Epic",      category: "Format",  hidden: false, priority: 60, criteriaType: "UNIQUE_FORMATS_WON",       criteriaValue: 4,  engineType: "STAT_BASED" , coinReward: 75, packReward: 'SINGLE' },
  { key: "JACK_OF_ALL",        name: "🃏 Jack of All Darts",     description: "Win matches in 6 different game formats",            icon: "🃏", rarity: "Legendary", category: "Format",  hidden: true,  priority: 80, criteriaType: "UNIQUE_FORMATS_WON",       criteriaValue: 6,  engineType: "STAT_BASED" , coinReward: 150, packReward: 'FIVE' },
  // === RIVALRY ===
  { key: "RIVALRY_DEFINED",    name: "🔥 Rivalry Defined",       description: "Play 10 matches against the same opponent",         icon: "🔥", rarity: "Common",    category: "Rivalry", hidden: false, priority: 20, criteriaType: "RIVALRY_MATCH_COUNT",      criteriaValue: 10, engineType: "STAT_BASED" , coinReward: 15 },
  { key: "THE_HUNTER",         name: "🏹 The Hunter",            description: "Beat 6 different opponents",                        icon: "🏹", rarity: "Rare",      category: "Rivalry", hidden: false, priority: 40, criteriaType: "UNIQUE_OPPONENTS_BEATEN",  criteriaValue: 6,  engineType: "STAT_BASED" , coinReward: 35, packReward: 'SINGLE' },
  { key: "CONQUISTADOR",       name: "🗺️ Conquistador",          description: "Beat 10 different opponents — own the whole league", icon: "🗺️", rarity: "Legendary", category: "Rivalry", hidden: false, priority: 80, criteriaType: "UNIQUE_OPPONENTS_BEATEN",  criteriaValue: 10, engineType: "STAT_BASED" , coinReward: 150, packReward: 'FIVE' },
  // === TKDL LEGACY ===
  { key: "TKDL_ORIGINAL",      name: "🏛️ TKDL Original",        description: "Competed in the very first TKDL season (Feb 2026)", icon: "🏛️", rarity: "Rare",     category: "Legacy",  hidden: false, priority: 40, criteriaType: "SEASON_1_PLAYED",          criteriaValue: 1,  engineType: "STAT_BASED" , coinReward: 35, packReward: 'SINGLE' },
  { key: "JUNE_WARRIOR",       name: "☀️ June Warrior",          description: "Win 3 matches in the June 2026 season",             icon: "☀️", rarity: "Common",    category: "Legacy",  hidden: false, priority: 20, criteriaType: "SEASON_WINS_JUNE",         criteriaValue: 3,  engineType: "STAT_BASED" , coinReward: 15 },
  { key: "SEASON_STARTER",     name: "🚀 Season Starter",         description: "Win 3+ matches in any single season",                icon: "🚀", rarity: "Common",    category: "Career",  hidden: false, priority: 20, criteriaType: "SEASON_WINS",              criteriaValue: 3,  engineType: "SEASON_EVENT" , coinReward: 15 },
  { key: "BACK_TO_BACK_TITLE", name: "🔁 Back-to-Back",          description: "Win 2 consecutive season championships",             icon: "🔁", rarity: "Legendary", category: "Legacy",  hidden: false, priority: 80, criteriaType: "CONSECUTIVE_TITLES",       criteriaValue: 1,  engineType: "SEASON_EVENT" , coinReward: 150, packReward: 'FIVE' },
  { key: "PERFECT_SEASON",     name: "💎 Flawless",              description: "Complete an entire season without a single loss",   icon: "💎", rarity: "Mythic",    category: "Legacy",  hidden: true,  priority: 90, criteriaType: "SEASON_UNBEATEN_COUNT",    criteriaValue: 1,  engineType: "SEASON_EVENT" , coinReward: 300, packReward: 'TEN' },
  { key: "CONSISTENT_ELITE",   name: "👑 Consistent Elite",      description: "Finish in the top 3 in 2 or more seasons",         icon: "👑", rarity: "Legendary", category: "Legacy",  hidden: false, priority: 80, criteriaType: "TOP3_SEASON_FINISHES",     criteriaValue: 2,  engineType: "SEASON_EVENT" , coinReward: 150, packReward: 'FIVE' },
  // === STAKES & DRAMA ===
  { key: "ALL_IN_WIN",         name: "🃏 All In",                description: "Win a match staking 20 or more points",             icon: "🎲", rarity: "Rare",      category: "Stakes",  hidden: false, priority: 40, criteriaType: "ALL_IN_WINS",              criteriaValue: 1,  engineType: "MATCH_EVENT" , coinReward: 35, packReward: 'SINGLE' },
  { key: "HIGH_STAKES_LIFE",   name: "🎰 High Stakes Life",      description: "Play 20 matches with 10+ points wagered",          icon: "🎰", rarity: "Epic",      category: "Stakes",  hidden: false, priority: 60, criteriaType: "HIGH_STAKES_MATCHES",      criteriaValue: 20, engineType: "MATCH_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  { key: "DOUBLED_DOWN",       name: "💰 Doubled Down",          description: "Win two consecutive 10+ point stake matches",       icon: "💰", rarity: "Epic",      category: "Stakes",  hidden: true,  priority: 60, criteriaType: "CONSECUTIVE_HIGH_STAKE_WINS", criteriaValue: 2, engineType: "MATCH_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  // === CAREER MILESTONES ===
  { key: "CENTURY_POINTS",     name: "💯 Century",               description: "Win 100 career points total",                      icon: "💯", rarity: "Common",    category: "Career",  hidden: false, priority: 20, criteriaType: "CAREER_POINTS",            criteriaValue: 100, engineType: "STAT_BASED" , coinReward: 15 },
  { key: "TWO_HUNDRED",        name: "🌟 Double Century",        description: "Win 200 career points total",                      icon: "🌟", rarity: "Rare",      category: "Career",  hidden: false, priority: 40, criteriaType: "CAREER_POINTS",            criteriaValue: 200, engineType: "STAT_BASED" , coinReward: 35, packReward: 'SINGLE' },
  { key: "NINE_TO_FIVE_SURVIVOR", name: "🏢 9-to-5 Survivor",   description: "Play 50+ career matches and never be eliminated",   icon: "🏢", rarity: "Epic",      category: "Career",  hidden: false, priority: 60, criteriaType: "CAREER_GAMES",             criteriaValue: 50,  engineType: "STAT_BASED", secondaryCriteria: "NEVER_ELIMINATED", secondaryValue: 1 , coinReward: 75, packReward: 'SINGLE' },
  { key: "POINTS_EMPIRE",      name: "💸 Points Empire",         description: "Accumulate 300 career points won",                 icon: "💸", rarity: "Epic",      category: "Career",  hidden: false, priority: 60, criteriaType: "CAREER_POINTS",            criteriaValue: 300, engineType: "STAT_BASED" , coinReward: 75, packReward: 'SINGLE' },
  // === TESCO HIDDEN ===
  { key: "LUNCH_LEGEND",       name: "🥪 Lunch Break Legend",    description: "Win 3 or more matches in a single day",            icon: "🥪", rarity: "Rare",      category: "Hidden",  hidden: true,  priority: 40, criteriaType: "SAME_DAY_WINS",            criteriaValue: 3,  engineType: "MATCH_EVENT" , coinReward: 35, packReward: 'SINGLE' },
  { key: "KILBIRNIE_LION",     name: "🦁 Kilbirnie Lion",        description: "Win 5 or more matches in a single week",           icon: "🦁", rarity: "Epic",      category: "Hidden",  hidden: true,  priority: 60, criteriaType: "SAME_WEEK_WINS",           criteriaValue: 5,  engineType: "MATCH_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  { key: "FIRST_BLOOD_SEASON", name: "🩸 Season Opener",         description: "Score the very first win of a new season",         icon: "🩸", rarity: "Rare",      category: "Hidden",  hidden: true,  priority: 40, criteriaType: "FIRST_MATCH_SEASON_WIN",   criteriaValue: 1,  engineType: "MATCH_EVENT" , coinReward: 35, packReward: 'SINGLE' },
  // === RECOVERED FROM DEAD CODE ===
  // checkStatAchievements/checkMatchAchievements already computed these
  // (real Elo-diff math, real head-to-head SQL) on every match, but no
  // definition existed for the key they were granting — grantIfNotHas
  // silently no-ops when the key isn't in this array, so all that work ran
  // for nothing, forever. Definitions added so the existing, already-tested
  // computation actually grants something.
  { key: "REGULAR_PLAYER",     name: "📅 Regular",               description: "Play a match in 20+ different weeks",              icon: "📅", rarity: "Rare",      category: "Career",  hidden: false, priority: 40, criteriaType: "ACTIVE_WEEKS",             criteriaValue: 20, engineType: "STAT_BASED" , coinReward: 100, packReward: 'SINGLE' },
  { key: "UNDERDOG_SPECIAL",   name: "🐕 Underdog Special",      description: "Beat an opponent rated 100+ Elo above you",        icon: "🐕", rarity: "Rare",      category: "Career",  hidden: false, priority: 40, criteriaType: "ELO_UPSET_WIN",             criteriaValue: 100, engineType: "MATCH_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  { key: "LUCKY_SOB_MASSIVE",  name: "🍀 Lucky Sob",             description: "Beat an opponent rated 150+ Elo above you",        icon: "🍀", rarity: "Epic",      category: "Hidden",  hidden: true,  priority: 60, criteriaType: "ELO_UPSET_WIN",             criteriaValue: 150, engineType: "MATCH_EVENT" , coinReward: 150, packReward: 'FIVE' },
  { key: "REVERSAL",           name: "🔄 Reversal",              description: "Beat your most-played rival twice in a row",       icon: "🔄", rarity: "Epic",      category: "Rivalry", hidden: false, priority: 60, criteriaType: "RIVAL_WIN_STREAK",         criteriaValue: 2,  engineType: "MATCH_EVENT" , coinReward: 100, packReward: 'SINGLE' },
  { key: "UNBEATABLE_VS_ONE",  name: "🎭 Unbeatable vs. One",    description: "Win 3 in a row against the same opponent this season", icon: "🎭", rarity: "Rare",  category: "Rivalry", hidden: false, priority: 40, criteriaType: "SEASON_RIVAL_STREAK",      criteriaValue: 3,  engineType: "MATCH_EVENT" , coinReward: 75, packReward: 'SINGLE' },
  ...PRACTICE_ACHIEVEMENT_DEFINITIONS,
  ...FORMAT_AND_MEME_ACHIEVEMENT_DEFINITIONS,
  ...MASTER501_ACHIEVEMENT_DEFINITIONS,
  ...BOARD_CURSE_ACHIEVEMENT_DEFINITIONS,
  ...BOSS_BATTLE_ACHIEVEMENT_DEFINITIONS,
  ...SHIFT_WARS_ACHIEVEMENT_DEFINITIONS,
  ...DOUBLES_ACHIEVEMENT_DEFINITIONS,
];

function normGT(gt: string): string {
  const g = (gt ?? "").toLowerCase();
  if (g.includes("cricket"))                                                              return "Cricket";
  if (g.includes("around the world") || g.includes("round the world"))                  return "Around the World";
  if (g.includes("killer"))                                                              return "Killer";
  if (g.includes("shanghai"))                                                            return "Shanghai";
  if (g.includes("bull finish") || g.includes("closest to bull"))                       return "Bull Finish";
  if (g.includes("treble"))                                                              return "Treble";
  if (g.includes("1001"))                                                                return "1001";
  if (g.includes("501"))                                                                 return "501";
  if (g.includes("301") || g.includes("no black") || g.includes("no point black")
    || g.includes("pick a double") || g.includes("double or nothing"))                  return "301";
  return gt.length < 20 ? gt : "Other";
}

/** Points lost by each of the given players within one season (sum of stakes
 *  from matches they lost that season) — powers COLLAPSING/FREEFALL, which
 *  were defined but never actually computed anywhere before this. */
async function getSeasonPointsLost(seasonId: number, playerIds: number[]): Promise<Map<number, number>> {
  if (playerIds.length === 0) return new Map();
  const rows = (await db.execute(sql`
    SELECT loser_id, COALESCE(SUM(stake), 0)::int AS lost
    FROM matches
    WHERE season_id = ${seasonId} AND loser_id = ANY(ARRAY[${sql.join(playerIds.map(id => sql`${id}`), sql`, `)}]::int[])
    GROUP BY loser_id
  `)).rows as { loser_id: number; lost: number }[];
  return new Map(rows.map(r => [r.loser_id, r.lost]));
}

/** True if a player's first N matches played in a season (chronologically)
 *  were all wins — powers ROCKET_START, which was also never computed. */
async function wonFirstNSeasonMatches(playerId: number, seasonId: number, n: number): Promise<boolean> {
  const rows = await db.select().from(matchesTable)
    .where(and(
      eq(matchesTable.seasonId, seasonId),
      or(eq(matchesTable.winnerId, playerId), eq(matchesTable.loserId, playerId))
    ))
    .orderBy(matchesTable.playedAt)
    .limit(n);
  return rows.length === n && rows.every(m => m.winnerId === playerId);
}

/** True if this is the first season this player has ever had a standings row
 *  for — powers RISING_STAR/METEOR ("...in your first season"), which were
 *  also defined but never computed. */
async function isPlayersFirstSeason(playerId: number, seasonId: number): Promise<boolean> {
  const [row] = (await db.execute(sql`
    SELECT COUNT(*)::int AS cnt FROM season_standings WHERE player_id = ${playerId} AND season_id != ${seasonId}
  `)).rows as { cnt: number }[];
  return (row?.cnt ?? 0) === 0;
}

/**
 * GIANT_KILLER / KING_SLAYER / CONQUEROR ("beat a top-ranked player") and
 * COMEBACK_KING ("win 3 matches after losing 2+") were defined in
 * ACHIEVEMENT_DEFINITIONS but had no grant call anywhere in the codebase —
 * nobody could ever earn them no matter what they did. There's no per-match
 * ranking snapshot in this app, so "top-ranked" is approximated as
 * "finished that season ranked this high" — the same season_standings
 * position every other season-scoped achievement here already relies on.
 * Shared between the live per-match check and the retroactive sweep so both
 * apply exactly the same rule against exactly the same match list.
 */
async function checkTopRankedAndComebackAchievements(
  playerId: number,
  allMatches: { winnerId: number; loserId: number; seasonId: number; playedAt: Date | string }[],
): Promise<void> {
  const wins = allMatches.filter(m => m.winnerId === playerId);

  const opponentIds = [...new Set(wins.map(m => m.loserId))];
  if (opponentIds.length > 0) {
    const standingsRows = await db.select({
      seasonId: seasonStandingsTable.seasonId,
      playerId: seasonStandingsTable.playerId,
      position: seasonStandingsTable.position,
    }).from(seasonStandingsTable).where(inArray(seasonStandingsTable.playerId, opponentIds));
    const posOf = new Map(standingsRows.map(r => [`${r.seasonId}:${r.playerId}`, r.position]));

    let top3Wins = 0, top1Wins = 0;
    const uniqueTop5Beaten = new Set<number>();
    for (const m of wins) {
      const pos = posOf.get(`${m.seasonId}:${m.loserId}`);
      if (pos == null) continue;
      if (pos <= 3) top3Wins++;
      if (pos === 1) top1Wins++;
      if (pos <= 5) uniqueTop5Beaten.add(m.loserId);
    }
    if (top3Wins >= 3)             await grantIfNotHas(playerId, "GIANT_KILLER");
    if (top1Wins >= 3)             await grantIfNotHas(playerId, "KING_SLAYER");
    if (uniqueTop5Beaten.size >= 5) await grantIfNotHas(playerId, "CONQUEROR");
  }

  // Comeback King — 3 wins in a row immediately following a losing streak
  // of 2+ (a loss partway through the win streak resets the window; a
  // shorter, 1-loss dip doesn't count as a "slump" to comeback from).
  const chrono = [...allMatches].sort((a, b) => new Date(a.playedAt).getTime() - new Date(b.playedAt).getTime());
  let lossStreak = 0, winStreakAfterSlump = 0, sawSlump = false;
  for (const m of chrono) {
    if (m.winnerId !== playerId) {
      lossStreak++;
      sawSlump = false;
      winStreakAfterSlump = 0;
      continue;
    }
    if (lossStreak >= 2) sawSlump = true;
    lossStreak = 0;
    if (!sawSlump) { winStreakAfterSlump = 0; continue; }
    winStreakAfterSlump++;
    if (winStreakAfterSlump >= 3) { await grantIfNotHas(playerId, "COMEBACK_KING"); break; }
  }
}

export async function retroactiveSweep(): Promise<{ granted: number; playersChecked: number }> {
  const players = await db.select().from(playersTable);
  let totalGranted = 0;

  for (const player of players) {
    const pid    = player.id;
    const before = (await db.select({ id: playerAchievementsTable.id }).from(playerAchievementsTable).where(eq(playerAchievementsTable.playerId, pid))).length;

    // ── 1. Stat-based sweep ─────────────────────────────────────────────────────
    await checkStatAchievements(pid);

    // ── 2. Full match history ───────────────────────────────────────────────────
    const allMatches = await db.select().from(matchesTable)
      .where(or(eq(matchesTable.winnerId, pid), eq(matchesTable.loserId, pid)));
    const wins = [...allMatches]
      .filter(m => m.winnerId === pid)
      .sort((a, b) => new Date(a.playedAt).getTime() - new Date(b.playedAt).getTime());

    await checkTopRankedAndComebackAchievements(pid, allMatches);

    // Detonator — a 100+ point Elo swing win, retroactively from stored matches.
    if (wins.some(m => (m.eloChange ?? 0) >= 100)) await grantIfNotHas(pid, "DETONATOR");

    // TACTICAL/GENIUS — 1st/3rd upset win, counted from the stored
    // was_upset_win flag (see routes/matches.ts). Historical matches from
    // before that column existed are simply false — there's no way to
    // recover points-before-match for them — so this only catches upset
    // wins going forward, same as the live path in checkMatchAchievements.
    const upsetWinsCount = wins.filter(m => m.wasUpsetWin).length;
    if (upsetWinsCount >= 1) await grantIfNotHas(pid, "TACTICAL");
    if (upsetWinsCount >= 3) await grantIfNotHas(pid, "GENIUS");

    // Win streaks (from stored longest)
    if (player.longestWinStreak >= 3)  await grantIfNotHas(pid, "HEAT_CHECK");
    if (player.longestWinStreak >= 5)  await grantIfNotHas(pid, "HOT_STREAK");
    if (player.longestWinStreak >= 7)  await grantIfNotHas(pid, "RED_HOT");
    if (player.longestWinStreak >= 10) { await grantIfNotHas(pid, "INFERNO"); await grantIfNotHas(pid, "PERFECT_RUN"); }
    if (player.longestWinStreak >= 15) await grantIfNotHas(pid, "WARPATH");

    // Stake-based wins
    const hw10W   = wins.filter(m => (m.stake ?? 0) >= 10);
    const hw20W   = wins.filter(m => (m.stake ?? 0) >= 20);
    const hw25W   = wins.filter(m => (m.stake ?? 0) >= 25);
    const hs10All = allMatches.filter(m => (m.stake ?? 0) >= 10);
    if (hw10W.length >= 1)    await grantIfNotHas(pid, "PAY_DAY");
    if (hw25W.length >= 1)    await grantIfNotHas(pid, "HIGH_ROLLER");
    if (hw20W.length >= 1)    await grantIfNotHas(pid, "ALL_IN_WIN");
    if (hw10W.length >= 5)    await grantIfNotHas(pid, "RISK_TAKER");
    if (hw10W.length >= 10)   await grantIfNotHas(pid, "GAMBLER");
    if (hs10All.length >= 20) await grantIfNotHas(pid, "HIGH_STAKES_LIFE");

    // Doubled Down — two consecutive 10+ stake wins
    let consHigh = 0;
    for (const m of wins) {
      if ((m.stake ?? 0) >= 10) { consHigh++; if (consHigh >= 2) { await grantIfNotHas(pid, "DOUBLED_DOWN"); break; } }
      else consHigh = 0;
    }

    // Same opponent wins + rivalry match count
    const oppWins  = new Map<number, number>();
    const oppGames = new Map<number, number>();
    for (const m of wins) oppWins.set(m.loserId, (oppWins.get(m.loserId) ?? 0) + 1);
    for (const m of allMatches) {
      const opp = m.winnerId === pid ? m.loserId : m.winnerId;
      oppGames.set(opp, (oppGames.get(opp) ?? 0) + 1);
    }
    const maxSameOpp = Math.max(0, ...[...oppWins.values()]);
    const maxRivalry = Math.max(0, ...[...oppGames.values()]);
    if (maxSameOpp >= 3)  await grantIfNotHas(pid, "TARGET_LOCKED");
    if (maxSameOpp >= 5)  await grantIfNotHas(pid, "SNAKE");
    // RIVAL_BREAKER was defined but never granted anywhere — same bug as
    // WIN_COLLECTOR/HISTORIAN/SURVIVOR_ELITE above. It's the exact same
    // "wins against one opponent" signal as TARGET_LOCKED/SNAKE, just a
    // higher threshold, so it slots in right beside them.
    if (maxSameOpp >= 10) await grantIfNotHas(pid, "RIVAL_BREAKER");
    if (maxRivalry >= 10) await grantIfNotHas(pid, "RIVALRY_DEFINED");

    // Unique opponents beaten
    const uniqueOpp = new Set(wins.map(m => m.loserId)).size;
    if (uniqueOpp >= 6)  await grantIfNotHas(pid, "THE_HUNTER");
    if (uniqueOpp >= 10) await grantIfNotHas(pid, "CONQUISTADOR");

    // Eliminations
    if (player.eliminationsCount >= 1)  await grantIfNotHas(pid, "ELIMINATOR");
    if (player.eliminationsCount >= 10) await grantIfNotHas(pid, "NIGHTMARE");

    // Format mastery
    const fmtCounts: Record<string, number> = {};
    for (const m of wins) { const t = normGT(m.gameType); fmtCounts[t] = (fmtCounts[t] ?? 0) + 1; }
    const uniqueFmts = Object.keys(fmtCounts).length;
    if ((fmtCounts["Cricket"] ?? 0) >= 5)  await grantIfNotHas(pid, "CRICKET_KING");
    if ((fmtCounts["301"]     ?? 0) >= 10) await grantIfNotHas(pid, "THREE_O_ONE");
    if ((fmtCounts["501"]     ?? 0) >= 5)  await grantIfNotHas(pid, "FIVE_O_ONE");
    if ((fmtCounts["Treble"]  ?? 0) >= 3)  await grantIfNotHas(pid, "TREBLE_MASTER");
    if (uniqueFmts >= 4) await grantIfNotHas(pid, "WORLD_TOUR");
    if (uniqueFmts >= 6) await grantIfNotHas(pid, "JACK_OF_ALL");
    // GAME_HOPPER_10 was defined but never granted — same UNIQUE_FORMATS_WON
    // signal as WORLD_TOUR/JACK_OF_ALL, just the hardest threshold (10 is
    // close to the ceiling normalizeGameType can even produce — see its own
    // comment). GAME_HOPPER_20 asked for a threshold above that ceiling and
    // was retired outright rather than wired up here; see retiredKeys below.
    if (uniqueFmts >= 10) await grantIfNotHas(pid, "GAME_HOPPER_10");

    // TKDL legacy
    const seasonIds = new Set(allMatches.map(m => m.seasonId));
    if (seasonIds.has(1)) await grantIfNotHas(pid, "TKDL_ORIGINAL");
    const juneWins = wins.filter(m => m.seasonId === 3).length;
    if (juneWins >= 3) await grantIfNotHas(pid, "JUNE_WARRIOR");
    const seasonWinCounts: Record<number, number> = {};
    for (const m of wins) { seasonWinCounts[m.seasonId] = (seasonWinCounts[m.seasonId] ?? 0) + 1; }
    if (Object.values(seasonWinCounts).some(c => c >= 3)) await grantIfNotHas(pid, "SEASON_STARTER");

    // Same-day wins
    const winsByDay: Record<string, number> = {};
    for (const m of wins) {
      const day = new Date(m.playedAt).toISOString().split("T")[0];
      winsByDay[day] = (winsByDay[day] ?? 0) + 1;
    }
    if (Object.values(winsByDay).some(c => c >= 3)) await grantIfNotHas(pid, "LUNCH_LEGEND");

    // Same-week wins (Monday-based)
    const winsByWeek: Record<string, number> = {};
    for (const m of wins) {
      const d = new Date(m.playedAt);
      const mon = new Date(d);
      mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      const wk = mon.toISOString().split("T")[0];
      winsByWeek[wk] = (winsByWeek[wk] ?? 0) + 1;
    }
    if (Object.values(winsByWeek).some(c => c >= 5)) await grantIfNotHas(pid, "KILBIRNIE_LION");

    // First win of a new season
    for (const sid of [...seasonIds]) {
      const first = await db.select().from(matchesTable)
        .where(eq(matchesTable.seasonId, sid))
        .orderBy(matchesTable.playedAt)
        .limit(1);
      if (first[0]?.winnerId === pid) { await grantIfNotHas(pid, "FIRST_BLOOD_SEASON"); break; }
    }

    // ── 3. Season standings ──────────────────────────────────────────────────────
    const standings = await db.select().from(seasonStandingsTable).where(eq(seasonStandingsTable.playerId, pid));
    const sortedS   = [...standings].sort((a, b) => a.seasonId - b.seasonId);

    for (const s of standings) {
      const games = s.wins + s.losses;
      if (s.wins >= 15)   await grantIfNotHas(pid, "LONE_WOLF");
      if (s.wins >= 20)   await grantIfNotHas(pid, "STORM_BRINGER");
      if (s.points >= 75)  await grantIfNotHas(pid, "CLIMBER", s.seasonId);
      if (s.points >= 100) await grantIfNotHas(pid, "SHOCKWAVE");
      if (s.points >= 200) await grantIfNotHas(pid, "POINT_THIEF");
      if (s.position <= 3) await grantIfNotHas(pid, "UNBREAKABLE");
      if (games >= 20) await grantIfNotHas(pid, "SURVIVOR_ACH");
      if (games >= 50) await grantIfNotHas(pid, "MOST_ACTIVE", s.seasonId);
      if (s.points > 0 && games >= 10) await grantIfNotHas(pid, "ROCK_SOLID");
      if (s.points > 0 && games >= 15) await grantIfNotHas(pid, "IRON_WALL");
      if (s.points > 0 && games >= 20) await grantIfNotHas(pid, "FORTRESS");

      // Points lost this season — COLLAPSING/FREEFALL
      const lost = (await getSeasonPointsLost(s.seasonId, [pid])).get(pid) ?? 0;
      if (lost >= 50) await grantIfNotHas(pid, "COLLAPSING", s.seasonId);
      if (lost >= 75) await grantIfNotHas(pid, "FREEFALL", s.seasonId);

      // Won their first 3 matches of the season — ROCKET_START
      if (await wonFirstNSeasonMatches(pid, s.seasonId, 3)) await grantIfNotHas(pid, "ROCKET_START", s.seasonId);

      // First-season-only badges — RISING_STAR/METEOR
      if (await isPlayersFirstSeason(pid, s.seasonId)) {
        if (s.points >= 100) await grantIfNotHas(pid, "RISING_STAR");
        if (s.position <= 3) await grantIfNotHas(pid, "METEOR");
      }
    }

    const champSeasons = standings.filter(s => s.isChampion);
    if (champSeasons.length >= 1) await grantIfNotHas(pid, "CROWNED");
    for (const cs of champSeasons) await grantIfNotHas(pid, "MVP", cs.seasonId);
    if (champSeasons.length >= 3)  await grantIfNotHas(pid, "DYNASTY");

    // Back-to-back titles
    for (let i = 1; i < sortedS.length; i++) {
      if (sortedS[i - 1].isChampion && sortedS[i].isChampion) { await grantIfNotHas(pid, "BACK_TO_BACK_TITLE"); break; }
    }
    if (standings.filter(s => s.position <= 3).length >= 2) await grantIfNotHas(pid, "CONSISTENT_ELITE");
    if (standings.some(s => s.losses === 0 && s.wins >= 5)) await grantIfNotHas(pid, "PERFECT_SEASON");

    // Re-check collection achievements
    const [{ total }] = await db.select({ total: count() }).from(playerAchievementsTable).where(eq(playerAchievementsTable.playerId, pid));
    if (total >= 10) await grantIfNotHas(pid, "COLLECTOR");
    if (total >= 25) await grantIfNotHas(pid, "DECORATED");
    if (total >= 50) await grantIfNotHas(pid, "LEGEND");

    const after  = (await db.select({ id: playerAchievementsTable.id }).from(playerAchievementsTable).where(eq(playerAchievementsTable.playerId, pid))).length;
    totalGranted += after - before;

    // ── 4. Shadow bot achievements (practice-based) ──────────────────────────
    const botBefore = (await db.execute(sql`SELECT id FROM shadow_bot_achievements WHERE player_id = ${pid}`)).rows.length;
    await checkAndAwardShadowBotAchievements(pid);
    const botAfter  = (await db.execute(sql`SELECT id FROM shadow_bot_achievements WHERE player_id = ${pid}`)).rows.length;
    totalGranted += botAfter - botBefore;
  }

  return { granted: totalGranted, playersChecked: players.length };
}

export async function seedAchievements(): Promise<void> {
  // Skipped when ACHIEVEMENT_DEFINITIONS hasn't changed since the last start (see seed-gate.ts).
  await seedIfChanged("achievements", ACHIEVEMENT_DEFINITIONS, seedAchievementsNow);
}

async function seedAchievementsNow(): Promise<void> {
  for (const def of ACHIEVEMENT_DEFINITIONS) {
    const [existing] = await db.select({ id: achievementsTable.id })
      .from(achievementsTable)
      .where(eq(achievementsTable.key, def.key));
    const row = {
      key:               def.key,
      name:              def.name,
      description:       def.description,
      icon:              def.icon,
      rarity:            def.rarity,
      category:          def.category,
      hidden:            def.hidden,
      priority:          def.priority,
      criteriaType:      def.criteriaType,
      criteriaValue:     def.criteriaValue,
      engineType:        def.engineType,
      secondaryCriteria: def.secondaryCriteria ?? null,
      secondaryValue:    def.secondaryValue ?? null,
      // These were previously omitted from both insert AND update, so every
      // seeded row's coin_reward sat at the column default (0) forever
      // regardless of what the definition said — the real reward always
      // came from the separate achievement-rewards.ts lookup instead. Now
      // synced too, so the catalog row a trophy detail page reads from
      // actually reflects what the achievement pays out.
      coinReward:        def.coinReward ?? 0,
      packReward:        def.packReward ?? null,
    };
    if (!existing) {
      await db.insert(achievementsTable).values(row);
    } else {
      // Keep existing rows in sync with code on every boot (descriptions,
      // rarities, thresholds, rewards) rather than only ever inserting once
      // and letting the DB drift from ACHIEVEMENT_DEFINITIONS over time —
      // this is exactly what let ASCENDED/UNTOUCHABLE_PLUS's fixes above
      // actually reach a live database instead of just the code.
      await db.update(achievementsTable).set(row).where(eq(achievementsTable.id, existing.id));
    }
  }

  // Retire achievements that were defined but never actually grantable
  // (GHOST, REAPER_SEASONAL, MOMENTUM, ASSASSIN, APOCALYPSE — see the
  // comments above their old spots in ACHIEVEMENT_DEFINITIONS) rather than
  // leaving orphaned rows sitting in the DB forever now that they're gone
  // from the code. Nobody could ever have earned these — no grant call for
  // any of them ever existed — so this is just catalog cleanup, not a data
  // loss risk; the player_achievements delete is a defensive no-op in the
  // normal case.
  const retiredKeys = [
    "GHOST", "REAPER_SEASONAL", "MOMENTUM", "ASSASSIN", "APOCALYPSE",
    // Second wave, found 2026-09-25 — same "defined, never granted" bug,
    // same root causes as the five above:
    // - PREDATOR/CHAOS_AGENT/TOXIC/BLOOD_HUNTER/GRAVE_DIGGER/DOUBLE_TROUBLE
    //   all need per-opponent elimination attribution ("eliminate the SAME
    //   player twice", "eliminate N DIFFERENT players") — matches only ever
    //   stored a lifetime elimination counter with no opponent attached,
    //   exactly the gap ASSASSIN/APOCALYPSE were retired for above.
    // - SHOWMAN needed a "featured match" concept that doesn't exist
    //   anywhere in the app — no match/season table has any such flag.
    // - NEMESIS_RELATIONSHIP was a genuine functional duplicate of
    //   RIVALRY_DEFINED ("play 10 matches against the same opponent") —
    //   already noted as retired-in-spirit in a comment near
    //   RIVALRY_DEFINED's own grant call, but the definition itself was
    //   never actually removed from format-and-meme-achievements.ts.
    "PREDATOR", "CHAOS_AGENT", "TOXIC", "BLOOD_HUNTER", "GRAVE_DIGGER", "DOUBLE_TROUBLE",
    "SHOWMAN", "NEMESIS_RELATIONSHIP",
    // GAME_HOPPER_20 asked for wins across 20 different game types, but
    // normalizeGameType (routes/players.ts) can only ever produce ~10
    // distinct values (Cricket/Around the World/Killer/Shanghai/Bull Finish/
    // Treble/1001/501/301/Other) — mathematically unreachable as defined,
    // unlike GAME_HOPPER_10 (wired up above) which is exactly at that
    // ceiling and genuinely just very hard.
    "GAME_HOPPER_20",
    // Third wave, found 2026-09-25 — same "defined, never granted" bug, and
    // each one turned out to hinge on a genuinely ambiguous or missing
    // product definition rather than a straightforward wiring gap:
    // - FORTRESS_KING/ICE_COLD — see their own removal comments above
    //   (near where they used to sit in ACHIEVEMENT_DEFINITIONS).
    // - COMPLETE_COLLECTOR references a "Sequence" game format that doesn't
    //   exist anywhere in this app (normalizeGameType's ~10 known formats
    //   don't include it), and its ALL_CATEGORIES_WON criteriaType has no
    //   engine implementation to check against.
    // - STREAK_MACHINE/HOT_HAND ("5+/10 win streak") never specify whether
    //   they mean practice mode or career-wide — and either reading is
    //   already covered: PRACTICE_WIN_STREAK_5/10 (practice-achievements.ts)
    //   grant for practice streaks, HOT_STREAK/INFERNO grant for career
    //   streaks. Wiring these up as written would just duplicate one of
    //   those, not add anything new.
    "FORTRESS_KING", "ICE_COLD", "COMPLETE_COLLECTOR", "STREAK_MACHINE", "HOT_HAND",
    // Fourth wave, found 2026-09-25 by a targeted audit of the 6 practice/
    // feature achievement files not yet checked for this bug pattern —
    // practice-achievements.ts came back with 11 dead keys, all investigated
    // (not just assumed) before retiring; see the removal comments where
    // PRACTICE_BIG_FISH/PRACTICE_BIG_FISH_5 and the bot-level/pro-persona
    // block used to sit in practice-achievements.ts for the full reasoning.
    // Short version: the frontend's 170+ counter is a general high-scoring-
    // visit milestone, not specifically a checkout; and which bot level or
    // persona a player faced in practice never reaches the backend at all.
    // board-curse-achievements.ts, boss-battle-achievements.ts,
    // shift-wars-achievements.ts, doubles-achievements.ts, and
    // master501-achievements.ts were all confirmed fully wired — no action
    // needed there.
    "PRACTICE_BIG_FISH", "PRACTICE_BIG_FISH_5",
    "PRACTICE_BOT_LEVEL_5_WINS_1", "PRACTICE_BOT_LEVEL_5_WINS_3", "PRACTICE_BOT_LEVEL_10_WINS_5",
    "PRACTICE_BOT_LEVEL_15_WINS_5", "PRACTICE_BOT_LEVEL_20_WINS_5",
    "PRACTICE_BEAT_LUKE_3", "PRACTICE_BEAT_LUCA_3", "PRACTICE_BEAT_MIKKEL_3", "PRACTICE_BEAT_PERRY_3",
  ];
  const retiredRows = await db.select({ id: achievementsTable.id }).from(achievementsTable)
    .where(inArray(achievementsTable.key, retiredKeys));
  if (retiredRows.length > 0) {
    const ids = retiredRows.map(r => r.id);
    await db.delete(playerAchievementsTable).where(inArray(playerAchievementsTable.achievementId, ids));
    await db.delete(achievementsTable).where(inArray(achievementsTable.key, retiredKeys));
    logger.info({ keys: retiredKeys }, "Retired dead achievements with no grant path");
  }
  // Grants cache the definitions; drop that cache whenever seeding has rewritten them.
  invalidateAchievementDefinitions();
}

export async function checkStatAchievements(playerId: number): Promise<void> {
  const [player] = await db.select().from(playersTable).where(eq(playersTable.id, playerId));
  if (!player) return;

  const wr = player.careerGamesPlayed > 0 ? (player.careerWins / player.careerGamesPlayed) * 100 : 0;

  if (player.careerGamesPlayed >= 1)   await grantIfNotHas(playerId, "FIGHTER");
  if (player.careerWins >= 1)          await grantIfNotHas(playerId, "FIRST_BLOOD");
  if (player.careerGamesPlayed >= 5)   await grantIfNotHas(playerId, "FIGHTER");
  if (player.careerGamesPlayed >= 10)  await grantIfNotHas(playerId, "WARMED_UP");
  if (player.careerGamesPlayed >= 25)  await grantIfNotHas(playerId, "DUELIST");
  if (player.careerGamesPlayed >= 50)  await grantIfNotHas(playerId, "VETERAN");
  if (player.careerGamesPlayed >= 75)  await grantIfNotHas(playerId, "PROFESSIONAL");
  if (player.careerGamesPlayed >= 100) await grantIfNotHas(playerId, "MARATHON");
  if (player.careerGamesPlayed >= 250) await grantIfNotHas(playerId, "MARATHON_250");
  if (player.careerGamesPlayed >= 500) await grantIfNotHas(playerId, "MARATHON_500");
  if (player.careerWins >= 10)         await grantIfNotHas(playerId, "BRONZE_BLOODED");
  if (player.careerWins >= 30)         await grantIfNotHas(playerId, "SILVER_STANDARD");
  if (player.careerWins >= 50)         await grantIfNotHas(playerId, "BREAKTHROUGH");
  if (player.careerWins >= 75)         await grantIfNotHas(playerId, "GOLDEN_ERA");
  if (player.careerWins >= 100)        { await grantIfNotHas(playerId, "IMMORTAL"); await grantIfNotHas(playerId, "SUPERSTAR"); }
  if (player.careerWins >= 200)        await grantIfNotHas(playerId, "HALL_OF_FAME");
  if (player.careerPoints >= 500)      await grantIfNotHas(playerId, "POINT_MASTER");
  if (player.careerPeakElo >= 1050)    await grantIfNotHas(playerId, "ELO_1050");
  if (player.careerPeakElo >= 1200)    await grantIfNotHas(playerId, "ELO_1200");
  if (player.careerPeakElo >= 1300)    await grantIfNotHas(playerId, "ELO_1300");
  if (player.careerPeakElo >= 1400)    await grantIfNotHas(playerId, "ASCENDED");
  // Career points milestones
  if (player.careerPoints >= 100) await grantIfNotHas(playerId, "CENTURY_POINTS");
  if (player.careerPoints >= 200) await grantIfNotHas(playerId, "TWO_HUNDRED");
  if (player.careerPoints >= 300) await grantIfNotHas(playerId, "POINTS_EMPIRE");
  // 9-to-5 Survivor — 50+ games, never eliminated
  if (player.careerGamesPlayed >= 50 && player.eliminationsCount === 0) await grantIfNotHas(playerId, "NINE_TO_FIVE_SURVIVOR");

  if (player.careerGamesPlayed >= 10 && wr >= 60)  await grantIfNotHas(playerId, "BULLSEYE");
  if (player.careerGamesPlayed >= 20 && wr >= 70)  await grantIfNotHas(playerId, "PRECISION");
  if (player.careerGamesPlayed >= 30 && wr >= 75)  await grantIfNotHas(playerId, "SHARPSHOOTER_ACH");
  if (player.careerGamesPlayed >= 50 && wr >= 80)  await grantIfNotHas(playerId, "SNIPER");
  if (player.careerGamesPlayed >= 50 && wr >= 85)  await grantIfNotHas(playerId, "UNTOUCHABLE");
  if (player.careerGamesPlayed >= 100 && wr >= 85) await grantIfNotHas(playerId, "UNTOUCHABLE_PLUS");

  // Check total achievements
  const [{ total }] = await db.select({ total: count() }).from(playerAchievementsTable)
    .where(eq(playerAchievementsTable.playerId, playerId));
  if (total >= 10) await grantIfNotHas(playerId, "COLLECTOR");
  if (total >= 25) await grantIfNotHas(playerId, "DECORATED");
  if (total >= 50) await grantIfNotHas(playerId, "LEGEND");

  // Check LAST_MAN_STANDING — never eliminated career, and the multi-season
  // Career badges below it (WIN_COLLECTOR/HISTORIAN/SURVIVOR_ELITE) — all
  // three were defined in ACHIEVEMENT_DEFINITIONS but had no grant call
  // anywhere, same bug as GIANT_KILLER/KING_SLAYER/CONQUEROR/COMEBACK_KING
  // above. Formulas mirror routes/players.ts's getProgress() exactly
  // (multiSeasonWins/seasonsPlayed/unelimSeasons) so the progress bar and
  // the actual unlock agree.
  {
    const standings = await db.select().from(seasonStandingsTable)
      .where(eq(seasonStandingsTable.playerId, playerId));

    if (player.status !== "ELIMINATED" && player.careerGamesPlayed >= 5) {
      const wasEliminated = standings.some(s => s.points === 0);
      if (!wasEliminated && standings.length > 0) {
        await grantIfNotHas(playerId, "LAST_MAN_STANDING");
      }
    }

    const multiSeasonWins = standings.filter(s => s.wins > 0).length;
    if (multiSeasonWins >= 4) await grantIfNotHas(playerId, "WIN_COLLECTOR");

    const seasonsPlayed = standings.length;
    if (seasonsPlayed >= 3) await grantIfNotHas(playerId, "HISTORIAN");

    const unelimSeasons = standings.filter(s => s.points > 0 && (s.wins + s.losses) >= 5).length;
    if (unelimSeasons >= 5) await grantIfNotHas(playerId, "SURVIVOR_ELITE");
  }

  // REGULAR_PLAYER — played at least once per week for 20+ distinct weeks
  try {
    const [rWeeks] = (await db.execute(sql`
      SELECT COUNT(DISTINCT date_trunc('week', played_at))::int AS weeks
      FROM matches WHERE winner_id = ${playerId} OR loser_id = ${playerId}
    `)).rows as { weeks: number }[];
    if ((rWeeks?.weeks ?? 0) >= 20) await grantIfNotHas(playerId, "REGULAR_PLAYER");
  } catch { /* non-critical */ }

  // MYSTIC — unlock every OTHER hidden achievement (MYSTIC itself is
  // excluded from its own requirement, otherwise it could never be
  // satisfied). Was defined but never checked anywhere before this.
  const totalHidden = ACHIEVEMENT_DEFINITIONS.filter(d => d.hidden && d.key !== "MYSTIC").length;
  if (totalHidden > 0) {
    const [{ hiddenUnlocked }] = await db.select({ hiddenUnlocked: count() })
      .from(playerAchievementsTable)
      .innerJoin(achievementsTable, eq(achievementsTable.id, playerAchievementsTable.achievementId))
      .where(and(
        eq(playerAchievementsTable.playerId, playerId),
        eq(achievementsTable.hidden, true),
        sql`${achievementsTable.key} != 'MYSTIC'`
      ));
    if (hiddenUnlocked >= totalHidden) await grantIfNotHas(playerId, "MYSTIC");
  }

  // ── Practice achievements ────────────────────────────────────────────────────
  await checkPracticeAchievements(playerId);
}

export async function checkMatchAchievements(
  playerId: number,
  opponentId: number,
  isWinner: boolean,
  stake: number,
  loserPointsBefore: number,
  winnerPointsBefore: number,
  loserEliminated: boolean,
  seasonId?: number,
  eloChange?: number,
): Promise<void> {
  const [player] = await db.select().from(playersTable).where(eq(playersTable.id, playerId));
  if (!player) return;

  if (isWinner) {
    // Detonator — a 100+ point Elo swing win. eloChange is optional purely
    // so older call sites that predate this parameter still type-check;
    // every real call site passes it.
    if ((eloChange ?? 0) >= 100) await grantIfNotHas(playerId, "DETONATOR");
    // Win streak based
    if (player.currentWinStreak >= 3)  await grantIfNotHas(playerId, "HEAT_CHECK");
    if (player.currentWinStreak >= 5)  await grantIfNotHas(playerId, "HOT_STREAK");
    if (player.currentWinStreak >= 7)  await grantIfNotHas(playerId, "RED_HOT");
    if (player.currentWinStreak >= 10) { await grantIfNotHas(playerId, "INFERNO"); await grantIfNotHas(playerId, "PERFECT_RUN"); }
    if (player.currentWinStreak >= 15) await grantIfNotHas(playerId, "WARPATH");

    // Stake based
    if (stake >= 10) await grantIfNotHas(playerId, "PAY_DAY");
    if (stake >= 25) await grantIfNotHas(playerId, "HIGH_ROLLER");

    // High stakes tracking — count from match history
    const highStakeWins = await db.select({ id: matchesTable.id }).from(matchesTable)
      .where(and(eq(matchesTable.winnerId, playerId), sql`${matchesTable.stake} >= 10`));
    if (highStakeWins.length >= 5)  await grantIfNotHas(playerId, "RISK_TAKER");
    if (highStakeWins.length >= 10) await grantIfNotHas(playerId, "GAMBLER");

    // Eliminator
    if (loserEliminated) {
      await grantIfNotHas(playerId, "ELIMINATOR");
      if (player.eliminationsCount >= 10) await grantIfNotHas(playerId, "NIGHTMARE");
    }

    // Upset win — winner had fewer points than loser before match.
    // TACTICAL (1st upset win) and GENIUS (3rd upset win) are both counted
    // from the actual was_upset_win flag stored on each match row (set at
    // insert time in this same route), not inferred from whether TACTICAL
    // was already granted — that indirect check made GENIUS fire on the 2nd
    // upset win instead of the 3rd, since TACTICAL is already held after the
    // 1st.
    if (winnerPointsBefore < loserPointsBefore) {
      const upsetWins = await db.select({ id: matchesTable.id }).from(matchesTable)
        .where(and(eq(matchesTable.winnerId, playerId), eq(matchesTable.wasUpsetWin, true)));
      if (upsetWins.length >= 1) await grantIfNotHas(playerId, "TACTICAL");
      if (upsetWins.length >= 3) await grantIfNotHas(playerId, "GENIUS");
    }

    // Phoenix — win with only 1 point left (loser had 1 point before)
    if (loserPointsBefore <= 1) await grantIfNotHas(playerId, "PHOENIX");

    // Underdog wins — based on Elo difference at time of match
    try {
      const [opp] = await db.select().from(playersTable).where(eq(playersTable.id, opponentId));
      if (opp) {
        const eloDiff = (opp.elo ?? 1000) - (player.elo ?? 1000);
        if (eloDiff >= 100) await grantIfNotHas(playerId, "UNDERDOG_SPECIAL");
        if (eloDiff >= 150) await grantIfNotHas(playerId, "LUCKY_SOB_MASSIVE");
      }
    } catch { /* non-critical */ }

    // REVERSAL — beat the opponent you've played most, twice in a row
    try {
      const [rRev] = (await db.execute(sql`
        WITH h2h AS (
          SELECT
            CASE WHEN winner_id = ${playerId} THEN 'W' ELSE 'L' END AS result
          FROM matches
          WHERE (winner_id = ${playerId} AND loser_id = ${opponentId})
             OR (loser_id = ${playerId}  AND winner_id = ${opponentId})
          ORDER BY played_at DESC
          LIMIT 2
        )
        SELECT COUNT(*) FILTER (WHERE result = 'W')::int AS wins FROM h2h
      `)).rows as { wins: number }[];
      if ((rRev?.wins ?? 0) >= 2) await grantIfNotHas(playerId, "REVERSAL");
    } catch { /* non-critical */ }

    // NEMESIS_RELATIONSHIP used to be computed here (10+ games against the
    // same opponent) but that's the exact same condition as RIVALRY_DEFINED
    // below ("Play 10 matches against the same opponent") — a genuine
    // functional duplicate, not a distinct achievement, so it's retired
    // rather than given its own definition. RIVALRY_DEFINED already covers
    // this.

    // UNBEATABLE_VS_ONE — 3+ consecutive wins vs same opponent in current season
    try {
      const [rUB] = (await db.execute(sql`
        SELECT COUNT(*)::int AS cnt FROM (
          SELECT winner_id FROM matches
          WHERE (winner_id = ${playerId} AND loser_id = ${opponentId})
             OR (loser_id  = ${playerId} AND winner_id = ${opponentId})
          ORDER BY played_at DESC
          LIMIT 3
        ) sub WHERE winner_id = ${playerId}
      `)).rows as { cnt: number }[];
      if ((rUB?.cnt ?? 0) >= 3) await grantIfNotHas(playerId, "UNBEATABLE_VS_ONE");
    } catch { /* non-critical */ }

    // Same opponent wins
    // Was `db.select().from(matchesTable)` with no WHERE clause — an
    // unbounded full-table scan of every match ever played by anyone,
    // pulled fresh on every single match win just to look at this one
    // player's opponents. Every downstream use below only ever looks at
    // rows where this player was a participant, so scoping the query here
    // (same pattern retroactiveSweep already uses) is a pure perf fix with
    // no behavior change — and it stops getting slower as league history
    // grows instead of scaling with the whole table forever.
    const allMatches = await db.select().from(matchesTable)
      .where(or(eq(matchesTable.winnerId, playerId), eq(matchesTable.loserId, playerId)));
    await checkTopRankedAndComebackAchievements(playerId, allMatches);
    const opponentCounts = new Map<number, number>();
    for (const m of allMatches) {
      if (m.winnerId === playerId) {
        opponentCounts.set(m.loserId, (opponentCounts.get(m.loserId) ?? 0) + 1);
      }
    }
    for (const [, cnt] of opponentCounts) {
      if (cnt >= 3)  await grantIfNotHas(playerId, "TARGET_LOCKED");
      if (cnt >= 5)  await grantIfNotHas(playerId, "SNAKE");
      if (cnt >= 10) await grantIfNotHas(playerId, "RIVAL_BREAKER");
    }

    // ── Format / rivalry / special achievements ──────────────────────────────
    const playerWins = allMatches.filter(m => m.winnerId === playerId);

    // Format mastery
    const fmtCounts: Record<string, number> = {};
    for (const m of playerWins) { const t = normGT(m.gameType); fmtCounts[t] = (fmtCounts[t] ?? 0) + 1; }
    const uniqueFmts = Object.keys(fmtCounts).length;
    if ((fmtCounts["Cricket"] ?? 0) >= 5)  await grantIfNotHas(playerId, "CRICKET_KING");
    if ((fmtCounts["301"]     ?? 0) >= 10) await grantIfNotHas(playerId, "THREE_O_ONE");
    if ((fmtCounts["501"]     ?? 0) >= 5)  await grantIfNotHas(playerId, "FIVE_O_ONE");
    if ((fmtCounts["Treble"]  ?? 0) >= 3)  await grantIfNotHas(playerId, "TREBLE_MASTER");
    if (uniqueFmts >= 4)  await grantIfNotHas(playerId, "WORLD_TOUR");
    if (uniqueFmts >= 6)  await grantIfNotHas(playerId, "JACK_OF_ALL");
    if (uniqueFmts >= 10) await grantIfNotHas(playerId, "GAME_HOPPER_10");

    // Rivalry
    const uniqueOppBeaten = new Set(playerWins.map(m => m.loserId)).size;
    if (uniqueOppBeaten >= 6)  await grantIfNotHas(playerId, "THE_HUNTER");
    if (uniqueOppBeaten >= 10) await grantIfNotHas(playerId, "CONQUISTADOR");
    const oppGameCounts = new Map<number, number>();
    for (const m of allMatches) {
      if (m.winnerId === playerId || m.loserId === playerId) {
        const opp = m.winnerId === playerId ? m.loserId : m.winnerId;
        oppGameCounts.set(opp, (oppGameCounts.get(opp) ?? 0) + 1);
      }
    }
    if (Math.max(0, ...[...oppGameCounts.values()]) >= 10) await grantIfNotHas(playerId, "RIVALRY_DEFINED");

    // TKDL legacy
    if (allMatches.some(m => (m.winnerId === playerId || m.loserId === playerId) && m.seasonId === 1)) {
      await grantIfNotHas(playerId, "TKDL_ORIGINAL");
    }
    if (playerWins.filter(m => m.seasonId === 3).length >= 3) await grantIfNotHas(playerId, "JUNE_WARRIOR");
    const swc: Record<number, number> = {};
    for (const m of playerWins) { swc[m.seasonId] = (swc[m.seasonId] ?? 0) + 1; }
    if (Object.values(swc).some(c => c >= 3)) await grantIfNotHas(playerId, "SEASON_STARTER");

    // Stakes
    if (stake >= 20) await grantIfNotHas(playerId, "ALL_IN_WIN");
    if (allMatches.filter(m => (m.stake ?? 0) >= 10).length >= 20) await grantIfNotHas(playerId, "HIGH_STAKES_LIFE");

    // Same-day wins (Lunch Legend)
    const wByDay: Record<string, number> = {};
    for (const m of playerWins) { const d = new Date(m.playedAt).toISOString().split("T")[0]; wByDay[d] = (wByDay[d] ?? 0) + 1; }
    if (Object.values(wByDay).some(c => c >= 3)) await grantIfNotHas(playerId, "LUNCH_LEGEND");

    // Same-week wins (Kilbirnie Lion)
    const wByWeek: Record<string, number> = {};
    for (const m of playerWins) {
      const d = new Date(m.playedAt); const mon = new Date(d);
      mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      const wk = mon.toISOString().split("T")[0];
      wByWeek[wk] = (wByWeek[wk] ?? 0) + 1;
    }
    if (Object.values(wByWeek).some(c => c >= 5)) await grantIfNotHas(playerId, "KILBIRNIE_LION");

    // Doubled Down — two consecutive 10+ stake wins
    const sortedPWins = [...playerWins].sort((a, b) => new Date(a.playedAt).getTime() - new Date(b.playedAt).getTime());
    let cH = 0;
    for (const m of sortedPWins) {
      if ((m.stake ?? 0) >= 10) { cH++; if (cH >= 2) { await grantIfNotHas(playerId, "DOUBLED_DOWN"); break; } }
      else cH = 0;
    }
  } else {
    // Loss streak
    if (player.currentLossStreak >= 7) await grantIfNotHas(playerId, "COLD_SNAP");
    // Frozen out — eliminated this season
    if (player.status === "ELIMINATED") await grantIfNotHas(playerId, "FROZEN_OUT");
  }

  await checkStatAchievements(playerId);
}

export async function checkSeasonAchievements(
  seasonId: number,
  sorted: { id: number; seasonWins: number; seasonLosses: number; seasonGamesPlayed: number; points: number; status: string; name: string }[],
  championId: number | null
): Promise<void> {
  if (sorted.length === 0) return;

  const champion = sorted[0];

  // Grant season champion achievements
  if (championId !== null) {
    await grantIfNotHas(championId, "CROWNED");
    await grantIfNotHas(championId, "MVP", seasonId);

    // Dynasty — check if this player has 3 titles
    const prevTitles = await db.select().from(seasonStandingsTable)
      .where(and(eq(seasonStandingsTable.playerId, championId), eq(seasonStandingsTable.isChampion, true)));
    if (prevTitles.length >= 3) await grantIfNotHas(championId, "DYNASTY");
  }

  const pointsLost = await getSeasonPointsLost(seasonId, sorted.map(p => p.id));

  // Per-player seasonal checks
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i];

    // Season points achievements
    if (p.points >= 75)  await grantIfNotHas(p.id, "CLIMBER", seasonId);
    if (p.points >= 100) await grantIfNotHas(p.id, "SHOCKWAVE");
    if (p.points >= 200) await grantIfNotHas(p.id, "POINT_THIEF");

    // Top 3 finish
    if (i < 3) await grantIfNotHas(p.id, "UNBREAKABLE");

    // Season games
    if (p.seasonGamesPlayed >= 20) await grantIfNotHas(p.id, "SURVIVOR_ACH");
    if (p.seasonGamesPlayed >= 50) await grantIfNotHas(p.id, "MOST_ACTIVE", seasonId);

    // Season wins
    if (p.seasonWins >= 3)  await grantIfNotHas(p.id, "SEASON_STARTER");
    if (p.seasonWins >= 15) await grantIfNotHas(p.id, "LONE_WOLF");
    if (p.seasonWins >= 20) await grantIfNotHas(p.id, "STORM_BRINGER");

    // Survived the season (not eliminated)
    if (p.status === "ACTIVE" && p.seasonGamesPlayed >= 10) {
      await grantIfNotHas(p.id, "ROCK_SOLID");
    }
    if (p.status === "ACTIVE" && p.seasonGamesPlayed >= 15) {
      await grantIfNotHas(p.id, "IRON_WALL");
    }
    if (p.status === "ACTIVE" && p.seasonGamesPlayed >= 20) {
      await grantIfNotHas(p.id, "FORTRESS");
    }

    // Eliminated this season
    if (p.status === "ELIMINATED") {
      await grantIfNotHas(p.id, "FROZEN_OUT");
    }

    // Points lost this season — COLLAPSING/FREEFALL (never wired up before)
    const lost = pointsLost.get(p.id) ?? 0;
    if (lost >= 50) await grantIfNotHas(p.id, "COLLAPSING", seasonId);
    if (lost >= 75) await grantIfNotHas(p.id, "FREEFALL", seasonId);

    // Won their first 3 matches of the season — ROCKET_START (never wired up before)
    if (await wonFirstNSeasonMatches(p.id, seasonId, 3)) await grantIfNotHas(p.id, "ROCKET_START", seasonId);

    // First-season-only badges — RISING_STAR/METEOR (never wired up before)
    if (await isPlayersFirstSeason(p.id, seasonId)) {
      if (p.points >= 100) await grantIfNotHas(p.id, "RISING_STAR");
      if (i < 3)            await grantIfNotHas(p.id, "METEOR");
    }
  }
}
