import { undoWaiting } from "./lib/practice-undo";
import { ensureGameLog } from "./lib/game-log-db";
import { addMissingCareerColumns, driftCount, findCareerSchemaDrift } from "./db/career-schema-drift.ts";
import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import { bandwidthMeter, meterDatabase } from "./lib/bandwidth-meter";
import { activityMeter } from "./lib/quiet-db";
import rateLimit from "express-rate-limit";
import path from "path";
import pinoHttp from "pino-http";
import session from "express-session";
import connectPg from "connect-pg-simple";
import router, { initializeCardClashSchema } from "./routes";
import { logger } from "./lib/logger";
import { getStartupStatus } from "./lib/startup-state";
import { ensureSchemaMigrationLedger, loadCompletedSchemaMigrations, markSchemaMigrationComplete } from "./lib/deployment-bootstrap";
import {CAREER_CONTENT_UPGRADE_A9_V1,upgradeCareerContentA9V1} from "./db/migrations/upgrade_career_content_a9_v1.ts";
import { seedAchievements } from "./lib/achievements";
import { maybeAutoResetLeagueSeasons, initializeSeasonResetScheduler } from "./lib/seasonReset";
import { addLeaguesTable } from "./db/migrations/add_leagues_table";
import { addSettingsLeagueId } from "./db/migrations/add_settings_league_id";
import { getDefaultLeagueId } from "./lib/currentLeague";
import { addPerformanceIndexes } from "./db/migrations/add_performance_indexes";
import { addPerformanceIndexes2 } from "./db/migrations/add_performance_indexes_2";
import { addPerformanceIndexes3 } from "./db/migrations/add_performance_indexes_3";
import { addPerformanceIndexes4 } from "./db/migrations/add_performance_indexes_4";
import { addPerformanceIndexes5 } from "./db/migrations/add_performance_indexes_5";
import { addPerformanceIndexes6 } from "./db/migrations/add_performance_indexes_6";
import { relaxAdminAnnouncementsAdminId } from "./db/migrations/relax_admin_announcements_admin_id";
import { ensureAdminAuditTable } from "./lib/adminAudit";
import { seedTourSystem } from "./lib/tourSeed";
import { createCareerSaves } from "./db/migrations/create_career_saves";
import { createCareerWorld } from "./db/migrations/create_career_world";
import {createCareerSponsorshipFoundation} from "./db/migrations/create_career_sponsorship_foundation.ts";
import { createShadowObservations, SHADOW_OBSERVATIONS_SB21A } from "./db/migrations/create_shadow_observations_sb21a";
import { createCareerCalendar } from "./db/migrations/create_career_calendar";
import { createCareerFinance } from "./db/migrations/create_career_finance";
import { createCareerSPHCommercial } from "./db/migrations/create_career_sph_commercial.ts";
import { createCareerSponsorJourneysSPB } from "./db/migrations/create_career_sponsor_journeys_spb";
import { createCareerSponsorJourneysSPB3 } from "./db/migrations/create_career_sponsor_journeys_spb3.ts";
import { upgradeCareerSponsorRoundsSPB4 } from "./db/migrations/upgrade_career_sponsor_rounds_spb4.ts";
import { createCareerFinanceSPC } from "./db/migrations/create_career_finance_spc.ts";
import { createCareerSponsorHQSPD } from "./db/migrations/create_career_sponsor_hq_spd.ts";
import { createCareerNpcSponsorMarketSPF } from "./db/migrations/create_career_npc_sponsor_market_spf.ts";
import { addContractConcludedSponsorEventSPE1 } from "./db/migrations/add_contract_concluded_sponsor_event_spe1.ts";
import { addScheduledSponsorRenewalsSPE1B } from "./db/migrations/add_scheduled_sponsor_renewals_spe1b.ts";
import { createCareerSponsorContractActionsSPE2 } from "./db/migrations/create_career_sponsor_contract_actions_spe2.ts";
import { createCareerSporting } from "./db/migrations/create_career_sporting";
import { addCareerWdfPointsSource } from "./db/migrations/add_career_wdf_points_source.ts";
import { addCareerRankingContributionUnits } from "./db/migrations/add_career_ranking_contribution_units.ts";
import { repairCareerSchema, syncCareerEventDefinitions } from "./db/migrations/repair_career_schema";
import { createCareerGoals } from "./db/migrations/create_career_goals";
import { addCareerDartCastFocus } from "./db/migrations/add_career_dartcast_focus";
import { addCareerMainGoal } from "./db/migrations/add_career_main_goal";
import { createCareerLife } from "./db/migrations/create_career_life";
import { createCareerLegacy } from "./db/migrations/create_career_legacy";
import { ensureCardClashAchievementTables } from "./lib/card-clash-achievements";
import { seedNotificationTables, initializeNotificationPreferences } from "./lib/notificationsMigration";
import { initializeInterviewDeskTables, seedInterviewQuestionBank } from "./lib/interviewDeskMigration";
import { addPlayerAvatarImage } from "./db/migrations/add_player_avatar_image";
import { addDirectMessagePhotoImage } from "./db/migrations/add_direct_message_photo_image";
import { addCommunityPostPhotoImage } from "./db/migrations/add_community_post_photo_image";
import { addCommunityPostPin } from "./db/migrations/add_community_post_pin";
import { addCommunityPostMentions } from "./db/migrations/add_community_post_mentions";
import { addCommunityPostBookmarks } from "./db/migrations/add_community_post_bookmarks";
import { addCommunityPostRsvps } from "./db/migrations/add_community_post_rsvps";
import { addCommunityPolls } from "./db/migrations/add_community_polls";
import { addPracticeSessionAttempts } from "./db/migrations/add_practice_session_attempts";
import { initializeCardTables, initializeFeatureFlags, initializeFeaturedCardShopTables } from "./lib/cardTablesMigration";
import { addFavoritesColumn } from "./db/migrations/add_favorites";
import { apiRateLimit } from "./middleware/apiRateLimit";
import { addAchievementRewards } from "./db/migrations/add_achievement_rewards";
import { addAchievementSeasonColumn } from "./db/migrations/add_achievement_season_column";
import { addSeasonLeagueType } from "./db/migrations/add_season_league_type";
import { addLastSeenBroadcastEditionColumn } from "./db/migrations/add_last_seen_broadcast_edition";
import { backfillCurrentStreaks } from "./db/migrations/backfill_current_streaks";
import { addCosmeticsTables } from "./db/migrations/add_cosmetics_tables";
import { addEquippedCosmeticsColumns } from "./db/migrations/add_equipped_cosmetics";
import { addBannerFrameCosmeticColumns } from "./db/migrations/add_banner_frame_cosmetics";
import { addGlowCosmeticColumn } from "./db/migrations/add_glow_cosmetic";
import { addResultThemeCosmeticColumn } from "./db/migrations/add_result_theme_cosmetic";
import { addBubbleColorCosmeticColumn } from "./db/migrations/add_bubble_color_cosmetic";
import { addCosmeticPurchasableFlag } from "./db/migrations/add_cosmetic_purchasable_flag";
import { addCurrencyTransactionsTable } from "./db/migrations/add_currency_transactions_table";
import { addAvatarBadgeLeaderboardTagCosmeticColumns } from "./db/migrations/add_avatar_badge_leaderboard_tag_cosmetics";
import { addWave2CosmeticColumns } from "./db/migrations/add_wave2_cosmetics";
import { addWave3CosmeticColumns } from "./db/migrations/add_wave3_cosmetics";
import { addWave4CosmeticColumns } from "./db/migrations/add_wave4_cosmetics";
import { addFeaturedStatKeyColumn } from "./db/migrations/add_featured_stat_key";
import { addDartsSetupColumn } from "./db/migrations/add_darts_setup";
import { addMatchSpotlightOverride } from "./db/migrations/add_match_spotlight_override";
import { addMatchPosters } from "./db/migrations/add_match_posters";
import { extendMatchPostersResultMedia } from "./db/migrations/extend_match_posters_result_media";
import { addMatchPostersGameType } from "./db/migrations/add_match_posters_game_type";
import { addWave5CosmeticColumns } from "./db/migrations/add_wave5_cosmetics";
import { addWave6CosmeticColumns } from "./db/migrations/add_wave6_cosmetics";
import { addPlayerRankSnapshotsTable } from "./db/migrations/add_player_rank_snapshots";
import { seedCosmeticDefinitions } from "./services/cosmetics-service";
import { addLastSeenHubAtColumn } from "./db/migrations/add_last_seen_hub_at";
import { addPendingPushNotifications } from "./db/migrations/add_pending_push_notifications";
import { addSelfPlayUnlocks } from "./db/migrations/add_self_play_unlocks";
import { addCombinedMatchesTables } from "./db/migrations/add_combined_matches";
import { addMultiMatchesTables } from "./db/migrations/add_multi_matches";
import { addAccountAccentCosmeticColumn } from "./db/migrations/add_account_accent_cosmetic";
import { seedSelfPlayUnlockDefinitions } from "./services/self-play-unlocks-service";
import { createCardClashPlayerSettingsTable } from "./db/migrations/create_card_clash_player_settings";
import { up as createCardClashFavoritesTable } from "./db/migrations/add_card_clash_favorites";
import { addDailyChallengeKeyColumn } from "./db/migrations/add_daily_challenge_key";
import { addLongestLossStreakColumn } from "./db/migrations/add_longest_loss_streak";
import { addCareerBiggestPointsFallColumn } from "./db/migrations/add_career_biggest_points_fall";
import { addTimesEliminatedColumn } from "./db/migrations/add_times_eliminated";
import { addMatchWasUpsetWinColumn } from "./db/migrations/add_match_was_upset_win";
import { addTkdlLiveBroadcastTables } from "./db/migrations/add_tkdl_live_broadcast";
import { addBroadcastStorySeasonId } from "./db/migrations/add_broadcast_story_season_id";
import { backfillBroadcastStorySeasonId } from "./db/migrations/backfill_broadcast_story_season_id";
import { addSeasonBroadcastReviewedAt } from "./db/migrations/add_season_broadcast_reviewed_at";
import { addFeatureSpotlights } from "./db/migrations/add_feature_spotlights";
import { addBroadcastAdminBuildLock } from "./db/migrations/add_broadcast_admin_build_lock";
import { addPracticeSessionIdempotencyKey } from "./db/migrations/add_practice_session_idempotency_key";
import { addSeasonStandingsUnique } from "./db/migrations/add_season_standings_unique";
import { addSeasonalQuestsUnique } from "./db/migrations/add_seasonal_quests_unique";
import { addWeeklyChallengeYear } from "./db/migrations/add_weekly_challenge_year";
import { addSeasonResetLock } from "./db/migrations/add_season_reset_lock";
import { addUsersPlayerIdUnique } from "./db/migrations/add_users_player_id_unique";
import { addUsersScorerStyle } from "./db/migrations/add_users_scorer_style";
import { fixFeb2026Tiebreak } from "./db/migrations/fix_feb_2026_tiebreak";
import { createTeamMatchPlayers } from "./db/migrations/create_team_match_players";
import { resetClassicScorerChoice } from "./db/migrations/reset_classic_scorer_choice";
import { syncPlayerNamesOnce } from "./db/migrations/sync_player_names";
import { fixGameDescriptionsOnce } from "./db/migrations/fix_game_descriptions";
import { fixTacticsDescriptionOnce } from "./db/migrations/fix_tactics_description";
import { TEAM_LEADERSHIP_EFFECTIVE_DATE } from "./lib/shift-wars-season-name";
import { addMatchParticipantDeltas } from "./db/migrations/add_match_participant_deltas";
import { addDoublesMatchDeltas } from "./db/migrations/add_doubles_match_deltas";
import { addShiftWarsMatchSeason } from "./db/migrations/add_shift_wars_match_season";
import { addIntegrityReviewAcknowledgements } from "./db/migrations/add_integrity_review_acknowledgements";
import { addPostMatchIdempotency } from "./db/migrations/add_post_match_idempotency";
import { addMatchResultIdempotencyKeys } from "./db/migrations/add_match_result_idempotency";
import { addTournamentSpectatorFoundation, addTournamentNights, addTournamentGamePerNight, addTournamentSets } from "./db/migrations/add_tournament_spectator_foundation";
import { seedChristmasKnockout2026 } from "./db/migrations/seed_christmas_knockout_2026";
import { switchOnAimRecording } from "./db/migrations/switch_on_aim_recording";
import { switchOnShadowFeatures } from "./db/migrations/switch_on_shadow_features";
import { addM501Cup } from "./db/migrations/add_m501_cup";
import { seedBroadcastSettings } from "./broadcast/config";
import { seedCardDefinitions } from "./services/card-definitions-service";
import { challengeService } from "./services/challenge-service";
import { initializeCoachTipsScheduler } from "./services/coachTipsScheduler";
import { initializeCareerReminderScheduler } from "./services/careerReminderScheduler";
import { initializeRankSnapshotScheduler } from "./services/rankSnapshotScheduler";
import { initializePushBatchScheduler } from "./services/pushBatchScheduler";
import { initializeFeaturedCardScheduler } from "./services/featured-card-shop-service";
import { CARD_CLASH_BENCHED } from "./lib/card-clash-bench";
import { initializeCommunityTopPostScheduler } from "./services/communityTopPostScheduler";
import { initializeRoundupScheduler } from "./lib/community-roundup";
import { initializeOcheExtrasScheduler } from "./lib/oche-extras-db";
import { initializeShadowCupScheduler } from "./lib/shadow-cup-db";
import { initializeM501CupScheduler } from "./lib/m501-cup-db";
import { backfillMatchLegs } from "./lib/match-legs-db";
import { initializeShadowLadderScheduler } from "./lib/shadow-ladder-db";
import { initializeShadowLegendsScheduler } from "./lib/shadow-extras-db";
import { ensureBossRewards } from "./lib/boss-rewards-db";
import { ensureCurseRun } from "./lib/board-curse-run-db";
import { initializeCurseLeagueScheduler } from "./lib/board-curse-social-db";
import { initializeRivalSeriesScheduler } from "./lib/rival-series-db";
import { initializeGrudgeScheduler } from "./lib/grudge-db";
import { initializeRivalryMomentsScheduler } from "./lib/rivalry-moments-db";
import { initializeCardMasteryScheduler } from "./lib/card-mastery-db";
import { initializeProfileLevelScheduler } from "./lib/profile-level-db";
import { initializeSeasonAwardsScheduler, refreshSeasonAwardWording } from "./lib/season-awards-db";
import { initializeBossEventsScheduler } from "./lib/boss-events-db";
import webpush from "web-push";
import { seedTitles, sweepAllPlayerTitles } from "./lib/titles";
import bcrypt from "bcryptjs";
import { db, pool } from "@workspace/db";
import { playersTable, seasonsTable, matchesTable, seasonStandingsTable, settingsTable, gameTypesTable, usersTable } from "@workspace/db";
import { eq, count, sql } from "drizzle-orm";

// Configure VAPID keys for push notifications
//
// This hardcoded "mailto:support@tkdl.local" subject — not the real
// VAPID_EMAIL env var render.yaml has always asked for — is the actual
// root cause behind push notifications failing on Apple's endpoint with
// "BadJwtToken" (confirmed against real production logs, and matches a
// well-documented class of bug: Apple validates the VAPID JWT's "sub"
// claim strictly and rejects reserved/non-routable TLDs like .local or
// .invalid, where Google's FCM is far more lenient and doesn't care).
// The configured VAPID_EMAIL (a real mailto: address) was correct the
// whole time — it just never actually got used. Now requiring all three
// values together, matching this app's own existing all-or-nothing
// pattern, so a missing VAPID_EMAIL fails loud instead of silently
// falling back to another bad placeholder subject.
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_EMAIL) {
  webpush.setVapidDetails(
    process.env.VAPID_EMAIL,
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
  logger.info("Push notification VAPID keys configured");
} else {
  logger.warn("VAPID keys not configured (need VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_EMAIL all set) - push notifications will not work");
}

// Every admin-only action in the app (from the /admin page and every Card
// Clash/challenges/playoff admin panel) is now gated by ONE check: the
// session flag set by POST /admin/verify-pin in routes/admin.ts, which
// compares against ADMIN_PIN. If that env var isn't set on the server, it
// silently falls back to a default PIN ("0601") that's easy to guess and
// was previously hardcoded in the shipped frontend bundle — so this is
// loud on purpose. Doesn't block startup (an admin lockout on a busy
// league night is worse than a weak default for now), but should be fixed.
if (!process.env.ADMIN_PIN) {
  logger.warn("ADMIN_PIN env var is not set — admin access is falling back to the default PIN. Set a real ADMIN_PIN in Render's environment settings.");
}

const app: Express = express();
// Bandwidth: compress every compressible response here (JSON, HTML, JS, CSS) instead of relying on the platform's
// proxy. A Career calendar season is ~12 MB of JSON raw and ~0.6 MB gzipped. Images are already compressed and skipped.
// If the proxy compresses too it sees Content-Encoding and leaves the body alone.
// Bandwidth meter first, so it counts the compressed bytes that actually go out (admin: /api/admin/bandwidth).
app.use(bandwidthMeter);
// Counts a person using the app, so background jobs run only then and Neon can sleep (lib/quiet-db.ts).
app.use(activityMeter);
app.use(compression({ threshold: 1024 }));
const frontendDist = process.env.FRONTEND_DIST
  ?? path.resolve(process.cwd(), "artifacts/tkdl/dist/public");

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) { return { id: req.id, method: req.method, url: req.url?.split("?")[0] }; },
      res(res) { return { statusCode: res.statusCode }; },
    },
  }),
);

// This endpoint deliberately sits before sessions, rate limits and every
// database-backed route. Render can therefore hand the browser the built SPA
// as soon as Node opens its port, while main.tsx waits here until all routes
// needed for scoring and standings are safe to use.
app.get("/api/local-preview/identity", (_req, res) => {
  if (process.env.TKDL_ENVIRONMENT !== "local-development" || process.env.NODE_ENV === "production") {
    res.sendStatus(404);
    return;
  }
  res.json({ service: "tkdl-api", environment: "local-development", port: Number(process.env.PORT) });
});

