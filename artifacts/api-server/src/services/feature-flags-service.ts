import { db } from "@workspace/db";
import { featureFlagsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

// Feature flag names
export const FEATURES = {
  CARD_SHOP: "card_shop",
  COINS: "coins",
  CARD_CLASH: "card_clash",
  TKDL_LIVE: "tkdl_live",
  NEW_SCORING_UI: "new_scoring_ui",
  CLUBHOUSE: "clubhouse",
  LEAGUE_TARGET: "league_target",
  GAFFER: "gaffer",
  TOUR_CAREER_2: "tour_career_2",
  SHADOW_X01_TESTING_GROUNDS: "shadow_x01_testing_grounds",
  SHADOW_GHOST_RUN: "shadow_ghost_run",
  SHADOW_REHEARSAL: "shadow_rehearsal",
  SHADOW_BOUNTY: "shadow_bounty",
  SHADOW_MONTHLY_REPORT: "shadow_monthly_report",
  SHADOW_DOUBLES: "shadow_doubles",
  SHADOW_PREDICTIONS: "shadow_predictions",
  SHADOW_MIRROR_SEASON: "shadow_mirror_season",
  SHADOW_X01_LIVE: "shadow_x01_live",
  H2H_DEPTH: "h2h_depth",
  MATCH_OF_THE_WEEK: "match_of_the_week",
  GAUNTLET: "gauntlet",
  DICE_DARTS: "dice_darts",
  AIM_RECORDING: "aim_recording",
  CALLER_VOICE: "caller_voice",
  LATE_JOINERS: "late_joiners",
  ONLINE_PLAY: "online_play",
  SHOWDOWN: "showdown",
  SHADOW_CRICKET: "shadow_cricket",
  M501_BOSSES: "m501_bosses",
  M501_CUP: "m501_cup",
  BOSS_EXTRAS: "boss_extras",
  TOURNAMENT_LIVE: "tournament_live",
  CAREER_ACHIEVEMENTS: "career_achievements",
  SCOUTING_REPORTS: "scouting_reports",
  TOURNAMENT_CREATOR: "tournament_creator",
  WRAPPED: "wrapped",
  CLIPS: "clips",
  TRAINING: "training",
  AUTOSCORE_LAB: "autoscore_lab",
  SEASON_STATS: "season_stats",
  TOURNAMENT_CALL_IT: "tournament_call_it",
} as const;

/**
 * Initialize default feature flags
 * Run once on app startup or migration (also re-runnable any time via the
 * admin panel's "Initialize" button — see POST /admin/feature-flags/initialize
 * in routes/settings.ts).
 *
 * This used to check "does the table have ANY rows at all" and bail out
 * entirely if so — which meant that on a production DB already seeded with
 * card_shop/coins/card_clash, adding a brand-new flag here (like tkdl_live)
 * would never actually get inserted, no matter how many times this ran.
 * Each flag is now upserted individually and existing rows are left exactly
 * as an admin has configured them (onConflictDoNothing, not DO UPDATE) —
 * so re-running this is always safe and only ever fills in what's missing.
 */
export async function initializeFeatureFlags() {
  try {
    await db.insert(featureFlagsTable).values([
      {
        featureName: FEATURES.TOURNAMENT_CREATOR,
        enabled: false,
        adminTestMode: true,
        description: "Tournament Creator and Spectator Mode — isolated admin-only preview until explicitly released",
      },
      {
        featureName: FEATURES.SHADOW_X01_TESTING_GROUNDS,
        enabled: false,
        adminTestMode: false,
        description: "Shadow X01 Testing Grounds — isolated admin-only preview of the evidence-aware X01 profile",
      },
      {
        featureName: FEATURES.SHADOW_GHOST_RUN,
        enabled: false,
        adminTestMode: true,
        description: "Ghost Run - race one leg of 501 against your own Shadow (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.SHADOW_REHEARSAL,
        enabled: false,
        adminTestMode: true,
        description: "Rehearsal - warm up against your next opponent's Shadow, then compare with the real match (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.SHADOW_BOUNTY,
        enabled: false,
        adminTestMode: true,
        description: "Shadow Bounty - the week's strongest Shadow; first to beat it claims the Bounty Hunter tag (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.SHADOW_MONTHLY_REPORT,
        enabled: false,
        adminTestMode: true,
        description: "Monthly Shadow Report - how your Shadow changed last month, from measured darts only (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.SHADOW_DOUBLES,
        enabled: false,
        adminTestMode: true,
        description: "Shadow Doubles - you and a teammate's Shadow against a pair of Shadows (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.SHADOW_PREDICTIONS,
        enabled: false,
        adminTestMode: true,
        description: "Shadow Predictions - the Shadows forecast this week's regular pairings, scored against real results (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.H2H_DEPTH,
        enabled: false,
        adminTestMode: true,
        description: "Head-to-head in depth - averages, throw, deciders and best legs from two players' scored meetings (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.MATCH_OF_THE_WEEK,
        enabled: false,
        adminTestMode: true,
        description: "Match of the week - last week's most dramatic singles match on the Hub (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.GAUNTLET,
        enabled: false,
        adminTestMode: true,
        description: "The Gauntlet - best of 3 games (501, Around the World, Cricket) after a bull-up (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.DICE_DARTS,
        enabled: false,
        adminTestMode: true,
        description: "Dice Darts - 301/501/701 in Practice with challenge dice: roll the real dice, tap the side, and the scorer applies it (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.SCOUTING_REPORTS,
        enabled: false,
        adminTestMode: true,
        description: "Scouting Reports - a Darts DNA page per player: play style, numbers against the league, form, best and worst formats, favourite targets and how to beat them (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.CAREER_ACHIEVEMENTS,
        enabled: false,
        adminTestMode: true,
        description: "Career achievements - milestones, tiered tracks and story moments worked out from each save's record (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.TOURNAMENT_LIVE,
        enabled: false,
        adminTestMode: true,
        description: "Tournament spectator mode - a live tournament match (round, night, tie score) on the tournament page and TKDL LIVE, and the champion moment (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.BOSS_EXTRAS,
        enabled: false,
        adminTestMode: true,
        description: "Boss Battle part 4 - a limited-time seasonal boss with earned-only loot, a 3D arena entrance and finishing blow, and a profile shelf (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.M501_CUP,
        enabled: false,
        adminTestMode: true,
        description: "Master 501 Cup - optional run twists for extra points, a weekly Cup table with an earned-only tag, and a profile shelf (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.M501_BOSSES,
        enabled: false,
        adminTestMode: true,
        description: "Master 501 tier bosses - after round 3 of each tier, a match against the tier's Master (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.SHADOW_CRICKET,
        enabled: false,
        adminTestMode: true,
        description: "Cricket Shadow - Shadows play Cricket from the player's aimed Practice darts once there are 60 (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.AIM_RECORDING,
        enabled: false,
        adminTestMode: true,
        description: "Aim recording - Practice per-dart entry records what each dart was aimed at, with a 'Your aim' card on the player page (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.CALLER_VOICE,
        enabled: false,
        adminTestMode: true,
        description: "Recorded caller - a real recorded voice calls scores, finishes and game shots in the X01 scorer; each player switches it on for their device (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.SHADOW_MIRROR_SEASON,
        enabled: false,
        adminTestMode: true,
        description: "Mirror Season - every Shadow plays the month's round robin; step in and play your own Shadow's matches (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.SHADOW_X01_LIVE,
        enabled: false,
        adminTestMode: false,
        description: "Shadow path to live - master switch: players switched on in Testing Grounds get experimental X01 scoring. Off means every Shadow uses its existing profile",
      },
      {
        featureName: FEATURES.TOUR_CAREER_2,
        enabled: false,
        adminTestMode: false,
        description: "Career 2.0 BETA - persistent Career saves and live matches",
      },
      {
        featureName: FEATURES.CARD_SHOP,
        enabled: true,
        adminTestMode: false,
        description: "Card Shop - Players can purchase card packs",
      },
      {
        featureName: FEATURES.COINS,
        enabled: true,
        adminTestMode: false,
        description: "Coins System - Players can earn and spend coins",
      },
      {
        featureName: FEATURES.CARD_CLASH,
        enabled: true,
        adminTestMode: false,
        description: "Card Clash - Full card clash mode and seasonal features",
      },
      {
        featureName: FEATURES.TKDL_LIVE,
        enabled: false,
        adminTestMode: true,
        description: "TKDL LIVE - automated broadcast show (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.NEW_SCORING_UI,
        enabled: false,
        adminTestMode: true,
        description: "New Scoring UI - redesigned party game scoring screens (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.CLIPS,
        enabled: false,
        adminTestMode: true,
        description: "Clips - the board camera saves 180s, 100+ finishes and moments people clip to a league gallery (Neon storage, hard-capped to stay free). Admin preview until switched live",
      },
      {
        featureName: FEATURES.AUTOSCORE_LAB,
        enabled: false,
        adminTestMode: true,
        description: "Autoscore Lab - camera auto-scoring test bench: several detectors run on every dart, players confirm, results show which detector to keep. Admin preview",
      },
      {
        featureName: FEATURES.TRAINING,
        enabled: false,
        adminTestMode: true,
        description: "Training - six new practice games (Two Thirds, Big Fish, Doubles Lock, Catch 40, 121, Matchplay Checkouts), Daily Coach tasks, the Practice Ladder and Monthly Challenges. Admin preview until switched live",
      },
      {
        featureName: FEATURES.SEASON_STATS,
        enabled: false,
        adminTestMode: true,
        description: "Season stats tab - each month's stats for Singles, Doubles, Shift Wars and Showdown (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.TOURNAMENT_CALL_IT,
        enabled: false,
        adminTestMode: true,
        description: "Call it here in tournament matches - end a match that is running too long and save the score as it stands, darts and stats included (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.WRAPPED,
        enabled: false,
        adminTestMode: true,
        description: "TKDL Wrapped - the league's year in review, plus each player's own year (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.CLUBHOUSE,
        enabled: false,
        adminTestMode: true,
        description: "The Clubhouse - each player's 3D darts room (admin preview only until switched live for everyone)",
      },
      {
        featureName: FEATURES.LEAGUE_TARGET,
        enabled: false,
        adminTestMode: true,
        description: "League Target - monthly league-wide goal. Tracks silently in the background; unlocks are only given out once switched on for everyone",
      },
      {
        featureName: FEATURES.GAFFER,
        enabled: false,
        adminTestMode: true,
        description: "The Gaffer - monthly voted-in captain who picks the league's challenge. Runs silently in the background; unlocks only once switched on for everyone",
      },
    ]).onConflictDoNothing({ target: featureFlagsTable.featureName });

    console.log("Feature flags initialized (existing flags left untouched)");
  } catch (error) {
    console.error("Failed to initialize feature flags:", error);
  }
}

/**
 * Check if a feature is available for a user
 */
export async function isFeatureAvailable(featureName: string, isAdmin: boolean = false): Promise<boolean> {
  try {
    const flag = await db
      .select()
      .from(featureFlagsTable)
      .where(eq(featureFlagsTable.featureName, featureName))
      .limit(1);

    if (!flag[0]) {
      return false;
    }

    // If enabled (live for everyone), return true
    if (flag[0].enabled) {
      return true;
    }

    // If admin test mode and user is admin, return true
    if (flag[0].adminTestMode && isAdmin) {
      return true;
    }

    // Otherwise not available
    return false;
  } catch (error) {
    console.error(`Failed to check feature ${featureName}:`, error);
    return false;
  }
}

/**
 * Get all feature flags (admin only)
 */
export async function getAllFeatureFlags() {
  try {
    return await db.select().from(featureFlagsTable).orderBy(featureFlagsTable.featureName);
  } catch (error) {
    console.error("Failed to get feature flags:", error);
    return [];
  }
}

/**
 * Get single feature flag
 */
export async function getFeatureFlag(featureName: string) {
  try {
    const flag = await db
      .select()
      .from(featureFlagsTable)
      .where(eq(featureFlagsTable.featureName, featureName))
      .limit(1);

    return flag[0] || null;
  } catch (error) {
    console.error(`Failed to get feature flag ${featureName}:`, error);
    return null;
  }
}

/**
 * Enable feature for everyone (go live)
 */
export async function enableFeatureForAll(featureName: string): Promise<boolean> {
  try {
    await ensureFlagRow(featureName);
    const result = await db
      .update(featureFlagsTable)
      .set({
        enabled: true,
        adminTestMode: false,
      })
      .where(eq(featureFlagsTable.featureName, featureName));

    // This returned true as long as the query itself didn't throw, even
    // when featureName matched zero rows (a typo, or a flag referenced
    // before initializeFeatureFlags() has ever run on a fresh DB) — the
    // exact "silent no-op with no trace" pattern flagged elsewhere in this
    // codebase: the caller gets {ok:true} and a log line claiming success
    // for a change that never happened.
    if ((result.rowCount ?? 0) === 0) {
      console.error(`Feature ${featureName} not found — no row updated`);
      return false;
    }

    console.log(`Feature ${featureName} enabled for all users`);
    return true;
  } catch (error) {
    console.error(`Failed to enable feature ${featureName}:`, error);
    return false;
  }
}

/**
 * Disable feature for everyone
 */
export async function disableFeature(featureName: string): Promise<boolean> {
  try {
    const result = await db
      .update(featureFlagsTable)
      .set({
        enabled: false,
      })
      .where(eq(featureFlagsTable.featureName, featureName));

    if ((result.rowCount ?? 0) === 0) {
      console.error(`Feature ${featureName} not found — no row updated`);
      return false;
    }

    console.log(`Feature ${featureName} disabled for all users`);
    return true;
  } catch (error) {
    console.error(`Failed to disable feature ${featureName}:`, error);
    return false;
  }
}

/**
 * Set admin test mode (accessible to admin only)
 */
/**
 * A switch the admin Feature Flags panel lists but whose row was never written (the panel showed it, and every
 * button failed with "not found"): make the row, off and admin preview only, so the button can then set it.
 */
async function ensureFlagRow(featureName: string): Promise<void> {
  if (!(Object.values(FEATURES) as string[]).includes(featureName)) return;
  await db.insert(featureFlagsTable).values({ featureName, enabled: false, adminTestMode: true, description: featureName }).onConflictDoNothing();
}
export { ensureFlagRow };

export async function setAdminTestMode(featureName: string, testMode: boolean): Promise<boolean> {
  try {
    await ensureFlagRow(featureName);
    const result = await db
      .update(featureFlagsTable)
      .set({
        adminTestMode: testMode,
        // If enabling admin test mode, disable for everyone else
        enabled: testMode ? false : undefined,
      })
      .where(eq(featureFlagsTable.featureName, featureName));

    if ((result.rowCount ?? 0) === 0) {
      console.error(`Feature ${featureName} not found — no row updated`);
      return false;
    }

    console.log(`Feature ${featureName} admin test mode set to ${testMode}`);
    return true;
  } catch (error) {
    console.error(`Failed to set admin test mode for ${featureName}:`, error);
    return false;
  }
}

/**
 * Get feature status for frontend
 */
export async function getFeatureStatus(featureName: string, isAdmin: boolean = false) {
  const flag = await getFeatureFlag(featureName);

  if (!flag) {
    return {
      available: false,
      liveForAll: false,
      adminTestMode: false,
    };
  }

  return {
    available: flag.enabled || (flag.adminTestMode && isAdmin),
    liveForAll: flag.enabled,
    adminTestMode: flag.adminTestMode,
    isAdmin,
  };
}
