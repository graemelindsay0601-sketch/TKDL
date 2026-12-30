import { CARD_CLASH_BENCHED } from "./card-clash-bench";
import { db } from "@workspace/db";
import { cardDefinitionsTable, cardInventoryTable, cardPityTable, playerCurrencyTable, cardClashMatchesTable, cardClashSeasonsTable, cardClashStandingsTable } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "./logger";
import { FEATURES } from "../services/feature-flags-service";

/**
 * Initialize all card-related tables if they don't exist
 * This ensures the card definitions and related tables are created on first run
 */
export async function initializeCardTables() {
  try {
    logger.info("Initializing card tables...");

    // Create feature_flags table if it doesn't exist
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS feature_flags (
        id SERIAL PRIMARY KEY,
        feature_name TEXT UNIQUE NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT false,
        admin_test_mode BOOLEAN NOT NULL DEFAULT false,
        description TEXT,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    // CREATE TABLE IF NOT EXISTS does not retrofit constraints onto an
    // older table. The upserts below require feature_name to be unique.
    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS feature_flags_feature_name_unique
      ON feature_flags(feature_name)
    `);

    // Card Clash is benched (card-clash-bench.ts): only the tables other features share are set up — Coins
    // (player_currency) and notifications. Card Clash's own tables and column fixes are left alone until it returns.
    if (CARD_CLASH_BENCHED) {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS player_currency (
          id SERIAL PRIMARY KEY,
          player_id INTEGER UNIQUE NOT NULL REFERENCES players(id) ON DELETE CASCADE,
          card_points INTEGER NOT NULL DEFAULT 0,
          lifetime_coins_earned INTEGER NOT NULL DEFAULT 0,
          pack_tokens INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS notifications (
          id SERIAL PRIMARY KEY,
          player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
          type VARCHAR(50) NOT NULL,
          title VARCHAR(255) NOT NULL,
          body TEXT,
          data JSONB,
          read BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);
      logger.info("Card tables: Card Clash benched; shared Coins and notifications tables checked");
      return;
    }

    // Create card_definitions table if it doesn't exist
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS card_definitions (
        id SERIAL PRIMARY KEY,
        card_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        game_mode TEXT NOT NULL,
        card_type TEXT NOT NULL,
        rarity TEXT NOT NULL,
        effect TEXT NOT NULL,
        image_url TEXT,
        enabled BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Create card_inventory table if it doesn't exist (Drizzle schema expects "player_card_inventory")
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS player_card_inventory (
        id SERIAL PRIMARY KEY,
        player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        card_id UUID NOT NULL REFERENCES card_definitions(card_id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(player_id, card_id)
      )
    `);

    // Create card_pity_system table if it doesn't exist (must match schema name)
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS card_pity_system (
        id SERIAL PRIMARY KEY,
        player_id INTEGER NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
        pulls_since_legendary INTEGER NOT NULL DEFAULT 0,
        last_legendary_pull_id INTEGER,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Create player_currency table with correct schema (never drop — that wipes coins)
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS player_currency (
        id SERIAL PRIMARY KEY,
        player_id INTEGER UNIQUE NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        card_points INTEGER NOT NULL DEFAULT 0,
        lifetime_coins_earned INTEGER NOT NULL DEFAULT 0,
        pack_tokens INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Create card_clash_seasons table if it doesn't exist
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS card_clash_seasons (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT true,
        is_locked BOOLEAN NOT NULL DEFAULT false,
        total_matches INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Verify table was created
    try {
      const tableCheck = await db.execute(sql`
        SELECT to_regclass('public.card_clash_seasons') AS table_exists
      `);
      if (tableCheck.rows[0]?.table_exists) {
        logger.info("✓ card_clash_seasons table verified");
      } else {
        logger.warn("⚠️ card_clash_seasons table creation may have failed");
      }
    } catch (e) {
      logger.warn("Could not verify card_clash_seasons table existence");
    }

    // Create card_clash_matches table if it doesn't exist.
    //
    // IMPORTANT: this used to unconditionally run
    // `DROP TABLE IF EXISTS card_clash_matches CASCADE` before every
    // CREATE, labeled "EMERGENCY FIX ... for schema rebuild". That was
    // clearly meant as a one-time correction for a broken schema, but
    // because initializeCardTables() runs on every single server startup,
    // it silently wiped EVERY Card Clash match's history — who played,
    // cards used, points earned, everything — on every deploy or restart,
    // indefinitely. Fixed to the same idempotent IF NOT EXISTS pattern
    // every other table here already uses, so match history now actually
    // persists.
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS card_clash_matches (
        id SERIAL PRIMARY KEY,
        match_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
        season_id INTEGER REFERENCES card_clash_seasons(id) ON DELETE CASCADE,
        game_mode TEXT NOT NULL CHECK (game_mode IN ('X01', 'CRICKET')),
        player_1_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        player_2_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        winner_id INTEGER REFERENCES players(id) ON DELETE CASCADE,
        player_1_equipped_cards JSONB NOT NULL DEFAULT '[]'::jsonb,
        player_2_equipped_cards JSONB NOT NULL DEFAULT '[]'::jsonb,
        cards_used_in_match JSONB NOT NULL DEFAULT '[]'::jsonb,
        player_1_points_earned INTEGER NOT NULL DEFAULT 0,
        player_2_points_earned INTEGER NOT NULL DEFAULT 0,
        is_mock INTEGER NOT NULL DEFAULT 0,
        is_chaos_match BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    // Defensive: add is_chaos_match to any pre-existing table from before this fix.
    try {
      await db.execute(sql`ALTER TABLE card_clash_matches ADD COLUMN IF NOT EXISTS is_chaos_match BOOLEAN NOT NULL DEFAULT false`);
    } catch (e) {
      logger.warn("Could not add is_chaos_match column (may already exist)");
    }
    logger.info("✓ card_clash_matches table verified (not dropped)");

    // Create indexes for performance
    try {
      await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_ccm_player1 ON card_clash_matches(player_1_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_ccm_player2 ON card_clash_matches(player_2_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_ccm_created ON card_clash_matches(created_at)`);
      logger.info("✓ Created indexes for card_clash_matches");
    } catch (e) {
      logger.warn("Could not create indexes (may already exist)");
    }

    // Create card_clash_leaderboard table for all-time stats (no seasons)
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS card_clash_leaderboard (
        player_id INTEGER PRIMARY KEY UNIQUE REFERENCES players(id) ON DELETE CASCADE,
        wins INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        cards_unlocked_count INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    logger.info("✓ card_clash_leaderboard table ready");

    // Card Clash debug/match logs — downloadable from the admin panel so
    // reported issues can be diagnosed from an actual event trace instead
    // of a secondhand description.
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS card_clash_debug_logs (
        id SERIAL PRIMARY KEY,
        player_1_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
        player_2_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
        game_mode TEXT,
        is_chaos_mode BOOLEAN NOT NULL DEFAULT false,
        is_chaos_lab_mode BOOLEAN NOT NULL DEFAULT false,
        log_text TEXT NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_card_clash_debug_logs_created_at ON card_clash_debug_logs(created_at DESC)`);
    logger.info("✓ card_clash_debug_logs table ready");

    // Create notifications table if it doesn't exist
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS notifications (
        id SERIAL PRIMARY KEY,
        player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        type VARCHAR(50) NOT NULL,
        title VARCHAR(255) NOT NULL,
        body TEXT,
        data JSONB,
        read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Create card_clash_standings table if it doesn't exist
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS card_clash_standings (
        id SERIAL PRIMARY KEY,
        season_id INTEGER NOT NULL REFERENCES card_clash_seasons(id) ON DELETE CASCADE,
        player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        card_points INTEGER NOT NULL DEFAULT 0,
        wins INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        cards_owned_count INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(season_id, player_id)
      )
    `);

    // Create indexes — use correct table names, wrap each in try/catch so one failure doesn't abort the rest
    const indexes = [
      sql`CREATE INDEX IF NOT EXISTS idx_card_inventory_player ON player_card_inventory(player_id)`,
      sql`CREATE INDEX IF NOT EXISTS idx_card_inventory_card ON player_card_inventory(card_id)`,
      sql`CREATE INDEX IF NOT EXISTS idx_card_pity_player ON card_pity_system(player_id)`,
      sql`CREATE INDEX IF NOT EXISTS idx_player_currency_player ON player_currency(player_id)`,
      sql`CREATE INDEX IF NOT EXISTS idx_card_clash_matches_season ON card_clash_matches(season_id)`,
      sql`CREATE INDEX IF NOT EXISTS idx_card_clash_standings_season ON card_clash_standings(season_id)`,
      sql`CREATE INDEX IF NOT EXISTS idx_card_clash_standings_player ON card_clash_standings(player_id)`,
    ];
    for (const idx of indexes) {
      try { await db.execute(idx); } catch (e) { logger.warn({ e }, "Index creation skipped (may already exist or column missing)"); }
    }

    // Migrate: Add grid_index column to card_definitions if it doesn't exist
    try {
      await db.execute(sql`ALTER TABLE card_definitions ADD COLUMN IF NOT EXISTS grid_index INTEGER`);
      logger.info("Added grid_index column to card_definitions (or column already exists)");
    } catch (error) {
      logger.warn({ error }, "Could not add grid_index column to card_definitions");
    }

    // Migrate: Add missing columns to card_clash_seasons (added after initial deploy)
    try {
      await db.execute(sql`ALTER TABLE card_clash_seasons ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT false`);
      await db.execute(sql`ALTER TABLE card_clash_seasons ADD COLUMN IF NOT EXISTS total_matches INTEGER NOT NULL DEFAULT 0`);
      logger.info("card_clash_seasons columns verified");
    } catch (error) {
      logger.warn({ error }, "Could not alter card_clash_seasons columns");
    }

    logger.info("Starting to add missing columns to card_clash_matches...");
    
    // Migrate: Add missing columns to card_clash_matches
    // Use Drizzle's sql template literal for raw SQL
    const columnAlters = [
      sql`ALTER TABLE card_clash_matches ADD COLUMN IF NOT EXISTS player_1_equipped_cards JSONB DEFAULT '[]'::jsonb`,
      sql`ALTER TABLE card_clash_matches ADD COLUMN IF NOT EXISTS player_2_equipped_cards JSONB DEFAULT '[]'::jsonb`, 
      sql`ALTER TABLE card_clash_matches ADD COLUMN IF NOT EXISTS cards_used_in_match JSONB DEFAULT '[]'::jsonb`,
      sql`ALTER TABLE card_clash_matches ADD COLUMN IF NOT EXISTS player_1_points_earned INTEGER DEFAULT 0`,
      sql`ALTER TABLE card_clash_matches ADD COLUMN IF NOT EXISTS player_2_points_earned INTEGER DEFAULT 0`,
    ];
    
    logger.info(`About to execute ${columnAlters.length} ALTER statements`);
    
    for (let i = 0; i < columnAlters.length; i++) {
      try {
        logger.info(`Executing ALTER #${i + 1}...`);
        await db.execute(columnAlters[i]);
        logger.info(`✓ Column ALTER #${i + 1} executed successfully`);
      } catch (e: any) {
        logger.warn({ error: e.message, index: i }, `Column ALTER #${i + 1} skipped`);
      }
    }
    
    logger.info("Finished column ALTERs");
    
    // Ensure winner_id is nullable
    try {
      logger.info("Making winner_id nullable...");
      await db.execute(sql`ALTER TABLE card_clash_matches ALTER COLUMN winner_id DROP NOT NULL`);
      logger.info("✓ Made winner_id nullable");
    } catch (e: any) {
      logger.warn({ error: e.message }, "Could not make winner_id nullable (may already be)");
    }
    
    logger.info("card_clash_matches columns verified");

    logger.info("Card tables initialized successfully");
  } catch (error) {
    logger.error({ error }, "Failed to initialize card tables");
    throw error;
  }
}

/**
 * Seed initial currency for a player if they don't have it
 * NEW PLAYERS START WITH 100 COINS
 */
export async function ensurePlayerCurrency(playerId: number) {
  try {
    // Check if player already has currency record
    const existing = await db.execute(sql`
      SELECT id FROM player_currency WHERE player_id = ${playerId}
    `);

    if (existing.rows.length === 0) {
      // Create new currency record with 100 starting coins
      await db.execute(sql`
        INSERT INTO player_currency (player_id, card_points, lifetime_coins_earned) 
        VALUES (${playerId}, 100, 0)
        ON CONFLICT (player_id) DO NOTHING
      `);
      logger.info(`[COINS] Player ${playerId} created with 100 starting coins`);
    }
  } catch (error) {
    logger.error({ error, playerId }, "Failed to ensure player currency");
    // Don't throw - this is not critical for app startup
  }
}

/**
 * Initialize default feature flags if they don't exist
 */
export async function initializeFeatureFlags() {
  try {
    logger.info("Initializing feature flags...");

    const flags = [
      { featureName: "card_shop", description: "Card Shop - Pack purchases and card collection" },
      { featureName: "coins", description: "Coin earning system - Rewards for matches and challenges" },
      { featureName: "card_clash", description: "Card Clash game mode with card collecting, packs, and seasons" },
    ];

    // Insert-only for enabled/admin_test_mode: only `description` is synced
    // on every boot (safe — it's just display text, never an admin's own
    // choice). enabled/admin_test_mode must NEVER be touched once the row
    // exists, or an admin's toggle silently reverts on every server
    // restart — which on a free-tier host that spins down when idle means
    // "reverts basically every time someone comes back to the app after a
    // break," exactly the bug reported: turning card_clash off, then
    // finding it back on after a refresh. (This used to force
    // enabled=true/admin_test_mode=false unconditionally on every boot —
    // fixed here, matching the insert-only pattern TKDL_LIVE already used
    // below.)
    for (const flag of flags) {
      await db.execute(sql`
        INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
        VALUES (${flag.featureName}, true, false, ${flag.description})
        ON CONFLICT (feature_name) DO UPDATE SET
          description = ${flag.description}
      `);
    }

    // TKDL LIVE: seeded the same way — insert-only, never touching
    // enabled/admin_test_mode after the row exists once.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.TKDL_LIVE}, false, true, ${"TKDL LIVE - automated broadcast show (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // New Scoring UI: same insert-only pattern — starts admin-preview-only so
    // Graeme can flip it on for himself from /admin's Feature Flags panel
    // without changing anything other players see until he switches it live.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.NEW_SCORING_UI}, false, true, ${"New Scoring UI - redesigned party game scoring screens (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // The Clubhouse: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.CLUBHOUSE}, false, true, ${"The Clubhouse - each player's 3D darts room (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Ghost Run: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.SHADOW_GHOST_RUN}, false, true, ${"Ghost Run - race one leg of 501 against your own Shadow (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Rehearsal: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.SHADOW_REHEARSAL}, false, true, ${"Rehearsal - warm up against your next opponent's Shadow, then compare with the real match (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Shadow Bounty: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.SHADOW_BOUNTY}, false, true, ${"Shadow Bounty - the week's strongest Shadow; first to beat it claims the Bounty Hunter tag (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Monthly Shadow Report: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.SHADOW_MONTHLY_REPORT}, false, true, ${"Monthly Shadow Report - how your Shadow changed last month, from measured darts only (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Shadow Doubles: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.SHADOW_DOUBLES}, false, true, ${"Shadow Doubles - you and a teammate's Shadow against a pair of Shadows (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Shadow Predictions: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.SHADOW_PREDICTIONS}, false, true, ${"Shadow Predictions - the Shadows forecast this week's regular pairings, scored against real results (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Dice Darts: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.DICE_DARTS}, false, true, ${"Dice Darts - 301/501/701 in Practice with challenge dice: roll the real dice, tap the side, and the scorer applies it (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Head-to-head in depth: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.H2H_DEPTH}, false, true, ${"Head-to-head in depth - averages, throw, deciders and best legs from two players' scored meetings (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Match of the week: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.MATCH_OF_THE_WEEK}, false, true, ${"Match of the week - last week's most dramatic singles match on the Hub (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // The Gauntlet: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.GAUNTLET}, false, true, ${"The Gauntlet - best of 3 games (501, Around the World, Cricket) after a bull-up (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Scouting Reports: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.SCOUTING_REPORTS}, false, true, ${"Scouting Reports - a Darts DNA page per player: play style, numbers against the league, form, best and worst formats, favourite targets and how to beat them (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Career achievements: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.CAREER_ACHIEVEMENTS}, false, true, ${"Career achievements - milestones, tiered tracks and story moments worked out from each save's record (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Tournament spectator mode: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.TOURNAMENT_LIVE}, false, true, ${"Tournament spectator mode - a live tournament match (round, night, tie score) on the tournament page and TKDL LIVE, and the champion moment (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Boss Battle part 4: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.BOSS_EXTRAS}, false, true, ${"Boss Battle part 4 - a limited-time seasonal boss with earned-only loot, a 3D arena entrance and finishing blow, and a profile shelf (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Master 501 Cup: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.M501_CUP}, false, true, ${"Master 501 Cup - optional run twists for extra points, a weekly Cup table with an earned-only tag, and a profile shelf (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Master 501 tier bosses: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.M501_BOSSES}, false, true, ${"Master 501 tier bosses - after round 3 of each tier, a match against the tier's Master (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Cricket Shadow: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.SHADOW_CRICKET}, false, true, ${"Cricket Shadow - Shadows play Cricket from the player's aimed Practice darts once there are 60 (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Aim recording: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.AIM_RECORDING}, false, true, ${"Aim recording - Practice per-dart entry records what each dart was aimed at, with a 'Your aim' card on the player page (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Online play: admin preview first (plus testers the admin picks), same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.ONLINE_PLAY}, false, true, ${"Online play - two players on their own devices: live 501/301, each scores their own visits, board camera between the two devices"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Showdown: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.SHOWDOWN}, false, true, ${"Showdown - two captains drawn each month pick teams over a week (the rest shared out fairly); games between the teams count for the team, separate from league points"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Late joiners: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.LATE_JOINERS}, false, true, ${"Late joiners - let a player into Singles mid-month on points you choose (and onto a Doubles / Shift Wars team); they get a Late joiner badge and their games are left out of the title race"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Recorded caller: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.CALLER_VOICE}, false, true, ${"Recorded caller - a real recorded voice calls scores, finishes and game shots in the X01 scorer; each player switches it on for their device (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Tournament Creator: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.TOURNAMENT_CREATOR}, false, true, ${"Tournament Creator and Spectator Mode — isolated admin-only preview until explicitly released"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Mirror Season: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.SHADOW_MIRROR_SEASON}, false, true, ${"Mirror Season - every Shadow plays the month's round robin; step in and play your own Shadow's matches (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Shadow path to live: master switch, off. Players are switched on one by one in Testing Grounds.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.SHADOW_X01_LIVE}, false, false, ${"Shadow path to live - master switch: players switched on in Testing Grounds get experimental X01 scoring. Off means every Shadow uses its existing profile"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // League Target: runs silently in the background; admins can preview, unlocks only once live for everyone.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.LEAGUE_TARGET}, false, true, ${"League Target - monthly league-wide goal. Tracks silently in the background; unlocks only given out once switched on for everyone"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // The Gaffer: same silent-then-live pattern as League Target.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.GAFFER}, false, true, ${"The Gaffer - monthly voted-in captain who picks the league's challenge. Runs silently in the background; unlocks only once switched on for everyone"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Career starts Hidden. Never overwrite an administrator's staged choice.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.TOUR_CAREER_2}, false, false, 'Career 2.0 BETA - persistent Career saves and live matches')
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // Season stats tab: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.SEASON_STATS}, false, true, ${"Season stats tab - each month's stats for Singles, Doubles, Shift Wars and Showdown (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    // "Call it here" in tournament matches: admin preview first, same insert-only pattern.
    await db.execute(sql`
      INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${FEATURES.TOURNAMENT_CALL_IT}, false, true, ${"Call it here in tournament matches - end a match that is running too long and save the score as it stands, darts and stats included (admin preview only until switched live for everyone)"})
      ON CONFLICT (feature_name) DO NOTHING
    `);

    logger.info("Feature flags initialized successfully");
  } catch (error) {
    logger.error({ error }, "Failed to initialize feature flags");
    // Don't throw - this is not critical
  }
}

/**
 * Initialize the featured card shop tables (featured_card_shop, shop_purchase_history).
 *
 * These tables were defined in the Drizzle schema and had a migration function
 * written for them (lib/db/src/migrations/featured-card-shop.ts), but that
 * function was never actually called anywhere in the app's startup sequence —
 * and it also had a broken relative import that meant it couldn't have run
 * successfully even if it had been wired in. That's the real root cause of the
 * featured shop always appearing empty: the table itself likely never existed
 * in production, so every insert/select against it silently failed and got
 * swallowed by the "non-critical" try/catch around rotateFeatureCards() in
 * app.ts's init().
 */
export async function initializeFeaturedCardShopTables() {
  try {
    logger.info("Initializing featured card shop tables...");

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS featured_card_shop (
        id SERIAL PRIMARY KEY,
        card_id INTEGER NOT NULL REFERENCES card_definitions(id),
        slot_number INTEGER NOT NULL,
        price_coins INTEGER NOT NULL,
        rotation_date TIMESTAMP WITH TIME ZONE NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS shop_purchase_history (
        id SERIAL PRIMARY KEY,
        player_id INTEGER NOT NULL REFERENCES players(id),
        card_id INTEGER NOT NULL REFERENCES card_definitions(id),
        slot_number INTEGER NOT NULL,
        price_coins INTEGER NOT NULL,
        purchased_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const indexes = [
      sql`CREATE INDEX IF NOT EXISTS idx_featured_card_shop_rotation_date ON featured_card_shop(rotation_date)`,
      sql`CREATE INDEX IF NOT EXISTS idx_featured_card_shop_is_active ON featured_card_shop(is_active)`,
      sql`CREATE INDEX IF NOT EXISTS idx_shop_purchase_history_player_id ON shop_purchase_history(player_id)`,
      sql`CREATE INDEX IF NOT EXISTS idx_shop_purchase_history_purchased_at ON shop_purchase_history(purchased_at)`,
    ];
    for (const idx of indexes) {
      try { await db.execute(idx); } catch (e) { logger.warn({ e }, "Featured shop index creation skipped (may already exist)"); }
    }

    logger.info("Featured card shop tables initialized successfully");
  } catch (error) {
    logger.error({ error }, "Failed to initialize featured card shop tables");
    // Don't throw — featured shop is not critical for app startup
  }
}