app.get("/api/startup", (_req, res) => {
  const status = getStartupStatus();
  res.status(status.phase === "failed" ? 500 : 200).json(status);
});

app.use("/api", (req, res, next) => {
  if (req.path === "/startup") return next();
  const status = getStartupStatus();
  if (status.ready) return next();
  res.set("Retry-After", "2");
  res.status(503).json({ error: "TKDL is starting", startup: status });
});

// Static assets do not need a session or a database connection. Serving them
// before express-session is especially important on a Render cold start: a
// returning browser sends its session cookie with `/`, and the old order made
// even index.html wait for Postgres before the wake screen could appear.
if (process.env.NODE_ENV === "production") {
  app.use(express.static(frontendDist, {
    setHeaders(res, filePath) {
      if (/\/(service-worker|sw)\.js$/i.test(filePath.replaceAll("\\", "/"))) {
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      } else if (/\.(js|css|png|jpg|gif|svg|woff|woff2|ttf|eot)$/i.test(filePath)) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      } else if (/\.(webp|avif|jpeg|glb|mp3|ogg|wav|m4a|webm|mp4)$/i.test(filePath)) {
        // Bandwidth: most Career / Card Clash art is .webp and had no cache rule, so browsers asked again every
        // visit and re-downloaded everything after each deploy. Their names are not content-hashed, so 30 days
        // (not immutable): a replaced image still reaches players within a month.
        res.setHeader("Cache-Control", "public, max-age=2592000");
      }
    },
  }));
  app.use((req, res, next) => {
    const status = getStartupStatus();
    if (status.ready || req.method !== "GET" || req.path.startsWith("/api/")) return next();
    const lastSegment = req.path.split("/").pop() ?? "";
    if (lastSegment.includes(".")) return res.status(404).end();
    res.sendFile(path.join(frontendDist, "index.html"));
  });
}

// PERFORMANCE: Cache static assets in browser (prevents re-download)
// Mobile users benefit massively - no re-download on page reload
// Note: responses are compressed by the compression() middleware registered first (see above).
app.use((req, res, next) => {
  // Service worker scripts must never get the long-lived immutable
  // treatment below, even though the filename ends in .js — unlike the
  // content-hashed bundles this rule exists for, service-worker.js (and
  // the unused sw.js leftover) keep the SAME filename across every deploy,
  // so a browser that's cached one immutably has no reason to ever ask for
  // a new one again. That's a real way for a player's browser to get
  // stuck running a months-old service worker (and the stale asset cache
  // it was written to keep) indefinitely — confirmed live: this exact
  // pattern left a test browser serving a service worker/cache pair from
  // a since-replaced deploy, well past when a normal reload should have
  // picked up the current one.
  if (/\/(service-worker|sw)\.js$/i.test(req.path)) {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  }
  // Cache static files for 1 year (use hash in filename for cache busting)
  else if (req.url.match(/\.(js|css|png|jpg|gif|svg|woff|woff2|ttf|eot)$/i)) {
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.set('ETag', undefined); // Let browser use max-age, not ETag
  }
  // Same rule as the production static handler above: not content-hashed, so a month rather than immutable.
  else if (req.url.match(/\.(webp|avif|jpeg|glb|mp3|ogg|wav|m4a|webm|mp4)$/i)) {
    res.set('Cache-Control', 'public, max-age=2592000');
  }
  // Standings change immediately after a submitted result. A five-minute
  // browser cache here made Singles look stale even though POST /matches had
  // already committed the new points; Doubles and Shift Wars appeared
  // instant only because their URLs do not match this rule. React Query
  // already keeps a short in-memory copy, so the HTTP layer must revalidate
  // against the server whenever the client explicitly refreshes it.
  else if (req.url.match(/^\/api\/(standings|leaderboard)/)) {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  }
  // Dynamic content. GETs are "private, no-cache": the browser must re-check with the server
  // every time (never stale), but sends the ETag it holds, so an unchanged reply is a
  // near-empty 304 instead of the whole body again. Polled endpoints (settings, live feed,
  // live match) were re-sending identical JSON every few seconds, all billed as Render
  // outbound bandwidth. Everything else stays no-store.
  else if (req.method === 'GET' && req.url.startsWith('/api/')) {
    res.set('Cache-Control', 'private, no-cache');
    // Career routes set "no-store" in ~30 places, which stops the browser keeping a copy to check
    // against, so a 650 KB calendar or 530 KB world map was re-sent in full even when unchanged.
    // For Career GETs, turn that into "private, no-cache": still re-checked every time, never stale.
    if (req.url.startsWith('/api/career/')) {
      const setHeader = res.setHeader.bind(res);
      res.setHeader = ((name: string, value: unknown) =>
        setHeader(name, name.toLowerCase() === 'cache-control' && String(value).trim() === 'no-store' ? 'private, no-cache' : value as never)) as typeof res.setHeader;
    }
  }
  else {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  }
  next();
});

app.set("trust proxy", 1);

app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));

const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many login attempts — try again in 15 minutes" },
  skip: () => process.env.NODE_ENV !== "production",
});
app.use("/api/auth/login", loginRateLimit);

if (!process.env.SESSION_SECRET) {
  logger.error("SESSION_SECRET env var is not set — sessions will not work. Set it in Render/environment config.");
  process.exit(1);
}

meterDatabase(pool);
const PgSessionBase = connectPg(session);
// express-session "touches" the session row on every request to push its expiry out (30 days,
// rolling). With polling that was an UPDATE to the database every few seconds per open tab, all
// billed as outbound bandwidth to Neon. Touching once an hour per session keeps the same rolling
// 30-day login (it can only lag by an hour) for a fraction of the writes.
const TOUCH_EVERY_MS = 60 * 60_000;
const lastTouch = new Map<string, number>();
class PgSession extends PgSessionBase {
  touch(sid: string, sess: session.SessionData, cb?: (err?: unknown) => void) {
    const now = Date.now(), last = lastTouch.get(sid);
    if (last !== undefined && now - last < TOUCH_EVERY_MS) { cb?.(); return; }
    lastTouch.set(sid, now);
    if (lastTouch.size > 5000) for (const [k, t] of lastTouch) if (now - t >= TOUCH_EVERY_MS) lastTouch.delete(k);
    (PgSessionBase.prototype as any).touch.call(this, sid, sess, cb);
  }
}
app.use(session({
  store: new PgSession({
    // Reuse the application's min:0 pool rather than creating a second
    // independent pg.Pool just for sessions. This keeps one connection
    // budget and lets every idle connection drain together on the free tier.
    pool,
    tableName: "sessions",
    createTableIfMissing: false,
    // connect-pg-simple's default is a DELETE query every 15 minutes,
    // forever, regardless of real traffic — on a usage/compute-time-billed
    // database (e.g. Neon's free tier) that's a meaningful, entirely
    // avoidable source of the database being woken up when it would
    // otherwise be idle. Expired sessions are already functionally
    // harmless (the cookie's own maxAge + the store's own expiry check
    // reject them on lookup) — pruning them from the table just reclaims
    // storage, so there's no correctness reason to do it often. Once
    // every 6 hours is still 4x/day, plenty to keep the table tidy.
    pruneSessionInterval: 6 * 60 * 60,
  }),
  secret:            process.env.SESSION_SECRET!,
  resave:            false,
  saveUninitialized: false,
  name:              "tkdl.sid",
  cookie: {
    httpOnly: true,
    secure:   process.env.NODE_ENV === "production",
    maxAge:   30 * 24 * 60 * 60 * 1000,
    sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
  },
}));

app.use(cors({ origin: true, credentials: true }));
// Default express.json() limit is 100kb — too small for POST /players/:id/avatar,
// POST /messages(/:partnerId), and POST /community/posts, all of which send a
// base64-encoded, client-resized image as JSON (base64 alone adds ~33% over
// the raw bytes). 3mb matches the app's own existing tolerance for image
// payloads (routes/storage.ts already accepts raw uploads up to 10mb) while
// still being nowhere near unbounded.
app.use(express.json({ limit: "3mb" }));
app.use(express.urlencoded({ extended: true }));

// API response caching middleware — removed 2026-09-25, not fixed and
// re-enabled. It was disabled here ("testing if it causes match submission
// to fail") and never revisited. Investigated: invalidateCache() (the
// function meant to clear a stale cache entry after a mutation) was only
// ever called from one route in the whole app, so re-enabling this as it
// stood would have served up to 10 minutes of stale leaderboard/match/
// stats data after almost any real mutation — exactly the "match
// submission looks broken" symptom the disabling comment described. Its
// cache key was also silently broken (built from req.user?.id, which this
// app never sets — everyone hashed to the same 'anon' bucket). See
// middleware/cache.ts, kept in place as an inert file with the full
// writeup rather than silently deleted.

// Repair legacy sessions that only have userId — backfill playerId + isAdmin
app.use(async (req, res, next) => {
  const s = req.session as any;
  if (s?.userId && (s.playerId == null || s.isAdmin == null)) {
    try {
      const [u] = await db.select({
        playerId: usersTable.playerId,
        isAdmin:  usersTable.isAdmin,
      }).from(usersTable).where(eq(usersTable.id, s.userId));
      if (u) {
        s.playerId = u.playerId;
        s.isAdmin  = u.isAdmin;
        req.session.save(() => {});
      }
    } catch { /* non-fatal */ }
  }
  next();
});

app.use("/api", apiRateLimit);
app.use("/api", router);

// In production, serve the built frontend and handle client-side routing
if (process.env.NODE_ENV === "production") {
  app.get("/{*splat}", (req, res) => {
    // Anything reaching here didn't match a real static file above. A
    // request for a client-side ROUTE (e.g. /dashboard, /player/42) has no
    // extension on its last path segment — that's the case this fallback
    // exists for, and it gets the SPA shell. A request that DOES look like
    // a file (e.g. /assets/dashboard-BA7P7TMJ.js) but still landed here is
    // a genuinely missing asset — almost always a browser holding an
    // index.html from before the latest deploy, asking for a
    // content-hashed chunk a newer build has since replaced with a
    // different hash. That must be a real 404, not this SPA shell:
    // serving index.html for it used to inherit the "Cache-Control:
    // public, max-age=31536000, immutable" header the middleware above
    // stamps onto anything shaped like *.js/*.css/etc. before routing even
    // runs — telling the browser (and any cache in front of this server)
    // to treat that broken HTML response as the permanent, never-
    // revalidate content of that JS file. That's how one stale page load
    // turned into a permanently broken one that not even a reload could
    // fix, and could spread to other players sharing an edge/CDN cache.
    // A real 404 instead lets the frontend's existing "failed to fetch
    // module" error boundary do what it already does — prompt a reload,
    // which fetches the current index.html and recovers cleanly.
    const lastSegment = req.path.split("/").pop() ?? "";
    if (lastSegment.includes(".")) {
      // Same reasoning as above — don't let the blanket middleware's
      // immutable header stick to a 404 either, or a client that caches
      // this "not found" forever would never notice the file exists again
      // after a later deploy restores an asset at this same hashed path.
      res.set("Cache-Control", "no-cache, no-store, must-revalidate");
      res.status(404).end();
      return;
    }
    res.set("Cache-Control", "no-cache, no-store, must-revalidate");
    res.sendFile(path.join(frontendDist, "index.html"));
  });
}

async function seedRealData() {
  const [{ c }] = await db.select({ c: count() }).from(playersTable);
  if (Number(c) > 0) {
    logger.info("Players already seeded, skipping");
    return;
  }

  logger.info("Seeding real TKDL data...");

  // ── Seasons ────────────────────────────────────────────────────────────────
  const [feb] = await db.insert(seasonsTable).values({
    name: "February 2026",
    startDate: "2026-02-01",
    endDate:   "2026-02-28",
    isActive:  false,
    championName: "Sean",
    format: "301",
    totalMatches: 50,
  }).returning();

  const [may] = await db.insert(seasonsTable).values({
    name: "May 2026",
    startDate: "2026-05-01",
    endDate:   "2026-05-31",
    isActive:  false,
    championName: "Richard",
    totalMatches: 35,
  }).returning();

  const [june] = await db.insert(seasonsTable).values({
    name: "June 2026",
    startDate: "2026-06-01",
    isActive: true,
    totalMatches: 9,
  }).returning();

  // ── Players ─────────────────────────────────────────────────────────────────
  // Exact values from local DB as of June 6 2026 (9 June matches played)
  const playerData = [
    { name: "Graeme",           playerId: "P001", status: "ACTIVE",   points: 25, seasonWins: 0,  seasonLosses: 0,  seasonGamesPlayed: 0,  elo: 1052, careerWins: 16, careerLosses:  9, careerGamesPlayed: 25, careerPeakElo: 1119, peakPoints: 25, careerPoints:   46, currentWinStreak:  0, currentLossStreak: 1, longestWinStreak:  9, eliminationsCount: 0 },
    { name: "Sean",             playerId: "P002", status: "ACTIVE",   points: 49, seasonWins: 5,  seasonLosses: 0,  seasonGamesPlayed: 5,  elo: 1203, careerWins: 22, careerLosses:  3, careerGamesPlayed: 25, careerPeakElo: 1203, peakPoints: 49, careerPoints:   68, currentWinStreak: 13, currentLossStreak: 0, longestWinStreak: 13, eliminationsCount: 1 },
    { name: "Richard",          playerId: "P003", status: "ACTIVE",   points: 18, seasonWins: 1,  seasonLosses: 2,  seasonGamesPlayed: 3,  elo: 1071, careerWins: 16, careerLosses: 12, careerGamesPlayed: 28, careerPeakElo: 1094, peakPoints: 25, careerPoints:   52, currentWinStreak:  1, currentLossStreak: 0, longestWinStreak:  4, eliminationsCount: 0 },
    { name: "Ryan",             playerId: "P004", status: "ACTIVE",   points: 10, seasonWins: 1,  seasonLosses: 4,  seasonGamesPlayed: 5,  elo:  952, careerWins:  6, careerLosses: 14, careerGamesPlayed: 20, careerPeakElo: 1004, peakPoints: 25, careerPoints:  -40, currentWinStreak:  0, currentLossStreak: 2, longestWinStreak:  2, eliminationsCount: 0 },
    { name: "Robert",           playerId: "P005", status: "ACTIVE",   points: 26, seasonWins: 1,  seasonLosses: 1,  seasonGamesPlayed: 2,  elo: 1064, careerWins: 12, careerLosses:  5, careerGamesPlayed: 17, careerPeakElo: 1101, peakPoints: 26, careerPoints:   -5, currentWinStreak:  1, currentLossStreak: 0, longestWinStreak:  9, eliminationsCount: 1 },
    { name: "Cavan",            playerId: "P006", status: "ACTIVE",   points: 25, seasonWins: 0,  seasonLosses: 0,  seasonGamesPlayed: 0,  elo: 1035, careerWins:  9, careerLosses:  6, careerGamesPlayed: 15, careerPeakElo: 1085, peakPoints: 25, careerPoints:  -14, currentWinStreak:  0, currentLossStreak: 1, longestWinStreak:  7, eliminationsCount: 0 },
    { name: "Kyle",             playerId: "P007", status: "ACTIVE",   points: 23, seasonWins: 0,  seasonLosses: 1,  seasonGamesPlayed: 1,  elo:  916, careerWins:  2, careerLosses: 11, careerGamesPlayed: 13, careerPeakElo: 1000, peakPoints: 25, careerPoints:  -27, currentWinStreak:  0, currentLossStreak: 4, longestWinStreak:  2, eliminationsCount: 0 },
    { name: "Ronald Augustine", playerId: "P008", status: "ACTIVE",   points: 25, seasonWins: 0,  seasonLosses: 0,  seasonGamesPlayed: 0,  elo:  949, careerWins:  3, careerLosses:  9, careerGamesPlayed: 12, careerPeakElo: 1000, peakPoints: 35, careerPoints:  -25, currentWinStreak:  0, currentLossStreak: 3, longestWinStreak:  3, eliminationsCount: 0 },
    { name: "Jamie",            playerId: "P009", status: "ACTIVE",   points: 25, seasonWins: 0,  seasonLosses: 0,  seasonGamesPlayed: 0,  elo:  945, careerWins:  0, careerLosses:  2, careerGamesPlayed:  2, careerPeakElo: 1000, peakPoints: 25, careerPoints:  -25, currentWinStreak:  0, currentLossStreak: 2, longestWinStreak:  0, eliminationsCount: 0 },
    { name: "Cameron",          playerId: "P010", status: "ACTIVE",   points: 25, seasonWins: 0,  seasonLosses: 0,  seasonGamesPlayed: 0,  elo:  958, careerWins:  0, careerLosses:  3, careerGamesPlayed:  3, careerPeakElo: 1000, peakPoints: 25, careerPoints:  -25, currentWinStreak:  0, currentLossStreak: 3, longestWinStreak:  0, eliminationsCount: 0 },
    { name: "Aiden",            playerId: "P011", status: "INACTIVE", points:  0, seasonWins: 0,  seasonLosses: 0,  seasonGamesPlayed: 0,  elo: 1060, careerWins:  4, careerLosses:  0, careerGamesPlayed:  4, careerPeakElo: 1060, peakPoints:  0, careerPoints:  -25, currentWinStreak:  4, currentLossStreak: 0, longestWinStreak:  4, eliminationsCount: 0 },
    { name: "Brodie",           playerId: "P012", status: "INACTIVE", points:  0, seasonWins: 0,  seasonLosses: 0,  seasonGamesPlayed: 0,  elo:  921, careerWins:  0, careerLosses:  5, careerGamesPlayed:  5, careerPeakElo: 1000, peakPoints:  0, careerPoints:  -25, currentWinStreak:  0, currentLossStreak: 5, longestWinStreak:  0, eliminationsCount: 0 },
    { name: "Joanna",           playerId: "P013", status: "INACTIVE", points:  0, seasonWins: 0,  seasonLosses: 0,  seasonGamesPlayed: 0,  elo:  913, careerWins:  0, careerLosses:  6, careerGamesPlayed:  6, careerPeakElo: 1000, peakPoints:  0, careerPoints:  -25, currentWinStreak:  0, currentLossStreak: 6, longestWinStreak:  0, eliminationsCount: 0 },
    { name: "Roddie",           playerId: "P014", status: "INACTIVE", points:  0, seasonWins: 0,  seasonLosses: 0,  seasonGamesPlayed: 0,  elo:  920, careerWins:  0, careerLosses:  6, careerGamesPlayed:  6, careerPeakElo: 1000, peakPoints:  0, careerPoints:  -25, currentWinStreak:  0, currentLossStreak: 6, longestWinStreak:  0, eliminationsCount: 0 },
    { name: "Scott",            playerId: "P015", status: "ACTIVE",   points: 24, seasonWins: 1,  seasonLosses: 1,  seasonGamesPlayed: 2,  elo: 1041, careerWins:  4, careerLosses:  3, careerGamesPlayed:  7, careerPeakElo: 1058, peakPoints: 27, careerPoints:    2, currentWinStreak:  0, currentLossStreak: 1, longestWinStreak:  3, eliminationsCount: 0 },
  ];

  const insertedPlayers = await db.insert(playersTable).values(
    playerData.map(p => ({
      ...p,
      isActive: p.status !== "INACTIVE",
    }))
  ).returning();

  const byName      = new Map(insertedPlayers.map(p => [p.name, p]));
  const sean        = byName.get("Sean")!;
  const richard     = byName.get("Richard")!;
  const ryan        = byName.get("Ryan")!;
  const graeme      = byName.get("Graeme")!;
  const robert      = byName.get("Robert")!;
  const kyle        = byName.get("Kyle")!;
  const cameron     = byName.get("Cameron")!;
  const ronald      = byName.get("Ronald Augustine")!;
  const jamie       = byName.get("Jamie")!;
  const cavan       = byName.get("Cavan")!;
  const scott       = byName.get("Scott")!;

  // ── MAY_2026 matches (35 real wager matches from DB) ────────────────────────
  type MatchSeed = { w: typeof sean; l: typeof sean; stake: number; eloChange: number; gameType: string; playedAt: Date };
  const mayMatches: MatchSeed[] = [
    { w: ryan,    l: graeme,  stake:  3, eloChange: 20, gameType: "No black",                       playedAt: new Date("2026-05-13T11:51:31Z") },
    { w: richard, l: ryan,    stake:  3, eloChange: 17, gameType: "301 double in",                  playedAt: new Date("2026-05-14T17:49:24Z") },
    { w: richard, l: ryan,    stake:  3, eloChange: 15, gameType: "No point black",                 playedAt: new Date("2026-05-14T17:51:32Z") },
    { w: ryan,    l: cavan,   stake:  2, eloChange: 19, gameType: "Closest to bullseye",            playedAt: new Date("2026-05-15T10:29:30Z") },
    { w: graeme,  l: richard, stake:  3, eloChange: 14, gameType: "Bull finish",                    playedAt: new Date("2026-05-16T10:53:13Z") },
    { w: richard, l: ryan,    stake:  6, eloChange: 15, gameType: "Double or nothing 301",          playedAt: new Date("2026-05-16T11:11:59Z") },
    { w: ryan,    l: graeme,  stake:  5, eloChange: 20, gameType: "Pick a double",                  playedAt: new Date("2026-05-16T11:15:44Z") },
    { w: graeme,  l: richard, stake:  3, eloChange: 15, gameType: "Shanghai",                       playedAt: new Date("2026-05-17T10:15:50Z") },
    { w: richard, l: graeme,  stake:  3, eloChange: 19, gameType: "501",                            playedAt: new Date("2026-05-17T10:16:12Z") },
    { w: richard, l: sean,    stake:  4, eloChange: 19, gameType: "501 first to 3",                 playedAt: new Date("2026-05-18T11:46:18Z") },
    { w: sean,    l: ryan,    stake: 10, eloChange: 12, gameType: "301",                            playedAt: new Date("2026-05-19T11:16:26Z") },
    { w: sean,    l: richard, stake:  5, eloChange: 14, gameType: "301",                            playedAt: new Date("2026-05-20T12:18:01Z") },
    { w: sean,    l: ryan,    stake:  5, eloChange: 11, gameType: "Killer",                         playedAt: new Date("2026-05-20T12:18:31Z") },
    { w: sean,    l: ryan,    stake:  8, eloChange: 10, gameType: "Bull finish",                    playedAt: new Date("2026-05-20T12:18:53Z") },
    { w: sean,    l: kyle,    stake:  5, eloChange:  8, gameType: "Cricket",                        playedAt: new Date("2026-05-21T04:53:53Z") },
    { w: sean,    l: graeme,  stake:  4, eloChange: 12, gameType: "Cricket",                        playedAt: new Date("2026-05-21T09:26:24Z") },
    { w: richard, l: graeme,  stake:  3, eloChange: 16, gameType: "1001",                           playedAt: new Date("2026-05-21T11:19:54Z") },
    { w: sean,    l: kyle,    stake:  5, eloChange:  7, gameType: "Killer",                         playedAt: new Date("2026-05-22T03:43:58Z") },
    { w: sean,    l: cavan,   stake:  6, eloChange: 10, gameType: "Treble finish",                  playedAt: new Date("2026-05-22T06:51:17Z") },
    { w: graeme,  l: cameron, stake:  5, eloChange: 15, gameType: "Cricket",                        playedAt: new Date("2026-05-23T04:22:45Z") },
    { w: kyle,    l: jamie,   stake: 10, eloChange: 20, gameType: "Cricket",                        playedAt: new Date("2026-05-24T04:22:45Z") },
    { w: kyle,    l: jamie,   stake: 15, eloChange: 18, gameType: "Around the World",               playedAt: new Date("2026-05-24T04:25:45Z") },
    { w: richard, l: kyle,    stake:  5, eloChange: 12, gameType: "Around the world",               playedAt: new Date("2026-05-24T05:52:15Z") },
    { w: cavan,   l: richard, stake: 10, eloChange: 18, gameType: "Treble out",                     playedAt: new Date("2026-05-24T11:51:56Z") },
    { w: cavan,   l: richard, stake: 10, eloChange: 16, gameType: "Treble out (Double or nothing)", playedAt: new Date("2026-05-24T11:52:54Z") },
    { w: richard, l: robert,  stake:  5, eloChange: 19, gameType: "501 double in double",           playedAt: new Date("2026-05-25T07:39:54Z") },
    { w: graeme,  l: cameron, stake: 10, eloChange: 14, gameType: "Cricket",                        playedAt: new Date("2026-05-26T07:03:41Z") },
    { w: graeme,  l: cameron, stake: 10, eloChange: 13, gameType: "Around the world",               playedAt: new Date("2026-05-26T07:04:00Z") },
    { w: robert,  l: graeme,  stake:  5, eloChange: 15, gameType: "501",                            playedAt: new Date("2026-05-26T07:04:17Z") },
    { w: richard, l: cavan,   stake: 26, eloChange: 16, gameType: "501 double in double out",       playedAt: new Date("2026-05-26T07:05:14Z") },
    { w: graeme,  l: ronald,  stake: 25, eloChange: 11, gameType: "Cricket (3 bull finish)",        playedAt: new Date("2026-05-29T09:00:48Z") },
    { w: robert,  l: kyle,    stake: 10, eloChange:  9, gameType: "301",                            playedAt: new Date("2026-05-30T04:07:54Z") },
    { w: graeme,  l: kyle,    stake: 25, eloChange: 11, gameType: "301",                            playedAt: new Date("2026-05-30T04:24:26Z") },
    { w: richard, l: robert,  stake: 20, eloChange: 18, gameType: "Cricket",                        playedAt: new Date("2026-05-31T06:36:54Z") },
    { w: richard, l: graeme,  stake: 12, eloChange: 16, gameType: "501",                            playedAt: new Date("2026-05-31T09:44:55Z") },
  ];

  for (const m of mayMatches) {
    await db.insert(matchesTable).values({
      seasonId:   may.id,
      winnerId:   m.w.id,
      loserId:    m.l.id,
      winnerName: m.w.name,
      loserName:  m.l.name,
      stake:      m.stake,
      eloChange:  m.eloChange,
      gameType:   m.gameType,
      playedAt:   m.playedAt,
    });
  }

  // ── JUNE_2026 matches (9 real matches from DB) ──────────────────────────────
  const juneMatches: MatchSeed[] = [
    { w: sean,    l: richard, stake: 7, eloChange: 13, gameType: "Round the world (trebles)", playedAt: new Date("2026-06-03T11:41:35Z") },
    { w: sean,    l: ryan,    stake: 7, eloChange:  7, gameType: "Cricket",                   playedAt: new Date("2026-06-03T11:43:05Z") },
    { w: sean,    l: ryan,    stake: 5, eloChange:  7, gameType: "301",                       playedAt: new Date("2026-06-03T11:43:24Z") },
    { w: ryan,    l: richard, stake: 5, eloChange: 22, gameType: "Cricket",                   playedAt: new Date("2026-06-03T11:55:00Z") },
    { w: richard, l: ryan,    stake: 5, eloChange: 12, gameType: "501",                       playedAt: new Date("2026-06-04T10:21:44Z") },
    { w: sean,    l: kyle,    stake: 2, eloChange:  6, gameType: "301",                       playedAt: new Date("2026-06-06T01:57:38Z") },
    { w: scott,   l: robert,  stake: 2, eloChange: 19, gameType: "Round the clock",           playedAt: new Date("2026-06-06T05:33:22Z") },
    { w: robert,  l: scott,   stake: 3, eloChange: 17, gameType: "Round the clock",           playedAt: new Date("2026-06-06T05:33:53Z") },
    { w: sean,    l: ryan,    stake: 3, eloChange:  7, gameType: "301",                       playedAt: new Date("2026-06-06T07:01:34Z") },
  ];

  for (const m of juneMatches) {
    await db.insert(matchesTable).values({
      seasonId:   june.id,
      winnerId:   m.w.id,
      loserId:    m.l.id,
      winnerName: m.w.name,
      loserName:  m.l.name,
      stake:      m.stake,
      eloChange:  m.eloChange,
      gameType:   m.gameType,
      playedAt:   m.playedAt,
    });
  }

  // ── FEB_2026 standings snapshot (301 round-robin, Sean champion via playoff) ─
  // Robert pos1, Graeme pos2, Sean pos3 in league table — Sean won playoff
  const febStandings = [
    { player: "Robert",           pos:  1, wins: 9, losses: 2, points: 0, elo: 1017, champ: false },
    { player: "Graeme",           pos:  2, wins: 9, losses: 2, points: 0, elo: 1010, champ: false },
    { player: "Sean",             pos:  3, wins: 9, losses: 2, points: 0, elo: 1036, champ: true  },
    { player: "Cavan",            pos:  4, wins: 7, losses: 3, points: 0, elo:  998, champ: false },
    { player: "Aiden",            pos:  5, wins: 4, losses: 0, points: 0, elo: 1000, champ: false },
    { player: "Richard",          pos:  6, wins: 4, losses: 5, points: 0, elo: 1000, champ: false },
    { player: "Scott",            pos:  7, wins: 3, losses: 2, points: 0, elo: 1000, champ: false },
    { player: "Ronald Augustine", pos:  8, wins: 3, losses: 8, points: 0, elo:  990, champ: false },
    { player: "Ryan",             pos:  9, wins: 2, losses: 4, points: 0, elo:  985, champ: false },
    { player: "Brodie",           pos: 10, wins: 0, losses: 5, points: 0, elo:  985, champ: false },
    { player: "Kyle",             pos: 11, wins: 0, losses: 5, points: 0, elo:  980, champ: false },
    { player: "Joanna",           pos: 12, wins: 0, losses: 6, points: 0, elo:  975, champ: false },
    { player: "Roddie",           pos: 13, wins: 0, losses: 6, points: 0, elo:  977, champ: false },
  ];
  for (const s of febStandings) {
    const p = byName.get(s.player);
    if (!p) continue;
    await db.insert(seasonStandingsTable).values({
      seasonId: feb.id, playerId: p.id,
      position: s.pos, wins: s.wins, losses: s.losses,
      points: s.points, elo: s.elo, isChampion: s.champ,
    });
  }
  await db.update(seasonsTable).set({ championId: sean.id, championName: "Sean" }).where(eq(seasonsTable.id, feb.id));

  // ── MAY_2026 standings snapshot (Richard champion, wager-based) ─────────────
  // Richard 11W-5L 84pts (started at 25, won big wagers)
  const mayStandings = [
    { player: "Richard",          pos:  1, wins: 11, losses:  5, points:  84, elo: 1094, champ: true  },
    { player: "Graeme",           pos:  2, wins:  8, losses:  6, points:  71, elo: 1052, champ: false },
    { player: "Sean",             pos:  3, wins:  8, losses:  1, points:  69, elo: 1090, champ: false },
    { player: "Scott",            pos:  4, wins:  0, losses:  0, points:  25, elo: 1000, champ: false },
    { player: "Robert",           pos:  5, wins:  2, losses:  2, points:  15, elo:  990, champ: false },
    { player: "Cavan",            pos:  6, wins:  2, losses:  3, points:  11, elo: 1035, champ: false },
    { player: "Ryan",             pos:  7, wins:  3, losses:  6, points:   0, elo:  960, champ: false },
    { player: "Kyle",             pos:  8, wins:  2, losses:  5, points:   0, elo:  965, champ: false },
    { player: "Cameron",          pos:  9, wins:  0, losses:  3, points:   0, elo:  955, champ: false },
    { player: "Ronald Augustine", pos: 10, wins:  0, losses:  1, points:   0, elo:  950, champ: false },
    { player: "Jamie",            pos: 11, wins:  0, losses:  2, points:   0, elo:  950, champ: false },
  ];
  for (const s of mayStandings) {
    const p = byName.get(s.player);
    if (!p) continue;
    await db.insert(seasonStandingsTable).values({
      seasonId: may.id, playerId: p.id,
      position: s.pos, wins: s.wins, losses: s.losses,
      points: s.points, elo: s.elo, isChampion: s.champ,
    });
  }
  await db.update(seasonsTable).set({ championId: richard.id, championName: "Richard" }).where(eq(seasonsTable.id, may.id));

  logger.info("Real TKDL data seeded successfully");
}

// Table creation/shape (including the league_id column and its composite
// primary key) is owned by addLeaguesTable/addSettingsLeagueId, which run
// before this in init() — this function only ensures default rows exist,
// scoped to the default league.
async function seedSettings() {
  const leagueId = await getDefaultLeagueId();
  // ON CONFLICT DO NOTHING — preserves any admin-set values
  await db.execute(sql`
    INSERT INTO settings (league_id, key, value) VALUES
      (${leagueId}, 'live_scorer_enabled',    'false'),
      (${leagueId}, 'community_enabled',      'false'),
      (${leagueId}, 'messaging_enabled',      'false'),
      (${leagueId}, 'notifications_enabled',  'false'),
      (${leagueId}, 'doubles_event_enabled',  'true'),
      (${leagueId}, 'dartboard_heatmap_enabled', 'false'),
      (${leagueId}, 'voice_callouts_enabled', 'false')
    ON CONFLICT (league_id, key) DO NOTHING
  `);
  logger.info("Settings defaults ensured");
}

async function seedCommunityTables() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS community_posts (
      id          SERIAL PRIMARY KEY,
      player_id   INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      content     TEXT NOT NULL DEFAULT '',
      photo_path  TEXT,
      post_type   TEXT NOT NULL DEFAULT 'manual',
      auto_meta   JSONB NOT NULL DEFAULT '{}',
      status      TEXT NOT NULL DEFAULT 'pending',
      approved_at TIMESTAMPTZ,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  // Patch columns that may be missing from older deployments
  await db.execute(sql`ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS content     TEXT        NOT NULL DEFAULT ''`);
  await db.execute(sql`ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS photo_path  TEXT`);
  await db.execute(sql`ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS post_type   TEXT        NOT NULL DEFAULT 'manual'`);
  await db.execute(sql`ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS auto_meta   JSONB       NOT NULL DEFAULT '{}'`);
  await db.execute(sql`ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS status      TEXT        NOT NULL DEFAULT 'pending'`);
  await db.execute(sql`ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS post_reactions (
      id         SERIAL PRIMARY KEY,
      post_id    INTEGER NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
      player_id  INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      emoji      TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(post_id, player_id, emoji)
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS post_comments (
      id         SERIAL PRIMARY KEY,
      post_id    INTEGER NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
      player_id  INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      content    TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS direct_messages (
      id          SERIAL PRIMARY KEY,
      sender_id   INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      receiver_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      content     TEXT,
      photo_path  TEXT,
      read_at     TIMESTAMPTZ,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS notifications (
      id           SERIAL PRIMARY KEY,
      player_id    INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      type         TEXT NOT NULL,
      actor_id     INTEGER REFERENCES players(id) ON DELETE SET NULL,
      entity_id    INTEGER,
      entity_type  TEXT,
      message      TEXT NOT NULL,
      read_at      TIMESTAMPTZ,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id         SERIAL PRIMARY KEY,
      player_id  INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      endpoint   TEXT NOT NULL UNIQUE,
      p256dh     TEXT NOT NULL,
      auth       TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  // The `notifications` table above (message/actor_id/entity_id/entity_type/
  // read_at) is the one actually live in production and used by the DM/
  // community/mark-as-read routes. A later, separate effort
  // (lib/notificationsMigration.ts, services/notificationService.ts) built a
  // whole second notification pipeline — match-result/rank-change/threat-alert
  // pushes, admin announcements, open/click analytics — against a DIFFERENT
  // assumed shape (title/body/data/"read"/clicked) that was never actually
  // applied to this table, so every one of those inserts has been silently
  // failing (caught by try/catch, logged, never surfaced). Adding the missing
  // columns here — additive only, nothing existing is touched — makes that
  // whole already-written pipeline actually work for the first time.
  await db.execute(sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS title TEXT`);
  await db.execute(sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS body TEXT`);
  await db.execute(sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS data JSONB`);
  await db.execute(sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS "read" BOOLEAN NOT NULL DEFAULT false`);
  await db.execute(sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS clicked BOOLEAN NOT NULL DEFAULT false`);

  // user_id: confirmed live via a production 500 — "null value in column
  // \"user_id\" of relation \"notifications\" violates not-null constraint"
  // — on an INSERT that only ever wrote player_id. Grepped the entire
  // codebase: nothing reads or writes user_id anywhere. This table predates
  // player-based auth entirely (see the legacy users/sessions tables this
  // app.ts file also still creates, further down) — user_id is what every
  // notification was keyed on before that migration, and it was left NOT
  // NULL when player_id was added alongside it. Nothing has populated it
  // since, so every insert from the current pipeline has been failing this
  // constraint regardless of which columns the query itself got right.
  // Wrapped separately so a database that genuinely never had this column
  // (never had the pre-player-auth schema) doesn't take the rest of this
  // function down with it.
  try {
    await db.execute(sql`ALTER TABLE notifications ALTER COLUMN user_id DROP NOT NULL`);
    logger.info("notifications.user_id constraint relaxed (legacy pre-player-auth column, unused)");
  } catch (e) {
    logger.debug("notifications.user_id column doesn't exist or already nullable");
  }

  // One-time ground truth instead of another round of column-by-column
  // guessing if anything is still wrong here: log the table's actual live
  // shape. Cheap, safe to run every boot.
  try {
    const cols = await db.execute(sql`
      SELECT column_name, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_name = 'notifications'
      ORDER BY ordinal_position
    `);
    logger.info({ columns: cols.rows }, "notifications table live schema");
  } catch (e) {
    logger.debug("Could not read notifications table schema for diagnostic logging");
  }

  logger.info("Community tables ready");
}

async function seedGameTypes() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS game_types (
      id SERIAL PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      engine TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'competitive',
      description TEXT DEFAULT '',
      config TEXT NOT NULL DEFAULT '{}',
      enabled BOOLEAN NOT NULL DEFAULT true,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  type GT = typeof gameTypesTable.$inferInsert;
  const defaults: GT[] = [
    // ── Competitive — X01 ──────────────────────────────────────────────────
    { key: "501_double_out",       name: "501 – Double Out",         engine: "X01",         category: "competitive", description: "Standard PDC format. Must finish on a double.",                           config: JSON.stringify({ startingScore: 501,  doubleIn: false, doubleOut: true,  trebleOut: false }),              enabled: true, sortOrder: 1  },
    { key: "501_straight_out",     name: "501 – Straight Out",       engine: "X01",         category: "competitive", description: "No double required to finish.",                                           config: JSON.stringify({ startingScore: 501,  doubleIn: false, doubleOut: false, trebleOut: false }),              enabled: true, sortOrder: 2  },
    { key: "501_double_in",        name: "501 – Double In/Out",      engine: "X01",         category: "competitive", description: "Must start AND finish on a double.",                                      config: JSON.stringify({ startingScore: 501,  doubleIn: true,  doubleOut: true,  trebleOut: false }),              enabled: true, sortOrder: 3  },
    { key: "501_treble_out",       name: "501 – Treble Out",         engine: "X01",         category: "competitive", description: "Must finish on a treble. No bull finish.",                                config: JSON.stringify({ startingScore: 501,  doubleIn: false, doubleOut: false, trebleOut: true  }),              enabled: true, sortOrder: 4  },
    { key: "501_master_out",       name: "501 – Master Out",         engine: "X01",         category: "competitive", description: "Finish on any double or treble.",                                         config: JSON.stringify({ startingScore: 501,  doubleIn: false, masterOut: true                    }),              enabled: true, sortOrder: 5  },
    { key: "301_double_out",       name: "301 – Double Out",         engine: "X01",         category: "competitive", description: "Shorter format, double to finish.",                                       config: JSON.stringify({ startingScore: 301,  doubleIn: false, doubleOut: true,  trebleOut: false }),              enabled: true, sortOrder: 6  },
    { key: "301_double_in",        name: "301 – Double In/Out",      engine: "X01",         category: "competitive", description: "Must start AND finish on a double.",                                      config: JSON.stringify({ startingScore: 301,  doubleIn: true,  doubleOut: true,  trebleOut: false }),              enabled: true, sortOrder: 7  },
    { key: "1001_double_out",      name: "1001 – Double Out",        engine: "X01",         category: "competitive", description: "Endurance format. Double to finish.",                                     config: JSON.stringify({ startingScore: 1001, doubleIn: false, doubleOut: true                   }),              enabled: true, sortOrder: 8  },
    { key: "cricket",              name: "Cricket",                  engine: "Cricket",     category: "competitive", description: "Close 15–20 and bull. Score when opponent hasn't closed.",                config: JSON.stringify({ cutThroat: false, includesBull: true }),                                                 enabled: true, sortOrder: 9  },
    { key: "cutthroat_cricket",    name: "Cut-Throat Cricket",       engine: "Cricket",     category: "competitive", description: "Scoring points hurts opponents instead of helping you.",                  config: JSON.stringify({ cutThroat: true,  includesBull: true }),                                                 enabled: true, sortOrder: 10 },
    // ── Practice — skill games ──────────────────────────────────────────────
    { key: "around_the_world",     name: "Around the World",         engine: "Sequence",    category: "practice",    description: "1–20 in order (doubles and trebles skip ahead), then 25, then bullseye.", config: JSON.stringify({ type: "sequential", maxNumber: 20, includeBull: true  }),                               enabled: true, sortOrder: 11 },
    { key: "around_world_trebles", name: "Round the World (Trebles)",engine: "Sequence",    category: "practice",    description: "As above, but must hit the treble of each number.",                       config: JSON.stringify({ type: "sequential", maxNumber: 20, treblesOnly: true  }),                               enabled: true, sortOrder: 12 },
    { key: "round_the_clock",      name: "Round the Clock",          engine: "Sequence",    category: "practice",    description: "Hit 1–20 in order. No bull required.",                                    config: JSON.stringify({ type: "sequential", maxNumber: 20, includeBull: false }),                               enabled: true, sortOrder: 13 },
    { key: "shanghai",             name: "Shanghai",                 engine: "Sequence",    category: "practice",    description: "Rounds 1–7. Hit single, double, and treble of the round number to win.", config: JSON.stringify({ type: "shanghai", rounds: 7 }),                                                          enabled: true, sortOrder: 14 },
    { key: "halve_it",             name: "Halve-It",                 engine: "HalveIt",     category: "practice",    description: "Hit each target. Miss = your score halves. Highest score wins.",           config: JSON.stringify({ targets: [20, 16, "double", 17, "bull", 18, 19, "treble"] }),                            enabled: true, sortOrder: 15 },
    { key: "count_up",             name: "Count Up",                 engine: "CountUp",     category: "practice",    description: "Score as many points as possible. First to 501 wins.",                    config: JSON.stringify({ target: 501 }),                                                                          enabled: true, sortOrder: 16 },
    // ── Party / Fun ─────────────────────────────────────────────────────────
    { key: "killer",               name: "Killer",                   engine: "Killer",      category: "party",       description: "Hit your own double to become a Killer, then eliminate others.",           config: JSON.stringify({ lives: 3 }),                                                                             enabled: true, sortOrder: 17 },
    { key: "gotcha",               name: "Gotcha",                   engine: "Gotcha",      category: "party",       description: "Race to exactly 301. Hit opponent's score to reset them to zero.",         config: JSON.stringify({ target: 301 }),                                                                          enabled: true, sortOrder: 18 },
    { key: "no_black",             name: "No Black",                 engine: "CountUp",     category: "party",       description: "TKDL special: any dart in the outer bull scores zero for that throw.",    config: JSON.stringify({ noOuterBull: true, target: 301 }),                                                      enabled: true, sortOrder: 19 },
    { key: "bull_finish",          name: "Bull Finish",              engine: "X01",         category: "party",       description: "501 where you must finish on the bullseye (50) only.",                    config: JSON.stringify({ startingScore: 501, bullFinish: true }),                                                 enabled: true, sortOrder: 20 },
    { key: "nearest_bull",         name: "Nearest the Bull",         engine: "NearestBull", category: "party",       description: "Each player throws 3 darts. Closest to bull wins the round.",             config: JSON.stringify({ dartsEach: 3, rounds: 1 }),                                                              enabled: true, sortOrder: 21 },
    { key: "pick_a_double",        name: "Pick a Double",            engine: "Custom",      category: "party",       description: "TKDL custom: must call your double before throwing.",                      config: JSON.stringify({ callDouble: true, startScore: 301 }),                                                    enabled: true, sortOrder: 22 },
    { key: "double_or_nothing",    name: "Double or Nothing",        engine: "X01",         category: "party",       description: "Play 301. If you miss your out-shot, the stake doubles.",                  config: JSON.stringify({ startingScore: 301, doubleOut: true, stakeDoubles: true }),                             enabled: true, sortOrder: 23 },

    // ── Competitive — Legs formats ───────────────────────────────────────────
    { key: "501_bo3",              name: "501 – Best of 3 Legs",     engine: "X01",         category: "competitive", description: "First to win 2 legs. PDC World Championship format.",                      config: JSON.stringify({ startingScore: 501, doubleIn: false, doubleOut: true, legs: 3 }),                       enabled: true, sortOrder: 24 },
    { key: "501_bo5",              name: "501 – Best of 5 Legs",     engine: "X01",         category: "competitive", description: "First to win 3 legs. Grand Prix / Matchplay format.",                      config: JSON.stringify({ startingScore: 501, doubleIn: false, doubleOut: true, legs: 5 }),                       enabled: true, sortOrder: 25 },
    { key: "501_bo7",              name: "501 – Best of 7 Legs",     engine: "X01",         category: "competitive", description: "First to win 4 legs. Players Championship format.",                        config: JSON.stringify({ startingScore: 501, doubleIn: false, doubleOut: true, legs: 7 }),                       enabled: true, sortOrder: 26 },
    { key: "301_bo3",              name: "301 – Best of 3 Legs",     engine: "X01",         category: "competitive", description: "Shorter game, first to 2 legs, double out.",                               config: JSON.stringify({ startingScore: 301, doubleIn: false, doubleOut: true, legs: 3 }),                       enabled: true, sortOrder: 27 },
    { key: "701_double_out",       name: "701 – Double Out",         engine: "X01",         category: "competitive", description: "Marathon singles format. Must finish on a double.",                         config: JSON.stringify({ startingScore: 701, doubleIn: false, doubleOut: true }),                               enabled: true, sortOrder: 28 },

    // ── Practice ─────────────────────────────────────────────────────────────
    { key: "bobs_27",              name: "Bob's 27",                 engine: "HalveIt",     category: "practice",    description: "Start with 27 points. Hit each double in order (1–20). Miss = subtract that double's value. Highest score wins.", config: JSON.stringify({ startingScore: 27, targets: "doubles", sequence: "1-20" }),                             enabled: true, sortOrder: 29 },
    { key: "bermuda_triangle",     name: "Bermuda Triangle",         engine: "HalveIt",     category: "practice",    description: "13 rounds: 12–14, any double, 15–17, any treble, 18–20, 25, bullseye. Miss a round and your score halves.", config: "{}",                              enabled: true, sortOrder: 30 },
    { key: "round_the_board",      name: "Round the Board",          engine: "Sequence",    category: "practice",    description: "Hit 1 through 20 in order, then back from 20 to 1. First to finish wins.",  config: JSON.stringify({ sequence: "1-20-1", direction: "both" }),                                               enabled: true, sortOrder: 31 },
    { key: "high_score",           name: "High Score",               engine: "CountUp",     category: "practice",    description: "Each player throws 3 rounds of 3 darts. Most cumulative points wins.",      config: JSON.stringify({ rounds: 3, dartsPerRound: 3 }),                                                          enabled: true, sortOrder: 32 },
    { key: "doubles_challenge",    name: "Doubles Challenge",        engine: "Sequence",    category: "practice",    description: "Hit all 20 doubles in order then finish on double bull. Times each player.", config: JSON.stringify({ sequence: "doubles1-20+bull" }),                                                        enabled: true, sortOrder: 33 },

    // ── Party / Fun ─────────────────────────────────────────────────────────
    { key: "baseball",             name: "Baseball",                 engine: "Custom",      category: "party",       description: "9 innings. Each inning hit that inning's number — singles=1 run, doubles=2, trebles=3. Most runs wins.", config: JSON.stringify({ innings: 9, scoreDoubles: 2, scoreTrebles: 3 }),                                         enabled: true, sortOrder: 34 },
    { key: "scram",                name: "Scram",                    engine: "Custom",      category: "party",       description: "Two phases: Stopper closes numbers 20 down to 1. Scorer scores on open numbers. Swap halfway. Highest scorer wins.", config: JSON.stringify({ numbers: "20-1", phases: 2 }),                                                        enabled: true, sortOrder: 35 },
    { key: "legs",                 name: "Legs",                     engine: "Custom",      category: "party",       description: "Winner of each leg picks the starting score for the next leg (101–501). First to 3 legs wins.",  config: JSON.stringify({ minScore: 101, maxScore: 501, legsToWin: 3 }),                                          enabled: true, sortOrder: 36 },
    { key: "sudden_death",         name: "Sudden Death 501",         engine: "X01",         category: "party",       description: "Standard 501. Bust and you're reset to 50. No second chances.",             config: JSON.stringify({ startingScore: 501, doubleOut: false, bustResetTo: 50 }),                               enabled: true, sortOrder: 37 },
    { key: "football_darts",       name: "Football Darts",           engine: "Custom",      category: "party",       description: "Hit the bull to win the ball, then hit doubles to score. Hit the bull to steal it back. First to 5 goals wins.", config: JSON.stringify({ goalsToWin: 5, goalZone: "doubles", possession: "singles" }),                            enabled: true, sortOrder: 38 },
    { key: "pairs_501",            name: "Pairs 501 (Teams)",        engine: "X01",         category: "party",       description: "2v2 team format. Teammates alternate throws. Double out. First team to 0 wins.", config: JSON.stringify({ startingScore: 501, doubleOut: true, teams: 2, playersPerTeam: 2 }),                   enabled: true, sortOrder: 39 },
    { key: "shanghai_sudden_death", name: "Shanghai (Sudden Death)",  engine: "Sequence",    category: "party",       description: "7 rounds hitting 1 through 7. Hit a Shanghai (single+double+treble in one round) and you instantly win.", config: JSON.stringify({ rounds: 7, shanghaiWin: true }),                                                        enabled: true, sortOrder: 40 },
  ];

  // ── 22 new games — total 62 ───────────────────────────────────────────────
  const extra: GT[] = [
    { key: "golf_darts",           name: "Golf Darts (9 Holes)",      engine: "Custom",   category: "mini-games",  description: "9 holes targeting 1–9. Fewest darts to hit each target wins. Lowest total strokes wins.",          config: JSON.stringify({ holes: 9  }),                                                                            enabled: true, sortOrder: 41 },
    { key: "golf_darts_18",        name: "Golf Darts (18 Holes)",     engine: "Custom",   category: "mini-games",  description: "18-hole golf darts — targets 1–18. Longest format for serious players.",                          config: JSON.stringify({ holes: 18 }),                                                                            enabled: true, sortOrder: 42 },
    { key: "chase_the_dragon",     name: "Chase the Dragon",           engine: "Sequence", category: "practice",    description: "Hit T10→T11→...→T20, then D20→D19→...→D10, then finish on double bull.",                        config: JSON.stringify({ sequence: "chase_dragon" }),                                                             enabled: true, sortOrder: 43 },
    { key: "snooker_darts",        name: "Snooker Darts",             engine: "Custom",   category: "mini-games",  description: "Snooker on the board: pot 15 reds (any of 1–15, 1pt each), then the colours on 2–7 (Yellow 2 up to Black 7). Highest score wins.",   config: JSON.stringify({ reds: 15, colours: [2,3,4,5,6,7] }),                                                     enabled: true, sortOrder: 44 },
    { key: "noughts_crosses",      name: "Noughts & Crosses",         engine: "Custom",   category: "mini-games",  description: "Claim numbers 1–9 in a 3×3 grid by hitting them. Three in a row wins — darts tic-tac-toe!",    config: JSON.stringify({ grid: [[1,2,3],[4,5,6],[7,8,9]] }),                                                      enabled: true, sortOrder: 45 },
    { key: "three_in_a_bed",       name: "Three-in-a-Bed",            engine: "Custom",   category: "mini-games",  description: "Call a treble segment, throw all 3 darts. All 3 in same treble bed = win. First to 5 rounds.",  config: JSON.stringify({ winsNeeded: 5 }),                                                                        enabled: true, sortOrder: 46 },
    { key: "bull_rush",            name: "Bull Rush",                 engine: "CountUp",  category: "mini-games",  description: "Race to 5 bull hits. Inner bull (50) or outer bull (25) both count. First to 5 wins.",          config: JSON.stringify({ target: 5, bullsOnly: true }),                                                           enabled: true, sortOrder: 47 },
    { key: "checkout_challenge",   name: "Checkout Challenge",        engine: "Custom",   category: "practice",    description: "Start at 170 (max checkout). Throw 3 darts — check out in one visit to win. Honour the double!", config: JSON.stringify({ startScore: 170, doubleOut: true }),                                                     enabled: true, sortOrder: 48 },
    { key: "fives",                name: "Fives",                     engine: "Custom",   category: "party",       description: "Each visit must score a multiple of 5 or score zero. Race to 51 points. Changes target strategy.", config: JSON.stringify({ target: 51, multiplier: 5 }),                                                           enabled: true, sortOrder: 49 },
    { key: "shanghai_20",          name: "Shanghai – 20 Rounds",      engine: "Sequence", category: "practice",    description: "20 rounds hitting numbers 1–20. Hit single+double+treble in one round for an instant win.",       config: JSON.stringify({ type: "shanghai", rounds: 20 }),                                                         enabled: true, sortOrder: 50 },
    { key: "round_clock_doubles",  name: "Round the Clock (Doubles)", engine: "Sequence", category: "practice",    description: "Hit the DOUBLE of each number 1–20 in order. Only the outer double ring counts. First to D20.",  config: JSON.stringify({ sequence: "doubles1-20" }),                                                              enabled: true, sortOrder: 51 },
    { key: "around_clock_quick",   name: "Around the Clock (Quick)",  engine: "Sequence", category: "practice",    description: "Race 1–20 with no bull to finish. A double moves you on 2 numbers and a treble 3.",   config: JSON.stringify({ type: "atw", quick: true }),                                                             enabled: true, sortOrder: 52 },
    { key: "killer_1_life",        name: "Sudden Death Killer",       engine: "Killer",   category: "party",       description: "Killer with 1 life only. Hit opponent's double ONCE and they're instantly eliminated. No mercy!", config: JSON.stringify({ lives: 1 }),                                                                             enabled: true, sortOrder: 53 },
    { key: "501_no_trebles",       name: "501 – No Treble Ring",      engine: "X01",      category: "party",       description: "501 Double Out but trebles don't count — darts landing in the treble ring score as singles only.", config: JSON.stringify({ startingScore: 501, doubleOut: true, noTrebles: true }),                                enabled: true, sortOrder: 54 },
    { key: "tactics",              name: "Tactics (Mickey Mouse)",    engine: "Cricket",  category: "competitive", description: "Cricket on 10–20 and the bull: twelve numbers to close, more room for tactics.",                      config: JSON.stringify({ cutThroat: false, includesBull: true }),                                                 enabled: true, sortOrder: 55 },
    { key: "cricket_no_bull",      name: "Cricket – No Bull",         engine: "Cricket",  category: "competitive", description: "Standard Cricket but the bull is removed. Only 15–20 in play — six targets not seven.",          config: JSON.stringify({ cutThroat: false, includesBull: false }),                                               enabled: true, sortOrder: 56 },
    { key: "2001_double_out",      name: "2001 – Double Out",         engine: "X01",      category: "competitive", description: "Ultra-endurance: 2001 to start, double out to finish. The ultimate long-session challenge.",     config: JSON.stringify({ startingScore: 2001, doubleIn: false, doubleOut: true }),                                 enabled: true, sortOrder: 57 },
    { key: "701_bo3",              name: "701 – Best of 3 Legs",      engine: "X01",      category: "competitive", description: "Marathon best of 3 legs at 701 Double Out. Serious endurance test.",                            config: JSON.stringify({ startingScore: 701, doubleIn: false, doubleOut: true, legs: 3 }),                        enabled: true, sortOrder: 58 },
    { key: "accumulator",          name: "Accumulator",               engine: "CountUp",  category: "practice",    description: "Each visit must score MORE than the previous — or your total is halved. Forces consistent rounds.", config: JSON.stringify({ accumulate: true }),                                                                     enabled: true, sortOrder: 59 },
    { key: "high_score_9",         name: "Best of 9 Darts",           engine: "CountUp",  category: "practice",    description: "Exactly 9 darts each (3 visits). Highest total from those 9 darts wins. Pure scoring challenge.", config: JSON.stringify({ rounds: 3 }),                                                                             enabled: true, sortOrder: 60 },
    { key: "oche_roulette",        name: "Oche Roulette",             engine: "Custom",   category: "party",       description: "Random target called each round. Both must hit it in 3 darts. Miss = 0. Most pts after 9 rounds.", config: JSON.stringify({ rounds: 9, randomTarget: true }),                                                       enabled: true, sortOrder: 61 },
    { key: "one_eighty_challenge", name: "180 Challenge",             engine: "Custom",   category: "mini-games",  description: "Race to hit a perfect 180 (T20 T20 T20). First player to land one wins. 10 attempts each.",     config: JSON.stringify({ attempts: 10 }),                                                                         enabled: true, sortOrder: 62 },
    { key: "jdc_challenge_41",    name: "JDC Challenge 41",          engine: "JDCChallenge41",     category: "practice",    description: "3 phases: Shanghai 10–15, then D1–D20 and the bull (3 darts each), then Shanghai 15–20. A Shanghai is worth +50. Most points wins.", config: JSON.stringify({}),                                                                                enabled: true, sortOrder: 63 },
    { key: "exponential_bundle",  name: "Exponential Bundle",        engine: "ExponentialBundle",  category: "practice",    description: "Targets 7–12. On the target a single scores the number, a double its square, a treble its cube. Highest total wins.", config: JSON.stringify({}),                                                                               enabled: true, sortOrder: 64 },
    { key: "shooting_gallery",    name: "Shooting Gallery",          engine: "ShootingGallery",    category: "practice",    description: "5 random checkouts from 121–130 (double out). Score = darts used; bust or 9+ darts = 10. Lowest total wins.", config: JSON.stringify({}),                                                                                 enabled: true, sortOrder: 65 },
    { key: "dead_centre",         name: "Dead Centre (Kill Bull)",   engine: "DeadCentre",         category: "practice",    description: "Every dart must hit the bull (≥25). Miss = your score resets to 0. First to 300 wins.",           config: JSON.stringify({ target: 300 }),                                                                          enabled: true, sortOrder: 66 },
    { key: "high_low_sudden",     name: "High-Low (Sudden Death)",   engine: "HighLow",            category: "party",       description: "Low starts at 21. Your opening visit must score over 21 to set the high. Every visit after must score under the low or over the high — miss and you're straight out. Treble 1 scores 0.", config: JSON.stringify({ lives: 1 }), enabled: true, sortOrder: 67 },
    { key: "high_low_lives",      name: "High-Low (3 Lives)",        engine: "HighLow",            category: "party",       description: "Same as High-Low, but each player gets 3 lives before they're eliminated.",                        config: JSON.stringify({ lives: 3 }), enabled: true, sortOrder: 68 },
    { key: "straight_line",       name: "Straight Line",             engine: "Sequence",           category: "practice",    description: "Pick a starting number, then work Double → Big → Treble → Small → Bull → Bullseye across to its opposite number and back out the same way.", config: JSON.stringify({}), enabled: true, sortOrder: 69 },
    // 3 Darts: the league's own quick game, one visit each, highest wins, level means throw again. It was only
    // ever typed into Submit Match by hand before; now the scorer can play it and it records like any result.
    { key: "three_darts",         name: "3 Darts",                   engine: "CountUp",            category: "competitive", description: "One visit of 3 darts each. Highest score wins; if it's level, both throw again.", config: JSON.stringify({ rounds: 1, rethrowOnTie: true }), enabled: true, sortOrder: 9 },
    { key: "gauntlet",            name: "The Gauntlet",              engine: "Gauntlet",           category: "competitive", description: "Best of 3 games, one leg each of 301 or 501, Around the World and Cricket (whoever picks the X01 game chooses 301 or 501). The bull-up winner picks the first game and throws first, then the pick passes across. Game 3 is whatever's left.", config: JSON.stringify({ games: ["501", "atw", "cricket"] }), enabled: true, sortOrder: 70 },
  ];

  // ── Team / Multi-player game types ──────────────────────────────────────────
  const teamGames: GT[] = [
    { key: "team_501_doubles",     name: "501 Doubles (2v2)",        engine: "TeamX01",     category: "team", description: "2v2 team 501. Teammates share a score and alternate throws. Double out.", config: JSON.stringify({ startingScore: 501, doubleOut: true,  teamSize: 2 }), enabled: true, sortOrder: 70 },
    { key: "team_301_doubles",     name: "301 Doubles (2v2)",        engine: "TeamX01",     category: "team", description: "2v2 team 301. Double out. Shorter team format.",                         config: JSON.stringify({ startingScore: 301, doubleOut: true,  teamSize: 2 }), enabled: true, sortOrder: 71 },
    { key: "team_501_triples",     name: "501 Triples (3v3)",        engine: "TeamX01",     category: "team", description: "3v3 team 501. Three-person teams share a score. Double out.",            config: JSON.stringify({ startingScore: 501, doubleOut: true,  teamSize: 3 }), enabled: true, sortOrder: 72 },
    { key: "team_cricket_doubles", name: "Cricket Doubles (2v2)",    engine: "TeamCricket", category: "team", description: "2v2 team Cricket. Teammates share marks and score. Close 15–20 and bull.", config: JSON.stringify({ cutThroat: false, teamSize: 2 }),                   enabled: true, sortOrder: 73 },
    { key: "team_cricket_triples", name: "Cricket Triples (3v3)",    engine: "TeamCricket", category: "team", description: "3v3 team Cricket. Three-person teams close the board together.",          config: JSON.stringify({ cutThroat: false, teamSize: 3 }),                   enabled: true, sortOrder: 74 },
    { key: "killer_3player",       name: "Killer — 3 Players",       engine: "MultiKiller", category: "team", description: "3-player Killer. Each picks a double, become a Killer, eliminate the others. Last standing wins.", config: JSON.stringify({ lives: 3, playerCount: 3 }), enabled: true, sortOrder: 75 },
    { key: "killer_4player",       name: "Killer — 4 Players",       engine: "MultiKiller", category: "team", description: "4-player Killer. Every player for themselves. Last standing wins.",       config: JSON.stringify({ lives: 3, playerCount: 4 }),                       enabled: true, sortOrder: 76 },
    { key: "killer_5player",       name: "Killer — 5 Players",       engine: "MultiKiller", category: "team", description: "5-player Killer free-for-all.",                                          config: JSON.stringify({ lives: 3, playerCount: 5 }),                       enabled: true, sortOrder: 77 },
    { key: "killer_6player",       name: "Killer — 6 Players",       engine: "MultiKiller", category: "team", description: "6-player Killer — full office mayhem.",                                  config: JSON.stringify({ lives: 3, playerCount: 6 }),                       enabled: true, sortOrder: 78 },
    { key: "team_501_straight",    name: "501 Doubles – Straight Out",engine: "TeamX01",     category: "team",     description: "2v2 team 501. No double required to finish. Great for beginners.",                                                                              config: JSON.stringify({ startingScore: 501, doubleOut: false, teamSize: 2 }),    enabled: true, sortOrder: 79 },
    { key: "99_darts_standard",    name: "99 Darts (Standard)",       engine: "NinetyNine",  category: "practice", description: "Throw 99 darts at your chosen target. S=1, D=2, T=3.",                                                                                         config: JSON.stringify({ variant: "standard" }),                                  enabled: true, sortOrder: 80 },
    { key: "99_darts_doubles",     name: "99 Darts (Doubles)",        engine: "NinetyNine",  category: "practice", description: "Throw 99 darts — only doubles on your chosen target count. Each hit = 1.",                                                                      config: JSON.stringify({ variant: "doubles" }),                                   enabled: true, sortOrder: 81 },
    { key: "99_darts_trebles",     name: "99 Darts (Trebles)",        engine: "NinetyNine",  category: "practice", description: "Throw 99 darts — only trebles on your chosen target count. Each hit = 1.",                                                                      config: JSON.stringify({ variant: "trebles" }),                                   enabled: true, sortOrder: 82 },
  ];

  // ── Party Batch 2 — venue/app-inspired party games (Grand National, Hare and
  // Hounds, Prisoner, Knockout, Tennis, Follow the Leader, Battleship Darts,
  // Blind Killers) ────────────────────────────────────────────────────────────
  const partyBatch2: GT[] = [
    { key: "grand_national",       name: "Grand National",            engine: "Sequence",  category: "party", description: "Two laps of 1–20, then finish on D20 — the winning post. First around twice wins the race.", config: JSON.stringify({}),                     enabled: true, sortOrder: 90 },
    { key: "hare_and_hounds",      name: "Hare and Hounds",           engine: "Custom",    category: "party", description: "The Hare races round 1–20 to reach 20 first. The Hound chases the same path — catch the Hare's position to win.", config: JSON.stringify({}), enabled: true, sortOrder: 91 },
    { key: "prisoner",             name: "Prisoner",                  engine: "Custom",    category: "party", description: "Round the Clock 1–20, but hit the INNER single ring and you're jailed — skip your entire next visit.", config: JSON.stringify({}), enabled: true, sortOrder: 92 },
    { key: "knockout",             name: "Knockout",                  engine: "Custom",    category: "party", description: "Beat the previous visit's score or take a strike. Three strikes and you're out.", config: JSON.stringify({ strikes: 3 }), enabled: true, sortOrder: 93 },
    { key: "tennis",               name: "Darts Tennis",              engine: "Custom",    category: "party", description: "Serve 3 darts at your half of the board, return 3 back — highest visit total takes the point. Love-15-30-40, first to 4 wins the game, first to 3 games wins the match.", config: JSON.stringify({ gamesToWin: 3 }), enabled: true, sortOrder: 94 },
    { key: "follow_the_leader",    name: "Follow the Leader",         engine: "Custom",    category: "party", description: "The leader calls a target with one dart. The chaser has 3 darts to match it exactly or loses a life. Match it and the lead swaps.", config: JSON.stringify({ lives: 3 }), enabled: true, sortOrder: 95 },
    { key: "battleship_darts",     name: "Battleship Darts",          engine: "Custom",    category: "party", description: "A 6-cell fleet is hidden on each player's 1–20 grid. Fire at your opponent's numbers — sink their whole fleet to win.", config: JSON.stringify({}), enabled: true, sortOrder: 96 },
    { key: "blind_killers",        name: "Blind Killers",             engine: "Custom",    category: "party", description: "Everyone's double is secret — even to themselves. Hit your own to go live, hit a live opponent's to take a life. 3 lives each.", config: JSON.stringify({ lives: 3 }), enabled: true, sortOrder: 97 },
  ];

  // ── Party Batch 3 — venue-matched party games (Donkey Derby, Limbo, Snakes
  // & Ladders, Quackshot from Flight Club; Fight Game from Dartsee) — built to
  // match how these venues' own apps present them, so returning players
  // recognise the game rather than learning a TKDL-only variant ─────────────
  const partyBatch3: GT[] = [
    { key: "donkey_derby",         name: "Donkey Derby",              engine: "Custom",    category: "party", description: "Each donkey gets a random racing number. Hit your own number to advance a length, hit your rival's to knock them back. First to 20 lengths wins.", config: JSON.stringify({}), enabled: true, sortOrder: 98 },
    { key: "limbo",                name: "Limbo",                     engine: "Custom",    category: "party", description: "Score under the bar to clear it — the bar starts at 60 and only ever drops to whatever you scored. Miss it and lose a life. 3 lives each.", config: JSON.stringify({ startBar: 60, lives: 3 }), enabled: true, sortOrder: 99 },
    { key: "snakes_ladders",       name: "Snakes & Ladders",          engine: "Custom",    category: "party", description: "A real 30-square board. One dart converts to a 1-6 roll (Bull = 6) — land on a ladder and climb, land on a snake and slide. First to square 30 wins.", config: JSON.stringify({}), enabled: true, sortOrder: 100 },
    { key: "quackshot",            name: "Quackshot",                 engine: "Custom",    category: "party", description: "8 rounds, highest score wins. Double Bull +3, Bull +2, Inner Single +1, Treble -2, Outer Single -1, Double/Miss 0 — the treble is a trap, worth less than missing wide.", config: JSON.stringify({ rounds: 8 }), enabled: true, sortOrder: 101 },
    { key: "fight_game",           name: "Fight Game",                engine: "Custom",    category: "party", description: "Each fighter gets a random power number. Hit your rival's number to damage them, hit your own to heal. 9 HP each — first to finish off their rival wins.", config: JSON.stringify({ hp: 9 }), enabled: true, sortOrder: 102 },
  ];

  // ── Training games (23 Dec 2026): GoDartsPro-style drills. Hidden from the picker unless the "training" switch is on.
  const training: GT[] = [
    { key: "two_thirds",          name: "Two Thirds",          engine: "Training", category: "practice", description: "A double each round. Hit it with two of your three darts to pass; miss and you lose one of 3 lives.", config: "{}", enabled: true },
    { key: "big_fish",            name: "Big Fish",            engine: "Training", category: "practice", description: "10 visits: two darts to score, the third at the bull. Bullseye doubles the visit. T20 T20 Bull = 240.", config: "{}", enabled: true },
    { key: "doubles_lock",        name: "Doubles Lock",        engine: "Training", category: "practice", description: "D20 down to D1 and the bull, one visit each, played like a checkout. Lock as many as you can.", config: "{}", enabled: true },
    { key: "catch_40",            name: "Catch 40",            engine: "Training", category: "practice", description: "Check out every number from 61 to 100 with two visits each. 3 points in 2 darts, 2 in 3, 1 in the second visit.", config: "{}", enabled: true },
    { key: "nine_dart_121",       name: "121",                 engine: "Training", category: "practice", description: "Nine darts to check out 121. Finish it and go up one; miss and go again. 10 rounds.", config: "{}", enabled: true },
    { key: "matchplay_checkouts", name: "Matchplay Checkouts", engine: "Training", category: "practice", description: "10 random finishes from 61 to 120, two visits each. 2 points first visit, 1 second.", config: "{}", enabled: true },
  ];

  // ── Dice Darts (30 Dec 2026): its own page, behind the "dice_darts" switch. Its rules are in the web app's lib/dice-darts.ts.
  const diceDarts: GT[] = [
    { key: "dice_darts", name: "Dice Darts", engine: "DiceDarts", category: "party", description: "Roll the challenge dice, tap the side it landed on, then throw. 301, 501 or 701, with whatever the dice did to it.", config: "{}", enabled: true, sortOrder: 5, rulesText: "OBJECTIVE: Get from 301, 501 or 701 to zero, finishing on a double, while the dice change the rules.\n\nHOW TO PLAY: Before you throw, roll the dice for real and tap the side it landed on. The scorer applies it and shows what you need. The official rules are one dice for each leg, picked by whoever throws first. Everyone rolls it before every visit and nobody can swap it until the leg is won. If you'd rather, you can stack all the dice, pick one each roll, or keep a roll for the whole leg, set or match.\n\nWINS ON EVERY COLOUR (optional): Each leg is played with one colour, start to finish: green for Noob, blue for Casual, red for Corrupt, white for a normal leg. You can't switch to an easier dice for the finish. Win the leg and it counts for that colour. First to the target on every colour wins the match.\n\nNOOB DICE: Single Use: each number only scores once a visit. Extra Turn: twice the darts, all in one visit. Even Only and Odd Only: the other numbers score nothing; 25 is odd and the bull is even. Counter Attack: what you score goes on everyone else too, even past the start. Place a Dart: put your first dart in by hand.\n\nCASUAL DICE: Double Points: every dart counts double. Off Hand: throw with your weaker hand. Bullseye: 50 comes off before you throw, unless you have 51 or less. Lose a Dart: two darts. Extra Dart: four darts. Double In: nothing scores until you hit a double.\n\nCORRUPT DICE: No Flights: take them off. Flights First: throw them backwards. Three Together: all from one hand at once. Kneeling: or sitting down. Two Steps Back: from behind the line. Bullseye Only: just 25 and the bull score. Keep everyone well back for the wild ones.\n\nBUSTS: A bust ends the visit, puts you back where you started it, and adds nothing to anyone.\n\nLONG ROLLS: From 170 down you roll every visit, unless that's switched off. Only one player can hold Counter Attack at a time.\n\nWINNING: First to zero on a double takes the leg. These games stay out of your averages, records and Shadow." },
  ];

  await db.insert(gameTypesTable).values([...defaults, ...extra, ...teamGames, ...partyBatch2, ...partyBatch3, ...training, ...diceDarts]).onConflictDoNothing();

  // Dice Darts' rules were reworded after it went live: refresh them once (only while they still say the old text).
  await db.execute(sql`UPDATE game_types SET rules_text = ${diceDarts[0].rulesText} WHERE key = 'dice_darts' AND rules_text LIKE '%The leaflet''s way%'`).catch(() => {});

  // The Gauntlet's X01 game can now be 301 or 501: refresh the description once (only while it still says the old text).
  await db.execute(sql`UPDATE game_types SET description = ${"Best of 3 games, one leg each of 301 or 501, Around the World and Cricket (whoever picks the X01 game chooses 301 or 501). The bull-up winner picks the first game and throws first, then the pick passes across. Game 3 is whatever's left."}
    WHERE key = 'gauntlet' AND description LIKE 'Best of 3 games, one leg each of 501,%'`).catch(() => {});

  // ── One-time fixups for rows already seeded by an earlier boot ─────────────
  // onConflictDoNothing() above never touches a row that already exists, so a
  // key whose engine/config changed after it first shipped needs an explicit
  // UPDATE here (guarded so it's a no-op once applied, and harmless to re-run
  // every boot). This is the same handful of bugs the visual audit found:
  // no_black and shanghai_sudden_death were stuck on the Custom engine with no
  // real scorer, and high_score_9's config used a field CountUpScorer never
  // read, so it silently played as a 501 race instead of a 9-dart challenge.
  await db.execute(sql`
    UPDATE game_types SET engine = 'CountUp', config = '{"noOuterBull":true,"target":301}'
    WHERE key = 'no_black' AND engine <> 'CountUp'
  `);
  await db.execute(sql`
    UPDATE game_types SET engine = 'Sequence'
    WHERE key = 'shanghai_sudden_death' AND engine <> 'Sequence'
  `);
  await db.execute(sql`
    UPDATE game_types SET config = '{"rounds":3}'
    WHERE key = 'high_score_9' AND config <> '{"rounds":3}'
  `);
  await db.execute(sql`
    UPDATE game_types SET config = '{"callDouble":true,"startScore":301}'
    WHERE key = 'pick_a_double' AND config NOT LIKE '%startScore%'
  `);

  // Bermuda Triangle is Halve-It scoring over 13 set rounds, not a race:
  // move existing rows onto the HalveIt engine with the right description.
  await db.execute(sql`
    UPDATE game_types SET engine = 'HalveIt', config = '{}',
      description = '13 rounds: 12–14, any double, 15–17, any treble, 18–20, 25, bullseye. Miss a round and your score halves.'
    WHERE key = 'bermuda_triangle' AND engine <> 'HalveIt'
  `);

  // Around the World now finishes 25 then bullseye, with doubles/trebles
  // skipping ahead — refresh the old one-line description to match.
  await db.execute(sql`
    UPDATE game_types SET description = '1–20 in order (doubles and trebles skip ahead), then 25, then bullseye.'
    WHERE key = 'around_the_world' AND description = 'Hit 1–20 in order, then bull to win.'
  `);

  // Add rules_text column if not present (safe to run every boot)
  await db.execute(sql`ALTER TABLE game_types ADD COLUMN IF NOT EXISTS rules_text TEXT`);

  logger.info(`Game types seeded (${defaults.length + extra.length + teamGames.length} declared, skipping existing)`);
}

// The `matches` table's DDL otherwise lives entirely in the Drizzle schema
// (applied via `drizzle-kit push`, a manual step) — but that step is easy to
// forget before a deploy, and Render's build/start commands never run it.
// These milestone-count columns follow the same self-healing ADD COLUMN IF
// NOT EXISTS pattern already used for practice_sessions/game_types/players
// above, so a normal git push + redeploy is enough on its own.
async function seedMatchesMilestoneColumns() {
  await db.execute(sql`ALTER TABLE matches ADD COLUMN IF NOT EXISTS winner_100s INTEGER`);
  await db.execute(sql`ALTER TABLE matches ADD COLUMN IF NOT EXISTS winner_140s INTEGER`);
  await db.execute(sql`ALTER TABLE matches ADD COLUMN IF NOT EXISTS winner_170s INTEGER`);
  await db.execute(sql`ALTER TABLE matches ADD COLUMN IF NOT EXISTS loser_100s  INTEGER`);
  await db.execute(sql`ALTER TABLE matches ADD COLUMN IF NOT EXISTS loser_140s  INTEGER`);
  await db.execute(sql`ALTER TABLE matches ADD COLUMN IF NOT EXISTS loser_170s  INTEGER`);
  logger.info("Matches milestone columns ready");
}

// Standalone table for the "favourite a card in my collection" feature on the
// account page — deliberately NOT the same thing as card_clash_favorites
// (which is per-game-mode equip-loadout favourites, keyed by the uuid
// card_definitions.card_id). This one just needs a simple per-player boolean
// against the small numeric ids used by the static COLLECTIBLE_CARDS list.
async function seedCardFavorites() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS card_favorites (
      player_id  INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      card_id    INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (player_id, card_id)
    )
  `);
  logger.info("Card favorites table ready");
}

// Personal Goals (see routes/goals.ts) — a player's own self-set targets
// (Elo / career wins / achievements unlocked), each with a progress bar on
// the account page. achieved_at is set lazily the first time a GET notices
// current_value has crossed target_value, not by a background job.
async function seedPlayerGoals() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS player_goals (
      id           SERIAL PRIMARY KEY,
      player_id    INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      goal_type    TEXT NOT NULL,
      target_value INTEGER NOT NULL,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      achieved_at  TIMESTAMPTZ
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_player_goals_player ON player_goals(player_id)`);

  // Achievement timestamps belong to the event that crossed the target,
  // not to whichever later page view happened to notice it. Database
  // triggers cover every match/achievement write path in one place and let
  // GET /players/:id/goals remain a read-only, cache-friendly endpoint.
  await db.execute(sql`
    CREATE OR REPLACE FUNCTION mark_numeric_player_goals_achieved()
    RETURNS TRIGGER AS $$
    BEGIN
      UPDATE player_goals
      SET achieved_at = NOW()
      WHERE player_id = NEW.id
        AND achieved_at IS NULL
        AND ((goal_type = 'elo' AND NEW.elo >= target_value)
          OR (goal_type = 'career_wins' AND NEW.career_wins >= target_value));
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql
  `);
  await db.execute(sql`DROP TRIGGER IF EXISTS trg_mark_numeric_player_goals ON players`);
  await db.execute(sql`
    CREATE TRIGGER trg_mark_numeric_player_goals
    AFTER UPDATE OF elo, career_wins ON players
    FOR EACH ROW EXECUTE FUNCTION mark_numeric_player_goals_achieved()
  `);

  await db.execute(sql`
    CREATE OR REPLACE FUNCTION mark_achievement_goals_achieved()
    RETURNS TRIGGER AS $$
    BEGIN
      UPDATE player_goals g
      SET achieved_at = NOW()
      WHERE g.player_id = NEW.player_id
        AND g.goal_type = 'achievements'
        AND g.achieved_at IS NULL
        AND (SELECT COUNT(*) FROM player_achievements pa WHERE pa.player_id = NEW.player_id) >= g.target_value;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql
  `);
  await db.execute(sql`DROP TRIGGER IF EXISTS trg_mark_achievement_goals ON player_achievements`);
  await db.execute(sql`
    CREATE TRIGGER trg_mark_achievement_goals
    AFTER INSERT ON player_achievements
    FOR EACH ROW EXECUTE FUNCTION mark_achievement_goals_achieved()
  `);

  // One-time-safe backfill for goals crossed before these triggers existed.
  await db.execute(sql`
    UPDATE player_goals g
    SET achieved_at = NOW()
    FROM players p
    WHERE g.player_id = p.id
      AND g.achieved_at IS NULL
      AND ((g.goal_type = 'elo' AND p.elo >= g.target_value)
        OR (g.goal_type = 'career_wins' AND p.career_wins >= g.target_value)
        OR (g.goal_type = 'achievements' AND
          (SELECT COUNT(*) FROM player_achievements pa WHERE pa.player_id = p.id) >= g.target_value))
  `);
  logger.info("Player goals table ready");
}

// Boss Battle Mode: which bosses each player has beaten, so the ladder page
// knows what's unlocked. Pure arcade — never touches matches/Elo, so a
// simple per-player/boss row is all that's needed.
//
// boss_battle_stats is a separate table (not just extra columns on progress)
// because it needs a row from a player's very first ATTEMPT at a boss, win
// or lose — boss_battle_progress only ever gets a row once a boss is
// actually beaten, so it can't hold an attempts counter that should already
// be ticking up before the first win.
async function seedBossBattleProgress() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS boss_battle_progress (
      player_id   INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      boss_id     TEXT NOT NULL,
      defeated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (player_id, boss_id)
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS boss_battle_stats (
      player_id    INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      boss_id      TEXT NOT NULL,
      attempts     INTEGER NOT NULL DEFAULT 0,
      wins         INTEGER NOT NULL DEFAULT 0,
      best_seconds INTEGER,
      clean_sweep  BOOLEAN NOT NULL DEFAULT FALSE,
      highest_ascension INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, boss_id)
    )
  `);
  await db.execute(sql`ALTER TABLE boss_battle_stats ADD COLUMN IF NOT EXISTS clean_sweep BOOLEAN NOT NULL DEFAULT FALSE`);
  await db.execute(sql`ALTER TABLE boss_battle_stats ADD COLUMN IF NOT EXISTS highest_ascension INTEGER NOT NULL DEFAULT 0`);
  logger.info("Boss battle progress + stats tables ready");
}

// Board Curse Mode: Solo mode's persistent state is two personal bests per
// player per game type — fewest visits to close out a single leg, and the
// longest Endless streak (legs survived back-to-back before stopping).
// Either can be null (a player may have one best but not the other yet).
async function seedBoardCurseBest() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS board_curse_best (
      player_id   INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      game_type   TEXT NOT NULL,
      best_visits INTEGER,
      best_streak INTEGER,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (player_id, game_type)
    )
  `);
  // Safe no-op if the table already has these — covers anyone who already
  // ran the earlier NOT NULL / no-streak version of this table locally.
  await db.execute(sql`ALTER TABLE board_curse_best ALTER COLUMN best_visits DROP NOT NULL`);
  await db.execute(sql`ALTER TABLE board_curse_best ADD COLUMN IF NOT EXISTS best_streak INTEGER`);
  logger.info("Board curse best table ready");
}

// Board Curse Mode: simple bragging-rights win/loss record vs Bot and vs
// Local Player, kept from the perspective of whoever's logged in on this
// device (Local's second "player" is just a typed name, not an account).
async function seedBoardCurseRecords() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS board_curse_records (
      player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      format    TEXT NOT NULL,
      wins      INTEGER NOT NULL DEFAULT 0,
      losses    INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, format)
    )
  `);
  logger.info("Board curse records table ready");
}

// One shared event ledger for the arcade modes. The existing progress/best
// tables remain the fast source for ladders and personal records; this table
// preserves each actual run so players can see recent history, TKDL LIVE can
// report real arcade milestones, and admins can balance modes from evidence.
async function seedArcadeRuns() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS arcade_runs (
      id               SERIAL PRIMARY KEY,
      player_id        INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      mode             TEXT NOT NULL,
      game_type        TEXT,
      format           TEXT,
      boss_id          TEXT,
      opponent_label   TEXT,
      outcome          TEXT NOT NULL,
      elapsed_seconds  INTEGER,
      visits           INTEGER,
      streak           INTEGER,
      milestone_kind   TEXT,
      milestone_label  TEXT,
      metadata         JSONB NOT NULL DEFAULT '{}'::jsonb,
      played_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_arcade_runs_player_played ON arcade_runs(player_id, played_at DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_arcade_runs_mode_played ON arcade_runs(mode, played_at DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_arcade_runs_milestone ON arcade_runs(played_at DESC) WHERE milestone_kind IS NOT NULL`);
  logger.info("Arcade run history table ready");
}

// Backs drill-progress-service.ts, which was fully written (real mastery/
// trend queries) but never had its table created — nothing currently writes
// to it (no drill-runner UI calls POST .../drills/complete yet), so the
// drill progress / adaptive difficulty widgets will honestly show "no drills
// yet" until such a flow exists, rather than erroring.

// Doubles Event storage. These tables were never actually added to the boot
// sequence when the feature shipped (the original commit's own note said as
// much) — they only ever existed on Render because someone created them by
// hand directly against the production database, which is why a from-
// scratch boot (a fresh dev DB, a review app) throws "relation doubles_teams
// does not exist" the moment a season resets and tries to draw teams.
// IF NOT EXISTS makes this a no-op against that already-patched production
// database and a real fix everywhere else.
async function seedDoublesTables() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS doubles_teams (
      id            SERIAL PRIMARY KEY,
      season_id     INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
      player1_id    INTEGER NOT NULL REFERENCES players(id),
      player2_id    INTEGER NOT NULL REFERENCES players(id),
      player3_id    INTEGER REFERENCES players(id),
      team_name     TEXT NOT NULL,
      points        INTEGER NOT NULL DEFAULT 50,
      peak_points   INTEGER NOT NULL DEFAULT 50,
      elo           INTEGER NOT NULL DEFAULT 1000,
      wins          INTEGER NOT NULL DEFAULT 0,
      losses        INTEGER NOT NULL DEFAULT 0,
      is_eliminated BOOLEAN NOT NULL DEFAULT false,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS doubles_matches (
      id             SERIAL PRIMARY KEY,
      season_id      INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
      winner_team_id INTEGER NOT NULL REFERENCES doubles_teams(id) ON DELETE CASCADE,
      loser_team_id  INTEGER NOT NULL REFERENCES doubles_teams(id) ON DELETE CASCADE,
      stake          INTEGER NOT NULL,
      elo_change     INTEGER,
      game_type      TEXT,
      notes          TEXT,
      played_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  logger.info("Doubles Event tables ready");
}

// Shift Wars: 3 fixed department teams (Fresh, Twilight, Shift Leader) competing
// on the same points/wager mechanic as the Doubles Event, but with no random
// draw/reroll — the roster is a manual, admin-managed, permanent assignment
// (a player's own department), and admin can edit each team's starting points
// at any time. Points-only, no ELO — this is a simpler, standings-free ladder.
// Also runs as its own monthly league alongside singles: performSeasonReset()
// resets each team's points/peak/record back to starting_points every reset,
// same cadence as singles, but never touches the roster or team rows themselves.
async function seedShiftWars() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS shift_wars_teams (
      id         SERIAL PRIMARY KEY,
      name       TEXT NOT NULL UNIQUE,
      points     INTEGER NOT NULL DEFAULT 0,
      peak_points INTEGER NOT NULL DEFAULT 0,
      wins       INTEGER NOT NULL DEFAULT 0,
      losses     INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS shift_wars_matches (
      id              SERIAL PRIMARY KEY,
      winner_team_id  INTEGER NOT NULL REFERENCES shift_wars_teams(id) ON DELETE CASCADE,
      loser_team_id   INTEGER NOT NULL REFERENCES shift_wars_teams(id) ON DELETE CASCADE,
      stake           INTEGER NOT NULL,
      game_type       TEXT,
      notes           TEXT,
      played_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  // Snapshot of each team's standing at the end of every monthly reset, taken
  // right before points/record are cleared for the new month — otherwise a
  // department's whole month would vanish with no record of who won it, unlike
  // Doubles Event (new rows per season) or singles (season_standings).
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS shift_wars_season_history (
      id          SERIAL PRIMARY KEY,
      season_id   INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
      team_id     INTEGER NOT NULL REFERENCES shift_wars_teams(id) ON DELETE CASCADE,
      team_name   TEXT NOT NULL,
      points      INTEGER NOT NULL,
      wins        INTEGER NOT NULL,
      losses      INTEGER NOT NULL,
      is_champion BOOLEAN NOT NULL DEFAULT false,
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  // Which department team each player belongs to — nullable, admin-assigned,
  // and never auto-reshuffled (unlike Doubles Event's random draw).
  await db.execute(sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS shift_wars_team_id INTEGER REFERENCES shift_wars_teams(id)`);

  // The baseline each team's points reset to at the start of every new season —
  // distinct from `points` (the live, currently-in-play value) so an admin can
  // still correct a team's live points mid-month without moving what next
  // month resets to. Backfilled from the live points the first time this column
  // appears, so an install that predates monthly resets gets a sane starting
  // value instead of 0; from then on it's only ever changed by an explicit
  // "starting points" edit in the admin panel.
  await db.execute(sql`ALTER TABLE shift_wars_teams ADD COLUMN IF NOT EXISTS starting_points INTEGER NOT NULL DEFAULT 0`);
  await db.execute(sql`UPDATE shift_wars_teams SET starting_points = points WHERE starting_points = 0`);

  // Seed the 3 teams once with their agreed starting points. ON CONFLICT DO
  // NOTHING so this never overwrites admin edits to points on a later restart.
  // Team Shift Leader is skipped once the November rename has happened, so a
  // server restart cannot recreate a duplicate under its retired name.
  await db.execute(sql`
    INSERT INTO shift_wars_teams (name, points, peak_points, starting_points) VALUES
      ('Team Fresh', 125, 125, 125),
      ('Team Twilight', 75, 75, 75)
    ON CONFLICT (name) DO NOTHING
  `);
  await db.execute(sql`
    INSERT INTO shift_wars_teams (name, points, peak_points, starting_points)
    SELECT 'Team Shift Leader', 50, 50, 50
    WHERE NOT EXISTS (SELECT 1 FROM shift_wars_teams WHERE name = 'Team Leadership')
    ON CONFLICT (name) DO NOTHING
  `);
  logger.info("Shift Wars tables ready");
}

async function seedDrillCompletions() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS drill_completions (
      id               SERIAL PRIMARY KEY,
      player_id        INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      drill_id         TEXT NOT NULL,
      drill_title      TEXT NOT NULL,
      completed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      duration_minutes INTEGER,
      score            NUMERIC,
      notes            TEXT,
      difficulty       TEXT
    )
  `);
  logger.info("Drill completions table ready");
}

async function seedPractice() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS practice_sessions (
      id               SERIAL PRIMARY KEY,
      player1_id       INTEGER REFERENCES players(id) ON DELETE SET NULL,
      player2_id       INTEGER REFERENCES players(id) ON DELETE SET NULL,
      game_type_key    TEXT NOT NULL,
      game_type_name   TEXT NOT NULL,
      winner_idx       INTEGER,
      detail           TEXT,
      darts_thrown     INTEGER,
      duration_seconds INTEGER,
      session_data     JSONB,
      created_at       TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  // Add columns introduced after initial table creation (safe to run every boot)
  await db.execute(sql`ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS p1_darts              INTEGER`);
  await db.execute(sql`ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS p1_score              INTEGER`);
  await db.execute(sql`ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS p1_180s              INTEGER DEFAULT 0`);
  await db.execute(sql`ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS p1_checkout_attempts  INTEGER DEFAULT 0`);
  await db.execute(sql`ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS p1_checkout_hits      INTEGER DEFAULT 0`);
  // P2 stat columns — populated in human-vs-human sessions tracked via the live scorer
  await db.execute(sql`ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS p2_darts              INTEGER`);
  await db.execute(sql`ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS p2_score              INTEGER`);
  await db.execute(sql`ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS p2_180s              INTEGER DEFAULT 0`);
  await db.execute(sql`ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS p2_checkout_attempts  INTEGER DEFAULT 0`);
  await db.execute(sql`ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS p2_checkout_hits      INTEGER DEFAULT 0`);
  logger.info("Practice sessions table ready");

  // Per-mode access flags on players (all default true so existing players get full access)
  await db.execute(sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS practice_enabled  BOOLEAN NOT NULL DEFAULT true`);
  await db.execute(sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS tour_enabled       BOOLEAN NOT NULL DEFAULT true`);
  await db.execute(sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS m501_enabled       BOOLEAN NOT NULL DEFAULT true`);
  await db.execute(sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS shadow_bot_enabled BOOLEAN NOT NULL DEFAULT true`);
  await db.execute(sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS last_free_pack_claim_time TIMESTAMPTZ`);
}

async function seedMatchParticipants() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS match_participants (
      id          SERIAL PRIMARY KEY,
      match_id    INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      player_id   INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      player_name TEXT NOT NULL,
      team        TEXT NOT NULL,
      position    INTEGER NOT NULL DEFAULT 0
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_mp_match_id ON match_participants(match_id)`);
  logger.info("match_participants table ready");
}

async function seedMaster501() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS master501_progress (
      id            SERIAL PRIMARY KEY,
      player_id     INTEGER NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
      current_tier  INTEGER NOT NULL DEFAULT 1,
      current_round INTEGER NOT NULL DEFAULT 1,
      updated_at    TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS master501_runs (
      id           SERIAL PRIMARY KEY,
      player_id    INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      tier         INTEGER NOT NULL,
      round        INTEGER NOT NULL,
      dart_limit   INTEGER NOT NULL,
      legs_format  INTEGER NOT NULL,
      legs_won     INTEGER NOT NULL DEFAULT 0,
      legs_lost    INTEGER NOT NULL DEFAULT 0,
      result       TEXT,
      started_at   TIMESTAMPTZ DEFAULT NOW(),
      completed_at TIMESTAMPTZ
    )
  `);
  logger.info("master501 tables ready");
}

async function seedShadowBotAchievements() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS shadow_bot_achievements (
      id              SERIAL PRIMARY KEY,
      player_id       INTEGER NOT NULL,
      achievement_key TEXT NOT NULL,
      unlocked_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      context         JSONB,
      UNIQUE(player_id, achievement_key)
    )
  `);
  logger.info("shadow_bot_achievements table ready");
}

async function seedPlayoffMatches() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS playoff_matches (
      id          SERIAL PRIMARY KEY,
      season_id   INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
      player1_id  INTEGER NOT NULL REFERENCES players(id),
      player2_id  INTEGER NOT NULL REFERENCES players(id),
      winner_id   INTEGER REFERENCES players(id),
      round       TEXT NOT NULL DEFAULT 'final',
      game_type   TEXT NOT NULL DEFAULT '501',
      notes       TEXT,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_playoff_matches_season ON playoff_matches(season_id)`);
  logger.info("playoff_matches table ready");
}

async function seedSessions() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS sessions (
      sid    VARCHAR      NOT NULL PRIMARY KEY,
      sess   JSON         NOT NULL,
      expire TIMESTAMP(6) NOT NULL
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS "IDX_sessions_expire" ON sessions (expire)`);
  logger.info("Sessions table ready");
}

async function seedUsers() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS users (
      id            SERIAL PRIMARY KEY,
      username      TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      player_id     INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      is_admin      BOOLEAN NOT NULL DEFAULT false,
      last_login_at TIMESTAMPTZ,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_users_player_id ON users(player_id)`);
  logger.info("Users table ready");

  // Bootstrap first admin if SETUP_ADMIN_PASSWORD is set and no users exist yet
  const setupPwd = process.env.SETUP_ADMIN_PASSWORD;
  if (setupPwd) {
    const existing = (await db.execute(sql`SELECT COUNT(*)::int AS c FROM users`)).rows[0] as { c: number };
    if (Number(existing.c) === 0) {
      const graemeRow = (await db.execute(sql`SELECT id FROM players WHERE LOWER(name) = 'graeme' LIMIT 1`)).rows[0] as { id: number } | undefined;
      if (graemeRow) {
        const hash = await bcrypt.hash(setupPwd, 12);
        await db.execute(sql`
          INSERT INTO users (username, password_hash, player_id, is_admin)
          VALUES ('graeme', ${hash}, ${graemeRow.id}, true)
          ON CONFLICT (username) DO NOTHING
        `);
        logger.info("Bootstrap admin account created for graeme");
      }
    }
  }
}

/**
 * Runs one startup step in isolation: a failure here is logged and init()
 * moves on to the next step, instead of the failure propagating out of
 * init() entirely. Without this, initApp() below rethrows any escaped error
 * up to index.ts's start(), which calls process.exit(1) before ever
 * listening — meaning a single bad step (a transient DDL lock timeout on
 * one migration, a seed hiccup) takes down the ENTIRE server on deploy,
 * not just that one step. That's a strictly worse failure mode than the
 * "server looks healthy but some tables are missing" problem index.ts's own
 * comment is guarding against — this restores per-step isolation so that
 * guard only fires on something actually catastrophic (e.g. the database
 * itself unreachable), not on any one of the ~40 individual steps below.
 */
let collectingSchemaFailures = false;
let schemaFailureCount = 0;
let completedSchemaMigrations = new Set<string>();
let schemaMigrationLedgerReady = false;
let startupStepTimings: { name: string; durationMs: number; ok: boolean; skipped?: boolean }[] = [];

async function runInitStep(name: string, fn: () => Promise<unknown> | unknown): Promise<boolean> {
  const startedAt = Date.now();
  try {
    await fn();
    const durationMs = Date.now() - startedAt;
    startupStepTimings.push({ name, durationMs, ok: true });
    if (durationMs >= 250) logger.info({ step: name, durationMs }, "Slow startup step complete");
    return true;
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    startupStepTimings.push({ name, durationMs, ok: false });
    if (collectingSchemaFailures) schemaFailureCount++;
    logger.error({ err, step: name, durationMs }, `Startup step "${name}" failed — continuing with the rest of init()`);
    return false;
  }
}

async function runMigrationStep(name: string, fn: () => Promise<unknown> | unknown): Promise<void> {
  if (collectingCareerSteps) careerSchemaRepairSteps.push([name, fn]);
  if (schemaMigrationLedgerReady && completedSchemaMigrations.has(name)) {
    startupStepTimings.push({ name, durationMs: 0, ok: true, skipped: true });
    return;
  }

  const ok = await runInitStep(name, fn);
  if (!ok || !schemaMigrationLedgerReady) return;

  const recorded = await runInitStep(`${name}:record`, () => markSchemaMigrationComplete(name));
  if (recorded) completedSchemaMigrations.add(name);
}

// Only use runMigrationStep for immutable migrations that propagate failure
// to their caller. Several older migration helpers deliberately catch errors
// per statement so later statements can continue; those remain runInitStep
// checks because marking a partially-applied helper complete would prevent a
// later deployment from repairing it.

let careerSchemaRepairSteps: [string, () => Promise<unknown> | unknown][] = [];
let collectingCareerSteps = false;

/**
 * Production can be short of schema a fresh database has (a ledgered migration that failed and never recorded, or one
 * edited after it was recorded). Find that drift; if there is any, log exactly what, run the Career migrations again
 * regardless of the ledger (they are idempotent on populated data) and the repair, then check again.
 */
async function verifyCareerSchema() {
  const before = await db.transaction(tx => findCareerSchemaDrift(tx));
  if (driftCount(before) === 0) return;
  logger.error({ drift: before }, `Career schema drift: ${driftCount(before)} difference(s) from the expected schema; re-running Career migrations`);
  for (const [name, fn] of careerSchemaRepairSteps) await runInitStep(`${name}:drift-repair`, fn);
  await runInitStep("repairCareerSchema:drift-repair", () => repairCareerSchema(db));
  await runInitStep("syncCareerEventDefinitions:drift-repair", () => syncCareerEventDefinitions(db));
  let after = await db.transaction(tx => findCareerSchemaDrift(tx));
  if (after.missingColumns.length) {
    const added: string[] = [];
    for (const key of after.missingColumns) {
      try { added.push(...await db.transaction(tx => addMissingCareerColumns(tx, [key]))); }
      catch (err) { logger.error({ err, column: key }, "Career schema drift: could not add column"); }
    }
    logger.warn({ added }, "Career schema drift: added columns the migrations could not");
    after = await db.transaction(tx => findCareerSchemaDrift(tx));
  }
  if (driftCount(after) === 0) logger.info({ repaired: before }, "Career schema drift repaired");
  else throw new Error(`Career schema drift remains after repair: ${JSON.stringify(after)}`);
}

async function initSchemaAndData(): Promise<boolean> {
  collectingSchemaFailures = true;
  schemaFailureCount = 0;
  startupStepTimings = [];
  completedSchemaMigrations = new Set();
  careerSchemaRepairSteps = [];
  schemaMigrationLedgerReady = await runInitStep("ensureSchemaMigrationLedger", ensureSchemaMigrationLedger);
  if (schemaMigrationLedgerReady) {
    schemaMigrationLedgerReady = await runInitStep("loadCompletedSchemaMigrations", async () => {
      completedSchemaMigrations = await loadCompletedSchemaMigrations();
    });
  }
  // Multi-tenant foundation — must run before anything that reads/writes
  // league-scoped tables (seedSettings included, right below).
  await runMigrationStep("addLeaguesTable", addLeaguesTable);
  await runMigrationStep("addSettingsLeagueId", addSettingsLeagueId);
  await runInitStep("seedSettings", seedSettings);
  await runInitStep("initializeCardTables", initializeCardTables);
  // Card Clash used to mutate its schema as a fire-and-forget side effect of
  // importing the route module. Keeping it in the readiness-gated startup
  // sequence prevents requests racing those ALTER TABLE statements.
  // Card Clash is benched (lib/card-clash-bench.ts): its own schema fixes, scheduler and season checks don't run.
  if (!CARD_CLASH_BENCHED) {
    await runInitStep("initializeCardClashSchema", initializeCardClashSchema);
    await runInitStep("ensureCardClashAchievementTables", ensureCardClashAchievementTables);
  }
  await runInitStep("initializeFeatureFlags", initializeFeatureFlags);
  // Record the ledgered Career migrations as they go, so the schema drift check at the end of init can run them again.
  collectingCareerSteps = true;
  await runMigrationStep("createCareerSavesA1", () => createCareerSaves(db));
  await runMigrationStep("createCareerWorldA2", () => createCareerWorld(db));
  await runMigrationStep("createCareerSponsorshipFoundationSPA1", () => createCareerSponsorshipFoundation(db));
  await runMigrationStep("createCareerCalendarA3", () => createCareerCalendar(db));
  await runMigrationStep("createCareerFinanceA4", () => createCareerFinance(db));
  // P0-1 (restored): dropped in 5c51822; Career creation and the commercial inbox need these tables.
  await runMigrationStep("createCareerSPHCommercial", () => createCareerSPHCommercial(db));
  await runMigrationStep("createCareerSponsorJourneysSPB", () => createCareerSponsorJourneysSPB(db));
  await runMigrationStep("createCareerSponsorJourneysSPB3", () => createCareerSponsorJourneysSPB3(db));
  await runMigrationStep("upgradeCareerSponsorRoundsSPB4", () => upgradeCareerSponsorRoundsSPB4(db));
  await runMigrationStep("createCareerFinanceSPC", () => createCareerFinanceSPC(db));
  await runMigrationStep("createCareerSponsorHQSPD", () => createCareerSponsorHQSPD(db));
  await runMigrationStep("createCareerNpcSponsorMarketSPF", () => createCareerNpcSponsorMarketSPF(db));
  await runMigrationStep("addContractConcludedSponsorEventSPE1", () => addContractConcludedSponsorEventSPE1(db));
  await runMigrationStep("addScheduledSponsorRenewalsSPE1B", () => addScheduledSponsorRenewalsSPE1B(db));
  await runMigrationStep("createCareerSponsorContractActionsSPE2", () => createCareerSponsorContractActionsSPE2(db));
  await runMigrationStep("createCareerSportingA5", () => createCareerSporting(db));
  await runMigrationStep("addCareerWdfPointsSource", () => addCareerWdfPointsSource(db));
  await runMigrationStep("addCareerRankingContributionUnits", () => addCareerRankingContributionUnits(db));
  await runMigrationStep("createCareerGoalsA73", () => createCareerGoals(db));
  await runMigrationStep("addCareerDartCastFocusA1", () => addCareerDartCastFocus(db));
  await runMigrationStep("addCareerMainGoalA1", () => addCareerMainGoal(db));
  await runMigrationStep("createCareerLifeA75", () => createCareerLife(db));
  await runMigrationStep("createCareerLegacyA76", () => createCareerLegacy(db));
  await runMigrationStep(SHADOW_OBSERVATIONS_SB21A, () => createShadowObservations(db));
  await runMigrationStep(CAREER_CONTENT_UPGRADE_A9_V1, () => upgradeCareerContentA9V1(db));
  // P0-2: the A9 upgrade re-runs the A4 finance migration, which narrows career_finance_entries_category_check
  // below the SP-C/SP-E2 sponsor categories. Re-apply the SP-E2 ledger constraint once (idempotent); a new key
  // also repairs databases where A9 already ran after SP-C.
  await runMigrationStep("reapplyCareerLedgerConstraintSPE2AfterA9", () => createCareerSponsorContractActionsSPE2(db));
  collectingCareerSteps = false;
  // Idempotent, every boot: repairs added after the ledgered Career migrations above were recorded complete.
  await runInitStep("repairCareerSchema", () => repairCareerSchema(db));
  await runInitStep("syncCareerEventDefinitions", () => syncCareerEventDefinitions(db));
  await runInitStep("addTkdlLiveBroadcastTables", addTkdlLiveBroadcastTables);
  await runInitStep("addBroadcastStorySeasonId", addBroadcastStorySeasonId);
  await runInitStep("addSeasonBroadcastReviewedAt", addSeasonBroadcastReviewedAt);
  await runInitStep("addFeatureSpotlights", addFeatureSpotlights);
  await runInitStep("addBroadcastAdminBuildLock", addBroadcastAdminBuildLock);
  await runInitStep("addPracticeSessionIdempotencyKey", addPracticeSessionIdempotencyKey);
  await runInitStep("addSeasonStandingsUnique", addSeasonStandingsUnique);
  await runInitStep("addSeasonalQuestsUnique", addSeasonalQuestsUnique);
  await runInitStep("addWeeklyChallengeYear", addWeeklyChallengeYear);
  await runInitStep("addSeasonResetLock", addSeasonResetLock);
  await runInitStep("addUsersPlayerIdUnique", addUsersPlayerIdUnique);
  await runInitStep("addUsersScorerStyle", addUsersScorerStyle);
  await runInitStep("fixFeb2026Tiebreak", fixFeb2026Tiebreak);
  await runMigrationStep("addMatchParticipantDeltas", addMatchParticipantDeltas);
  await runInitStep("seedBroadcastSettings", seedBroadcastSettings);
  await runInitStep("seedCardDefinitions", seedCardDefinitions);
  if (!CARD_CLASH_BENCHED) await runInitStep("initializeFeaturedCardShopTables", initializeFeaturedCardShopTables);

  await runMigrationStep("addDailyChallengeKeyColumn", addDailyChallengeKeyColumn);
  await runMigrationStep("addLongestLossStreakColumn", addLongestLossStreakColumn);
  await runMigrationStep("addCareerBiggestPointsFallColumn", addCareerBiggestPointsFallColumn);
  await runMigrationStep("addTimesEliminatedColumn", addTimesEliminatedColumn);
  // Restored September 18th — this step was accidentally dropped (import and
  // registration both) by a September 14th commit, which meant the
  // was_upset_win column was never actually added to `matches` in
  // production. Every route that reads a full matches row (players.ts's
  // /stats, /elo-history, /career-journey, /achievement-progress, and
  // GET /matches) explicitly selects that column, so all of them have been
  // failing with a 500 since the 14th. See add_match_was_upset_win.ts for
  // the hardened version of the migration itself.
  await runInitStep("addMatchWasUpsetWinColumn", addMatchWasUpsetWinColumn);
  await runInitStep("seedDefaultChallenges", () => challengeService.seedDefaultChallenges());
  await runInitStep("seedComprehensivePool", () => challengeService.seedComprehensivePool());
  await runInitStep("seedNotificationTables", seedNotificationTables);
  await runInitStep("initializeNotificationPreferences", initializeNotificationPreferences);
  // Interview Desk — see routes/interview-desk.ts's header. Schema + question
  // bank for both the admin test-fire route and the real trigger hook.
  await runInitStep("initializeInterviewDeskTables", initializeInterviewDeskTables);
  await runInitStep("seedInterviewQuestionBank", seedInterviewQuestionBank);
  await runMigrationStep("addFavoritesColumn", addFavoritesColumn);
  await runMigrationStep("addAchievementRewards", addAchievementRewards);
  await runMigrationStep("addAchievementSeasonColumn", addAchievementSeasonColumn);
  await runMigrationStep("createCardClashPlayerSettingsTable", createCardClashPlayerSettingsTable);
  await runMigrationStep("createCardClashFavoritesTable", createCardClashFavoritesTable);
  await runInitStep("addPlayerAvatarImage", addPlayerAvatarImage);
  await runInitStep("addDirectMessagePhotoImage", addDirectMessagePhotoImage);
  await runInitStep("addCommunityPostPhotoImage", addCommunityPostPhotoImage);
  await runInitStep("addCommunityPostPin", addCommunityPostPin);
  await runInitStep("addCommunityPostMentions", addCommunityPostMentions);
  await runInitStep("addCommunityPostBookmarks", addCommunityPostBookmarks);
  await runInitStep("addCommunityPostRsvps", addCommunityPostRsvps);
  await runInitStep("addCommunityPolls", addCommunityPolls);
  await runInitStep("addPracticeSessionAttempts", addPracticeSessionAttempts);

  // Add performance indexes (CRITICAL for query speed)
  await runInitStep("addPerformanceIndexes", addPerformanceIndexes);
  // Restored September 18th alongside addMatchWasUpsetWinColumn above — also
  // dropped by the same September 14th commit. Adds the composite indexes
  // that the matches-table query in players.ts (winner_id/loser_id +
  // played_at) actually wants; harmless that it's been missing (no
  // correctness impact, CREATE INDEX IF NOT EXISTS either way), just slower
  // than it should be.
  await runInitStep("addPerformanceIndexes2", addPerformanceIndexes2);

  await runInitStep("seedCommunityTables", seedCommunityTables);
  // Must run after seedCommunityTables — these tables don't exist before it.
  await runInitStep("addPerformanceIndexes3", addPerformanceIndexes3);
  await runInitStep("ensureAdminAuditTable", ensureAdminAuditTable);
  await runInitStep("seedMatchesMilestoneColumns", seedMatchesMilestoneColumns);
  await runInitStep("seedCardFavorites", seedCardFavorites);
  await runInitStep("seedPlayerGoals", seedPlayerGoals);
  await runInitStep("seedDrillCompletions", seedDrillCompletions);
  await runInitStep("seedBossBattleProgress", seedBossBattleProgress);
  await runInitStep("seedBoardCurseBest", seedBoardCurseBest);
  await runInitStep("seedBoardCurseRecords", seedBoardCurseRecords);
  await runInitStep("seedArcadeRuns", seedArcadeRuns);
  await runInitStep("gameLog", () => ensureGameLog());
  await runInitStep("undoDeletedPractice", async () => { await undoWaiting(db as never); });
  await runInitStep("seedDoublesTables", seedDoublesTables);
  await runInitStep("seedShiftWars", seedShiftWars);
  await runInitStep("seedPractice", seedPractice);
  await runInitStep("seedMaster501", seedMaster501);
  await runInitStep("seedMatchParticipants", seedMatchParticipants);
  await runInitStep("seedShadowBotAchievements", seedShadowBotAchievements);
  await runInitStep("seedTourSystem", seedTourSystem);
  await runInitStep("seedGameTypes", seedGameTypes);
  await runInitStep("seedAchievements", seedAchievements);
  await runInitStep("seedRealData", seedRealData);
  // The backfill reads doubles_matches, so it must run after
  // seedDoublesTables has created that fresh-database dependency.
  await runInitStep("backfillBroadcastStorySeasonId", backfillBroadcastStorySeasonId);
  // Must run after seedDoublesTables/seedShiftWars/seedRealData: it gives
  // Doubles and Shift Wars their own season row (re-parenting Doubles'
  // current teams onto it) and needs both those tables and a real active
  // singles season to already exist.
  await runMigrationStep("addSeasonLeagueType", addSeasonLeagueType);
  await runMigrationStep("addLastSeenBroadcastEditionColumn", addLastSeenBroadcastEditionColumn);
  await runInitStep("addCosmeticsTables", addCosmeticsTables);
  await runInitStep("addEquippedCosmeticsColumns", addEquippedCosmeticsColumns);
  await runInitStep("addBannerFrameCosmeticColumns", addBannerFrameCosmeticColumns);
  await runInitStep("addGlowCosmeticColumn", addGlowCosmeticColumn);
  await runInitStep("addResultThemeCosmeticColumn", addResultThemeCosmeticColumn);
  await runInitStep("addBubbleColorCosmeticColumn", addBubbleColorCosmeticColumn);
  await runInitStep("addCosmeticPurchasableFlag", addCosmeticPurchasableFlag);
  await runInitStep("addCurrencyTransactionsTable", addCurrencyTransactionsTable);
  await runInitStep("addAvatarBadgeLeaderboardTagCosmeticColumns", addAvatarBadgeLeaderboardTagCosmeticColumns);
  // Needs seedCommunityTables (direct_messages) to have already run — see
  // add_wave2_cosmetics.ts's header comment.
  await runInitStep("addWave2CosmeticColumns", addWave2CosmeticColumns);
  await runInitStep("addWave3CosmeticColumns", addWave3CosmeticColumns);
  await runInitStep("addWave4CosmeticColumns", addWave4CosmeticColumns);
  await runInitStep("addFeaturedStatKeyColumn", addFeaturedStatKeyColumn);
  await runMigrationStep("addDartsSetupColumn", addDartsSetupColumn);
  await runMigrationStep("addMatchSpotlightOverride", addMatchSpotlightOverride);
  await runMigrationStep("addMatchPosters", addMatchPosters);
  await runMigrationStep("extendMatchPostersResultMedia", extendMatchPostersResultMedia);
  await runMigrationStep("addMatchPostersGameType", addMatchPostersGameType);
  await runInitStep("addWave5CosmeticColumns", addWave5CosmeticColumns);
  await runInitStep("addWave6CosmeticColumns", addWave6CosmeticColumns);
  await runInitStep("addPlayerRankSnapshotsTable", addPlayerRankSnapshotsTable);
  await runInitStep("addAccountAccentCosmeticColumn", addAccountAccentCosmeticColumn);
  // Needs addCosmeticsTables and addCosmeticPurchasableFlag to have run first — upserts into cosmetic_definitions.
  await runInitStep("seedCosmeticDefinitions", seedCosmeticDefinitions);
  await runInitStep("addLastSeenHubAtColumn", addLastSeenHubAtColumn);
  await runInitStep("addSelfPlayUnlocks", addSelfPlayUnlocks);
  // Needs addSelfPlayUnlocks to have run first — upserts into self_play_unlock_definitions.
  await runInitStep("seedSelfPlayUnlockDefinitions", seedSelfPlayUnlockDefinitions);
  // Needs the notifications table to already exist (FK to notifications.id).
  await runInitStep("addPendingPushNotifications", addPendingPushNotifications);
  await runMigrationStep("addPostMatchIdempotency", addPostMatchIdempotency);
  // References doubles_teams/shift_wars_teams/seasons, all of which already exist by this point.
  await runInitStep("addCombinedMatchesTables", addCombinedMatchesTables);
  // Same prerequisites as addCombinedMatchesTables, same reasoning — 3+-way
  // multi-team matches, additive tables, see add_multi_matches.ts.
  await runInitStep("addMultiMatchesTables", addMultiMatchesTables);
  await runInitStep("addDoublesMatchDeltas", addDoublesMatchDeltas);
  await runInitStep("addShiftWarsMatchSeason", addShiftWarsMatchSeason);
  await runMigrationStep("addIntegrityReviewAcknowledgements", addIntegrityReviewAcknowledgements);
  // Runs after addCombinedMatchesTables/addMultiMatchesTables above since it
  // ALTERs all seven match tables those create or that already existed —
  // see add_match_result_idempotency.ts for why.
  await runMigrationStep("addMatchResultIdempotencyKeys", addMatchResultIdempotencyKeys);
  await runMigrationStep("addTournamentSpectatorFoundation", addTournamentSpectatorFoundation);
  await runMigrationStep("addTournamentNights", addTournamentNights);
  await runMigrationStep("addTournamentGamePerNight", addTournamentGamePerNight);
  await runMigrationStep("addTournamentSets", addTournamentSets);
  await runMigrationStep("addShadowRemovals", async () => (await import("./lib/shadow-practice-rows")).ensureShadowRemovals());
  await runMigrationStep("addShadowGameDarts", async () => (await import("./lib/shadow-practice-rows")).ensureShadowGameDarts());
  await runMigrationStep("addBackupRuns", async () => (await import("./lib/backup-export")).ensureBackupRuns());
  await runMigrationStep("addClientProblems", async () => (await import("./routes/problems")).ensureClientProblems());
  // Ties already out of reach go through now (23 Dec 2026: a tie is decided once nobody can catch up).
  await runMigrationStep("settleClinchedTies", async () => { const n = await (await import("./lib/tournament-service")).settleClinchedTies(); logger.info({ settled: n }, "Settled ties already out of reach"); });
  await runInitStep("seedPlayoffMatches", seedPlayoffMatches);
  await runInitStep("seedSessions", seedSessions);
  await runInitStep("seedUsers", seedUsers);
  await runInitStep("seedTitles", seedTitles);
  await runMigrationStep("addPerformanceIndexes4", addPerformanceIndexes4);
  await runMigrationStep("addPerformanceIndexes5", addPerformanceIndexes5);
  await runMigrationStep("addPerformanceIndexes6", addPerformanceIndexes6);
  await runMigrationStep("relaxAdminAnnouncementsAdminId", relaxAdminAnnouncementsAdminId);
  await runMigrationStep("createTeamMatchPlayers", createTeamMatchPlayers);
  await runMigrationStep("addUsersScorerStyleBeforeReset", addUsersScorerStyle);
  await runMigrationStep("resetClassicScorerChoice", resetClassicScorerChoice);
  // After every tournament step above.
  await runMigrationStep("seedChristmasKnockout2026", seedChristmasKnockout2026);
  await runMigrationStep("switchOnAimRecording", switchOnAimRecording);
  await runMigrationStep("switchOnShadowFeatures", switchOnShadowFeatures);
  await runMigrationStep("addM501Cup", addM501Cup);
  await runMigrationStep("seasonAwardsWording", refreshSeasonAwardWording);
  await runInitStep("syncPlayerNamesOnce", syncPlayerNamesOnce);
  await runInitStep("fixGameDescriptionsOnce", fixGameDescriptionsOnce);
  await runInitStep("fixTacticsDescriptionOnce", fixTacticsDescriptionOnce);
  // Catch up if the November season was opened before this code was deployed.
  // Only the live team row is renamed; the outgoing season's snapshot remains
  // unchanged, and the conflict guard avoids merging two separately-used teams.
  await runInitStep("applyActiveShiftWarsTeamName", async () => {
    await db.execute(sql`
      UPDATE shift_wars_teams
      SET name = 'Team Leadership'
      WHERE name = 'Team Shift Leader'
        AND NOT EXISTS (
          SELECT 1 FROM shift_wars_teams WHERE name = 'Team Leadership'
        )
        AND EXISTS (
          SELECT 1 FROM seasons
          WHERE league_type = 'shift_wars'
            AND is_active = true
            AND start_date >= ${TEAM_LEADERSHIP_EFFECTIVE_DATE}::date
        )
    `);
  });

  // Last: compare the Career schema with what every migration produces, and repair any drift (see career-schema-drift.ts).
  await runInitStep("verifyCareerSchema", verifyCareerSchema);

  collectingSchemaFailures = false;
  const clean = schemaFailureCount === 0;
  const executed = startupStepTimings.filter(step => !step.skipped);
  const skipped = startupStepTimings.length - executed.length;
  const slowestSteps = executed
    .filter(step => !step.name.endsWith(":record"))
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, 8)
    .map(({ name, durationMs, ok }) => ({ name, durationMs, ok }));
  logger.info({
    clean,
    failedSteps: schemaFailureCount,
    totalDurationMs: executed.reduce((sum, step) => sum + step.durationMs, 0),
    migrationsSkipped: skipped,
    slowestSteps,
  }, "Startup schema and seed validation complete");
  return clean;
}

async function initRuntime() {
  // Everything below can safely start after scoring and standings become
  // available. This keeps ordinary Render wake-ups from waiting for
  // maintenance, editorial generation and timer registration.
  await runInitStep("maybeAutoResetLeagueSeasons", maybeAutoResetLeagueSeasons);
  await runInitStep("backfillCurrentStreaks", backfillCurrentStreaks);
  if (!CARD_CLASH_BENCHED) await runInitStep("rotateFeatureCards", async () => {
    const { rotateFeatureCards } = await import("./services/featured-card-shop-service");
    await rotateFeatureCards();
  });
  await runInitStep("initializeCoachTipsScheduler", initializeCoachTipsScheduler);
  await runInitStep("initializeCareerReminderScheduler", initializeCareerReminderScheduler);
  await runInitStep("initializeRankSnapshotScheduler", initializeRankSnapshotScheduler);
  await runInitStep("initializePushBatchScheduler", initializePushBatchScheduler);
  if (!CARD_CLASH_BENCHED) await runInitStep("initializeFeaturedCardScheduler", initializeFeaturedCardScheduler);
  await runInitStep("initializeCommunityTopPostScheduler", initializeCommunityTopPostScheduler);
  await runInitStep("initializeRoundupScheduler", initializeRoundupScheduler);
  await runInitStep("initializeOcheExtrasScheduler", initializeOcheExtrasScheduler);
  await runInitStep("initializeShadowCupScheduler", initializeShadowCupScheduler);
  await runInitStep("initializeM501CupScheduler", initializeM501CupScheduler);
  await runInitStep("initializeShadowLadderScheduler", initializeShadowLadderScheduler);
  await runInitStep("initializeShadowLegendsScheduler", initializeShadowLegendsScheduler);
  await runInitStep("ensureBossRewards", ensureBossRewards);
  await runInitStep("ensureCurseRun", ensureCurseRun);
  await runInitStep("initializeBossEventsScheduler", initializeBossEventsScheduler);
  await runInitStep("initializeCurseLeagueScheduler", initializeCurseLeagueScheduler);
  await runInitStep("initializeRivalSeriesScheduler", initializeRivalSeriesScheduler);
  await runInitStep("initializeGrudgeScheduler", initializeGrudgeScheduler);
  await runInitStep("initializeRivalryMomentsScheduler", initializeRivalryMomentsScheduler);
  // Card ratings use real legs (lib/leg-rebuild.ts). Rebuild legs for older live-scored matches first,
  // in the background, and only then start the Card Mastery checks, so mastery is judged on the
  // finished ratings rather than a halfway state. Doesn't hold up the rest of start-up.
  await runInitStep("initializeCardMasteryScheduler", async () => {
    void backfillMatchLegs()
      .catch(err => logger.warn({ err }, "Match legs backfill failed"))
      // Then take undone darts out of old match totals (lib/stat-check.ts), before anything is judged on them.
      .then(async () => { const { correctOldStats } = await import("./lib/stat-check"); logger.info(await correctOldStats(db as never), "Old match stats checked for undone darts"); })
      .catch(err => logger.warn({ err }, "Old match stats check failed"))
      .finally(() => initializeCardMasteryScheduler());
  });
  await runInitStep("initializeProfileLevelScheduler", initializeProfileLevelScheduler);
  await runInitStep("initializeSeasonAwardsScheduler", initializeSeasonAwardsScheduler);
  await runInitStep("initializeSeasonResetScheduler", initializeSeasonResetScheduler);
  await runInitStep("initializeLeagueTargetScheduler", async () => {
    const { initializeLeagueTargetScheduler } = await import("./lib/league-target-db");
    initializeLeagueTargetScheduler();
  });
  await runInitStep("initializeGafferScheduler", async () => {
    const { initializeGafferScheduler } = await import("./lib/gaffer-db");
    initializeGafferScheduler();
  });
  // One-off storage clean-ups for long careers, after startup and one after the other (each records when it is done).
  void (async () => {
    const { removeTournamentMatchCopies } = await import("./career/world/compact");
    const removed = await removeTournamentMatchCopies(db);
    if (removed) logger.info({ removed }, "Removed stored copies of tournament match simulations");
    const { archiveExistingRankingHistory } = await import("./career/sporting/archive");
    const thinned = await archiveExistingRankingHistory(db);
    if (thinned) logger.info({ thinned }, "Thinned old seasons' weekly ranking tables");
  })().catch(err => logger.error({ err }, "Career storage clean-up failed (non-blocking; retried next start)"));
  void sweepAllPlayerTitles().catch((err) => // grant any titles earned via existing achievements — fire-and-forget, but caught so a rejection can't become an unhandled crash
    logger.error({ err }, "sweepAllPlayerTitles failed (non-blocking)"));

  // Initialize Card Clash season auto-check
  if (!CARD_CLASH_BENCHED) await runInitStep("checkAndEndSeasonIfNeeded", async () => {
    const { checkAndEndSeasonIfNeeded } = await import("./services/card-clash-season-rewards");
    await checkAndEndSeasonIfNeeded();
  });

  logger.info("Deferred runtime startup complete");
}

export async function initApp(): Promise<boolean> {
  return initSchemaAndData();
}

export async function initRuntimeApp() {
  await initRuntime();
}

export default app;
