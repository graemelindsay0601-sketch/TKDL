import { Router } from "express";
import { buildBackup, ensureBackupRuns } from "../lib/backup-export";
import { runTidy, storageReport } from "../lib/storage-tidy";
import { eq, and, inArray, sql, desc, asc } from "drizzle-orm";
import { db, playersTable, matchesTable, matchParticipantsTable, seasonsTable, seasonStandingsTable, achievementsTable, playerAchievementsTable } from "@workspace/db";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import crypto from "crypto";
import { checkStatAchievements, checkMatchAchievements, retroactiveSweep } from "../lib/achievements";
import { applyEloChange, calcTier } from "../lib/elo";
import { requireAdminSession, adminPathGate } from "../middleware/requireAdminSession";
import { bandwidthReport, flushBandwidth, DB_READ_KEY } from "../lib/bandwidth-meter";
import { awakeReport } from "../lib/db-awake";
import { clipsConfigured } from "../lib/clips-store";
import { clipUsage } from "./clips";
import { createAnnouncement, getNotificationAnalytics, sendTestNotification } from "../services/notificationService";
import { createNotification as createCommunityNotification } from "../lib/communityNotify";
import { drawDoublesTeams } from "../lib/doublesDraw";
import { logger } from "../lib/logger";
import { logAdminAction, getRecentAdminActions } from "../lib/adminAudit";
import { invalidateProgressCache } from "./players";
import { checkSinglesSeasonTables, tidySinglesSeasonTables, restoreRemovedStandings } from "../lib/tidy-season-standings";
import { grantIfNotHas } from "../lib/achievement-grant";
import { scheduleSync as scheduleAchievementsV2Sync } from "../lib/achievements-v2/live";
import { loadX01PlayerProfile } from "../shadow/x01-player-profile-store";
import { getFeatureFlag, setAdminTestMode, disableFeature, FEATURES } from "../services/feature-flags-service";
import { adaptX01ProfileForShadowReplay } from "../shadow/x01-shadow-replay-adapter";
import { runX01TestingComparison, X01_TESTING_TIERS } from "../shadow/x01-testing-simulation";
import { runPracticeX01Quarantine, quarantineOverview } from "../shadow/practice-x01-quarantine";
import { assessPracticeSession } from "../shadow/practice-cricket-quarantine";
import { trustOverview } from "../shadow/practice-x01-confirmation";
import { compareX01EvidenceSources } from "../shadow/practice-x01-evidence-profile";
import { adminActions, decideDispute, listDisputes, retentionPreview, runRetention } from "../shadow/practice-evidence-admin";

const router = Router();

// ── PIN verification (stateless — PIN set via env var ADMIN_PIN) ────────────
// This used to fall back to a hardcoded "0601" if ADMIN_PIN was ever unset —
// meaning the admin gate for the ENTIRE app (every /admin/* route, on a
// public internet URL) would silently fall open to a value sitting in this
// very source file. Failing closed instead: with no ADMIN_PIN configured,
// verify-pin always rejects rather than accepting a guessable default.
const ADMIN_PIN = process.env.ADMIN_PIN;
if (!ADMIN_PIN) {
  logger.warn("ADMIN_PIN is not set — admin login is disabled until it's configured in the environment.");
}

// Plain === leaks timing information proportional to how many leading
// characters match. Not very exploitable over a network for a 4-digit PIN
// (especially behind the 10-attempts/15-min limiter below), but it's a free
// fix: compare with a fixed-time algorithm instead.
function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const pinRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many PIN attempts — try again in 15 minutes" },
  keyGenerator: (req) => (req.ip ?? "unknown"),
  skip: () => process.env.NODE_ENV !== "production",
});

const shadowTestingRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Testing Grounds is busy — wait a minute before running more comparisons" },
  skip: () => process.env.NODE_ENV !== "production",
});

router.post("/admin/verify-pin", pinRateLimit, (req, res): void => {
  const { pin } = req.body ?? {};
  if (ADMIN_PIN && typeof pin === "string" && safeCompare(pin, ADMIN_PIN)) {
    (req.session as any).isAdmin = true;
    req.session.save(() => {});
    res.json({ ok: true });
  } else {
    res.status(401).json({ ok: false, error: "Incorrect PIN" });
  }
});

// ── All routes below require admin session ─────────────────────────────────────
router.use(adminPathGate);

// Clears the admin session flag. Used by the "Lock" button in the admin UI —
// without this, clicking Lock only hid the client-side UI while the server
// session (and therefore every admin API call) stayed authorized until it
// naturally expired.
// Live Shadow: recent two-player Practice games, and taking one out of a player's Shadow.
router.get("/admin/shadow-games", requireAdminSession, async (_req, res): Promise<void> => {
  try {
    const rows = (await db.execute(sql`SELECT s.id, s.created_at, s.game_type_name, s.player1_id, s.player2_id, p1.name p1_name, p2.name p2_name,
        s.p1_darts, s.p2_darts,
        EXISTS (SELECT 1 FROM shadow_removed_sessions r WHERE r.session_id = s.id AND r.player_id = s.player1_id) p1_removed,
        EXISTS (SELECT 1 FROM shadow_removed_sessions r WHERE r.session_id = s.id AND r.player_id = s.player2_id) p2_removed
      FROM practice_sessions s JOIN players p1 ON p1.id = s.player1_id JOIN players p2 ON p2.id = s.player2_id
      WHERE s.player2_id IS NOT NULL ORDER BY s.created_at DESC LIMIT 60`)).rows as any[];
    const practice = rows.map(r => ({ kind: "practice" as const, id: Number(r.id), playedAt: new Date(r.created_at).toISOString(), game: r.game_type_name ?? "Practice", source: "practice",
      players: [
        { id: Number(r.player1_id), name: r.p1_name, darts: Number(r.p1_darts ?? 0), removed: !!r.p1_removed },
        { id: Number(r.player2_id), name: r.p2_name, darts: Number(r.p2_darts ?? 0), removed: !!r.p2_removed },
      ] }));
    // Other games that use the scorer (tournaments, online, Career, Boss Battle…): one row per player, grouped by game.
    const other = (await db.execute(sql`SELECT g.id, g.ref, g.source, g.created_at, g.game_type_name, g.player_id, p.name, g.darts, g.removed_at
      FROM shadow_game_darts g JOIN players p ON p.id = g.player_id ORDER BY g.created_at DESC LIMIT 120`).catch(() => ({ rows: [] }))).rows as any[];
    const byRef = new Map<string, { kind: "other"; id: number; playedAt: string; game: string; source: string; players: { id: number; rowId: number; name: string; darts: number; removed: boolean }[] }>();
    for (const r of other) {
      const g = byRef.get(r.ref) ?? { kind: "other" as const, id: Number(r.id), playedAt: new Date(r.created_at).toISOString(), game: r.game_type_name ?? "Game", source: String(r.source), players: [] as { id: number; rowId: number; name: string; darts: number; removed: boolean }[] };
      g.players.push({ id: Number(r.player_id), rowId: Number(r.id), name: r.name, darts: Number(r.darts ?? 0), removed: !!r.removed_at });
      byRef.set(r.ref, g);
    }
    const games = [...practice, ...byRef.values()].sort((a, b) => b.playedAt.localeCompare(a.playedAt)).slice(0, 80);
    res.json({ games });
  } catch (e) { res.status(500).json({ error: "Couldn't load games" }); }
});
router.post("/admin/shadow-games/:sessionId/:playerId", requireAdminSession, async (req, res): Promise<void> => {
  const sessionId = Number(req.params.sessionId), playerId = Number(req.params.playerId);
  if (!Number.isInteger(sessionId) || !Number.isInteger(playerId)) { res.status(400).json({ error: "Bad id" }); return; }
  const s = (await db.execute(sql`SELECT 1 FROM practice_sessions WHERE id = ${sessionId} AND (player1_id = ${playerId} OR player2_id = ${playerId})`)).rows[0];
  if (!s) { res.status(404).json({ error: "That player isn't in that game" }); return; }
  if (req.body?.removed === true) await db.execute(sql`INSERT INTO shadow_removed_sessions (session_id, player_id, removed_by) VALUES (${sessionId}, ${playerId}, 'admin') ON CONFLICT DO NOTHING`);
  else await db.execute(sql`DELETE FROM shadow_removed_sessions WHERE session_id = ${sessionId} AND player_id = ${playerId}`);
  res.json({ ok: true });
});

/** Take a non-Practice game (tournament, online, Career…) out of one player's Shadow, or put it back. */
router.post("/admin/shadow-game-darts/:rowId", requireAdminSession, async (req, res): Promise<void> => {
  const rowId = Number(req.params.rowId);
  if (!Number.isInteger(rowId)) { res.status(400).json({ error: "Bad id" }); return; }
  const removed = req.body?.removed === true;
  const r = await db.execute(sql`UPDATE shadow_game_darts SET removed_at = ${removed ? sql`now()` : null}, removed_by = ${removed ? "admin" : null} WHERE id = ${rowId} RETURNING id`);
  if (!r.rows.length) { res.status(404).json({ error: "Not found" }); return; }
  res.json({ ok: true });
});

router.get("/admin/shadow-testing-grounds/players", async (_req, res): Promise<void> => {
  const flag = await getFeatureFlag(FEATURES.SHADOW_X01_TESTING_GROUNDS);
  if (!flag?.adminTestMode || flag.enabled) { res.status(403).json({ error: "Shadow Testing Grounds preview is switched off" }); return; }
  const players = await db.select({ id: playersTable.id, name: playersTable.name })
    .from(playersTable).where(eq(playersTable.isActive, true)).orderBy(asc(playersTable.name));
  res.set("Cache-Control", "no-store").json(players);
});

router.get("/admin/shadow-testing-grounds/players/:playerId/profile", async (req, res): Promise<void> => {
  const flag = await getFeatureFlag(FEATURES.SHADOW_X01_TESTING_GROUNDS);
  if (!flag?.adminTestMode || flag.enabled) { res.status(403).json({ error: "Shadow Testing Grounds preview is switched off" }); return; }
  const playerId = Number(req.params.playerId);
  if (!Number.isSafeInteger(playerId) || playerId <= 0) { res.status(400).json({ error: "Invalid player ID" }); return; }
  try {
    const [player] = await db.select({ id: playersTable.id, name: playersTable.name }).from(playersTable).where(eq(playersTable.id, playerId)).limit(1);
    if (!player) { res.status(404).json({ error: "Player not found" }); return; }
    const profile = await loadX01PlayerProfile(db, playerId);
    res.set("Cache-Control", "no-store").json({ player, profile });
  } catch (error) {
    logger.error({ err: error, playerId }, "Shadow X01 testing profile failed");
    res.status(503).json({ error: "Could not load the experimental profile. Confirm the Shadow evidence schema has completed its migration." });
  }
});

// Live vs confirmed Practice X01 evidence vs both. Built in memory for this request only.
router.get("/admin/shadow-testing-grounds/players/:playerId/practice-evidence", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await quarantineOn())) { res.status(403).json({ error: "Shadow Testing Grounds preview is switched off" }); return; }
  const playerId = Number(req.params.playerId);
  if (!Number.isSafeInteger(playerId) || playerId <= 0) { res.status(400).json({ error: "Invalid player ID" }); return; }
  try {
    const { profiles: _p, ...rest } = await compareX01EvidenceSources(db, playerId);
    res.json(rest);
  } catch (error) { logger.error({ err: error, playerId }, "Practice X01 evidence comparison failed"); res.status(503).json({ error: "Could not compare the evidence sources" }); }
});

// Practice X01 quarantine: replay saved Practice candidates and keep the results apart from Shadow.
const quarantineOn = async () => { const f = await getFeatureFlag(FEATURES.SHADOW_X01_TESTING_GROUNDS); return !!f?.adminTestMode && !f.enabled; };
router.post("/admin/shadow-testing-grounds/practice-x01/validate", shadowTestingRateLimit, async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await quarantineOn())) { res.status(403).json({ error: "Shadow Testing Grounds preview is switched off" }); return; }
  const limit = z.number().int().min(1).max(500).default(100).safeParse(req.body?.limit);
  if (!limit.success) { res.status(400).json({ error: "limit must be 1-500" }); return; }
  try { res.json(await runPracticeX01Quarantine(db, { limit: limit.data, assess: assessPracticeSession })); }
  catch (error) { logger.error({ err: error }, "Practice X01 quarantine run failed"); res.status(503).json({ error: "Could not run the Practice X01 validation" }); }
});
router.get("/admin/shadow-testing-grounds/practice-x01/quarantine", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await quarantineOn())) { res.status(403).json({ error: "Shadow Testing Grounds preview is switched off" }); return; }
  const status = req.query.status === "REPLAY_VALID" || req.query.status === "REJECTED" ? req.query.status : undefined;
  try { res.json(await quarantineOverview(db, { status })); }
  catch (error) { logger.error({ err: error }, "Practice X01 quarantine read failed"); res.status(503).json({ error: "Could not read the Practice X01 quarantine" }); }
});

router.get("/admin/shadow-testing-grounds/practice-x01/trust", async (_req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await quarantineOn())) { res.status(403).json({ error: "Shadow Testing Grounds preview is switched off" }); return; }
  try { res.json(await trustOverview(db)); }
  catch (error) { logger.error({ err: error }, "Practice X01 trust overview failed"); res.status(503).json({ error: "Could not read the trust overview" }); }
});

// Path to live, stage 1: dispute review and retention for Practice Shadow evidence. Admin only, preview flag only.
router.get("/admin/shadow-testing-grounds/practice-evidence/disputes", async (_req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await quarantineOn())) { res.status(403).json({ error: "Shadow Testing Grounds preview is switched off" }); return; }
  try { res.json({ disputes: await listDisputes(db), actions: await adminActions(db), retention: await retentionPreview(db) }); }
  catch (error) { logger.error({ err: error }, "Practice evidence disputes read failed"); res.status(503).json({ error: "Could not read disputes" }); }
});
const DisputeDecisionBody = z.object({ action: z.enum(["EXCLUDE", "RESTORE", "REOPEN"]), note: z.string().trim().max(300).optional() });
router.post("/admin/shadow-testing-grounds/practice-evidence/disputes/:sessionId", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await quarantineOn())) { res.status(403).json({ error: "Shadow Testing Grounds preview is switched off" }); return; }
  const sessionId = Number(req.params.sessionId);
  if (!Number.isSafeInteger(sessionId) || sessionId <= 0) { res.status(400).json({ error: "Invalid session ID" }); return; }
  const body = DisputeDecisionBody.safeParse(req.body ?? {});
  if (!body.success) { res.status(400).json({ error: "action must be EXCLUDE, RESTORE or REOPEN" }); return; }
  try {
    const r = await decideDispute(db, sessionId, body.data.action, body.data.note || null);
    if ("error" in r) { res.status(r.status).json({ error: r.error }); return; }
    res.json(r);
  } catch (error) { logger.error({ err: error, sessionId }, "Practice evidence dispute decision failed"); res.status(503).json({ error: "Could not save that decision" }); }
});
router.post("/admin/shadow-testing-grounds/practice-evidence/retention", shadowTestingRateLimit, async (_req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await quarantineOn())) { res.status(403).json({ error: "Shadow Testing Grounds preview is switched off" }); return; }
  try { res.json(await runRetention(db)); }
  catch (error) { logger.error({ err: error }, "Practice evidence retention failed"); res.status(503).json({ error: "Could not run retention" }); }
});

const ShadowTestingSimulationBody = z.object({
  playerId: z.number().int().positive(),
  tier: z.enum(["beginner", "amateur", "club", "county", "pro", "elite"]).default("club"),
  matches: z.number().int().min(1).max(100).default(10),
  seed: z.string().min(1).max(80).default("tkdl-shadow-testing-grounds-v1"),
  /** "combined" adds confirmed Practice X01 evidence, in memory only, for this one run. */
  evidence: z.enum(["live", "combined"]).default("live"),
});

router.post("/admin/shadow-testing-grounds/simulate", shadowTestingRateLimit, async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const flag = await getFeatureFlag(FEATURES.SHADOW_X01_TESTING_GROUNDS);
  if (!flag?.adminTestMode || flag.enabled) {
    res.status(403).json({ error: "Shadow Testing Grounds preview is switched off" });
    return;
  }
  const parsed = ShadowTestingSimulationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  try {
    const { playerId, tier, matches, seed, evidence } = parsed.data;
    const [player] = await db.select({ id: playersTable.id, name: playersTable.name })
      .from(playersTable).where(eq(playersTable.id, playerId)).limit(1);
    if (!player) { res.status(404).json({ error: "Player not found" }); return; }

    const profile = evidence === "combined"
      ? (await compareX01EvidenceSources(db, playerId)).profiles.combined
      : await loadX01PlayerProfile(db, playerId);
    const adapted = adaptX01ProfileForShadowReplay(profile);
    if (adapted.status !== "READY") {
      res.status(409).json({
        error: "This player does not yet have enough independent, replay-safe X01 evidence for experimental simulation.",
        readiness: adapted,
        profile: {
          eligibleDarts: profile.evidence.dartCount,
          replayDarts: adapted.availableDarts,
          replayActivities: profile.scoring.replayActivityCount,
          requiredDarts: adapted.requiredDarts,
          requiredActivities: 3,
        },
      });
      return;
    }

    // Build the live Shadow baseline through the same legacy profile loader
    // and planner used by ordinary player Shadow matches. Preserve its thin-data
    // fallback exactly; the experimental profile is tested alongside it.
    const [{ buildProfile }, { loggedDarts, unlockDarts }] = await Promise.all([
      import("../lib/shadow-profile"),
      import("../lib/shadow-profile-db"),
    ]);
    const [legacyDarts, legacyCounts] = await Promise.all([
      loggedDarts(playerId),
      unlockDarts(playerId),
    ]);
    const legacy = buildProfile(legacyDarts, "all");
    const legacyThin = legacy.scoringDist.reduce((sum, dart) => sum + dart.n, 0) < 60;
    const baselineProfile = {
      ...legacy,
      computedAvg: legacyThin && legacyCounts.practiceAvg ? legacyCounts.practiceAvg : legacy.computedAvg,
      thin: legacyThin,
    };

    // The experimental Shadow exactly as it would go live: measured scoring, the player's own finishing.
    const { liveProfile } = await import("../shadow/live-switch");
    const comparison = runX01TestingComparison({
      baselineProfile,
      experimentalProfile: liveProfile(baselineProfile, adapted.profile),
      skill: X01_TESTING_TIERS[tier],
      seed,
      matches,
    });
    res.set("Cache-Control", "no-store").json({
      player,
      tier,
      baselineDarts: legacy.darts,
      replayDarts: adapted.replayDarts,
      replayActivities: profile.scoring.replayActivityCount,
      evidence,
      comparison,
      persistence: "NONE",
    });
  } catch (error) {
    logger.error({ err: error }, "Shadow X01 Testing Grounds simulation failed");
    res.status(500).json({ error: "Could not run the experimental X01 comparison" });
  }
});

// Path to live, stage 3: the per-player live switch. Switching on re-runs the readiness report and is
// refused unless it passes; switching off is instant and always allowed (even with the preview off).
router.get("/admin/shadow-live", async (_req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  try { const { liveSwitchView } = await import("../shadow/live-switch-db"); res.json(await liveSwitchView()); }
  catch (error) { logger.error({ err: error }, "Shadow live switch read failed"); res.status(503).json({ error: "Could not load the live switch" }); }
});
router.post("/admin/shadow-live/:playerId/on", shadowTestingRateLimit, async (req, res): Promise<void> => {
  if (!(await quarantineOn())) { res.status(403).json({ error: "Shadow Testing Grounds preview is switched off" }); return; }
  const playerId = Number(req.params.playerId);
  if (!Number.isSafeInteger(playerId) || playerId <= 0) { res.status(400).json({ error: "Invalid player ID" }); return; }
  const evidence = req.body?.evidence === "live" ? "live" : "combined";
  try {
    const { switchOn } = await import("../shadow/live-switch-db");
    const r = await switchOn(playerId, evidence);
    if ("error" in r) { res.status(409).json(r); return; }
    logger.info({ playerId, evidence }, "Shadow live switch: player switched on");
    res.json(r);
  } catch (error) { logger.error({ err: error, playerId }, "Shadow live switch on failed"); res.status(503).json({ error: "Could not switch on" }); }
});
router.post("/admin/shadow-live/:playerId/off", async (req, res): Promise<void> => {
  const playerId = Number(req.params.playerId);
  if (!Number.isSafeInteger(playerId) || playerId <= 0) { res.status(400).json({ error: "Invalid player ID" }); return; }
  try { const { switchOff } = await import("../shadow/live-switch-db"); await switchOff(playerId); logger.info({ playerId }, "Shadow live switch: player switched off"); res.json({ ok: true }); }
  catch (error) { logger.error({ err: error, playerId }, "Shadow live switch off failed"); res.status(503).json({ error: "Could not switch off" }); }
});
router.post("/admin/shadow-live/all-off", async (_req, res): Promise<void> => {
  try { const { switchAllOff } = await import("../shadow/live-switch-db"); const n = await switchAllOff(); logger.info({ n }, "Shadow live switch: everyone switched off"); res.json({ ok: true, switchedOff: n }); }
  catch (error) { logger.error({ err: error }, "Shadow live switch all-off failed"); res.status(503).json({ error: "Could not switch everyone off" }); }
});

// Path to live, stage 2: every validation gate for one player, checked automatically. Read-only.
router.get("/admin/shadow-testing-grounds/players/:playerId/readiness", shadowTestingRateLimit, async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await quarantineOn())) { res.status(403).json({ error: "Shadow Testing Grounds preview is switched off" }); return; }
  const playerId = Number(req.params.playerId);
  if (!Number.isSafeInteger(playerId) || playerId <= 0) { res.status(400).json({ error: "Invalid player ID" }); return; }
  const evidence = req.query.evidence === "live" ? "live" : "combined";
  try {
    const { promotionReadiness } = await import("../shadow/promotion-readiness-db");
    res.json(await promotionReadiness(db, playerId, evidence));
  } catch (error) { logger.error({ err: error, playerId }, "Shadow promotion readiness failed"); res.status(503).json({ error: "Could not check promotion readiness" }); }
});

router.post("/admin/shadow-testing-grounds/preview", async (req, res): Promise<void> => {
  const { enabled } = req.body as { enabled?: boolean };
  if (typeof enabled !== "boolean") { res.status(400).json({ error: "enabled must be a boolean" }); return; }
  // Always clear the global bit first, including when switching preview off.
  // This control must never leave the experimental Shadow live for everyone.
  const disabled = await disableFeature(FEATURES.SHADOW_X01_TESTING_GROUNDS);
  if (!disabled) { res.status(500).json({ error: "Could not isolate the preview flag" }); return; }
  const ok = await setAdminTestMode(FEATURES.SHADOW_X01_TESTING_GROUNDS, enabled);
  if (!ok) { res.status(500).json({ error: "Could not update Testing Grounds preview" }); return; }
  res.json({ ok: true, adminPreview: enabled, liveForEveryone: false });
});

router.post("/admin/lock", (req, res): void => {
  (req.session as any).isAdmin = false;
  req.session.save(() => res.json({ ok: true }));
});

// ── Fix / update standings for a specific season ──────────────────────────────
const UpdateStandingBody = z.object({
  playerId:   z.number().int().positive(),
  position:   z.number().int().positive(),
  wins:       z.number().int().min(0),
  losses:     z.number().int().min(0),
  points:     z.number().int().min(0),
  elo:        z.number().int().min(800),
  isChampion: z.boolean().optional(),
});

router.patch("/admin/seasons/:id/standings/:playerId", async (req, res): Promise<void> => {
  const seasonId = Number(req.params.id);
  const playerId = Number(req.params.playerId);
  if (isNaN(seasonId) || isNaN(playerId)) { res.status(400).json({ error: "Invalid params" }); return; }

  const parsed = UpdateStandingBody.safeParse({ ...req.body, playerId });
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }

  const { position, wins, losses, points, elo, isChampion } = parsed.data;

  // Whole sequence in one transaction — a crash partway through used to be
  // able to leave the season with two players marked champion, or the
  // season row's championId pointing at someone season_standings no longer
  // agrees is champion. The upsert itself used to be a plain check-then-
  // insert with no unique constraint backing it (two admins editing the
  // same row at once, or a double-submit, could both see "no existing row"
  // and both insert) — now a single atomic INSERT ... ON CONFLICT DO
  // UPDATE against the (season_id, player_id) unique index added in
  // add_season_standings_unique.ts for lib/seasonReset.ts's own snapshot
  // insert.
  await db.transaction(async (tx) => {
    await tx.insert(seasonStandingsTable)
      .values({ seasonId, playerId, position, wins, losses, points, elo, isChampion: isChampion ?? false })
      .onConflictDoUpdate({
        target: [seasonStandingsTable.seasonId, seasonStandingsTable.playerId],
        set: { position, wins, losses, points, elo, ...(isChampion !== undefined ? { isChampion } : {}) },
      });

    if (isChampion) {
      const [player] = await tx.select().from(playersTable).where(eq(playersTable.id, playerId));
      if (player) {
        await tx.update(seasonsTable).set({ championId: playerId, championName: player.name }).where(eq(seasonsTable.id, seasonId));
      }
      await tx.update(seasonStandingsTable)
        .set({ isChampion: false })
        .where(and(eq(seasonStandingsTable.seasonId, seasonId)));
      await tx.update(seasonStandingsTable)
        .set({ isChampion: true })
        .where(and(eq(seasonStandingsTable.seasonId, seasonId), eq(seasonStandingsTable.playerId, playerId)));
    }
  });

  void logAdminAction(req, "standings.edit", "season_standing", `${seasonId}:${playerId}`, {
    seasonId, playerId, position, wins, losses, points, elo, isChampion: isChampion ?? false,
  });

  res.json({ ok: true });
});

// ── Update season meta (name, format, playoffPending, notes, champion) ────────
const UpdateSeasonBody = z.object({
  name:           z.string().min(1).optional(),
  format:         z.string().optional(),
  playoffPending: z.boolean().optional(),
  notes:          z.string().optional(),
  championId:     z.number().int().optional().nullable(),
  championName:   z.string().optional().nullable(),
});

router.patch("/admin/seasons/:id", async (req, res): Promise<void> => {
  const seasonId = Number(req.params.id);
  if (isNaN(seasonId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const parsed = UpdateSeasonBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const [updated] = await db.update(seasonsTable).set(parsed.data).where(eq(seasonsTable.id, seasonId)).returning();
  if (!updated) { res.status(404).json({ error: "Season not found" }); return; }
  res.json(updated);
});

// ── Fix match result + auto-recalculate Elo/points/stats ─────────────────────
const FixMatchBody = z.object({
  winnerId: z.number().int().positive(),
  loserId:  z.number().int().positive(),
  stake:    z.number().int().min(0).optional(),
  notes:    z.string().optional(),
});

router.patch("/admin/matches/:id", async (req, res): Promise<void> => {
  const matchId = Number(req.params.id);
  if (isNaN(matchId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const parsed = FixMatchBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }

  const { winnerId, loserId, notes } = parsed.data;
  if (winnerId === loserId) { res.status(400).json({ error: "Winner and loser must be different" }); return; }

  // A cheap, unlocked early-reject for an obviously bad request — not safe
  // to build the actual writes from. This route reverts the match's old
  // stat effects and reapplies the new ones across up to 4 distinct
  // players plus the match row itself, previously as several separate
  // unguarded statements: a crash partway through (e.g. after some
  // players' stats were reverted but before the match row was updated to
  // reflect it) left stats inconsistent with the match record, with
  // nothing to explain the discrepancy. The transaction below re-reads the
  // match and every involved player FOR UPDATE (match first, then players
  // in a fixed id order, to avoid deadlocking against another concurrent
  // edit) and recomputes every derived value from that locked state.
  const [matchPreCheck] = await db.select().from(matchesTable).where(eq(matchesTable.id, matchId));
  if (!matchPreCheck) { res.status(404).json({ error: "Match not found" }); return; }
  const [activeSinglesSeason] = await db.select({ id: seasonsTable.id }).from(seasonsTable)
    .where(and(eq(seasonsTable.isActive, true), eq(seasonsTable.leagueType, "singles"))).limit(1);
  if (!activeSinglesSeason || matchPreCheck.seasonId !== activeSinglesSeason.id) {
    res.status(409).json({ error: "Historical results are locked. Only matches in the active Singles season can be corrected." });
    return;
  }
  const [latestMatch] = await db.select({ id: matchesTable.id }).from(matchesTable)
    .where(eq(matchesTable.seasonId, activeSinglesSeason.id))
    .orderBy(desc(matchesTable.playedAt), desc(matchesTable.id)).limit(1);
  if (!latestMatch || latestMatch.id !== matchId) {
    res.status(409).json({ error: "Only the newest result can be corrected safely. Undo newer results first." });
    return;
  }
  const [teamParticipant] = await db.select({ id: matchParticipantsTable.id })
    .from(matchParticipantsTable).where(eq(matchParticipantsTable.matchId, matchId)).limit(1);
  if (teamParticipant) {
    res.status(400).json({ error: "Team and uneven-team results cannot be changed with the two-player editor. Delete and re-enter the result instead." });
    return;
  }

  class MatchEditConflictError extends Error {}

  let result: { updated: typeof matchesTable.$inferSelect; newEloChange: number; affectedPlayerIds: number[] };
  try {
    result = await db.transaction(async (tx) => {
      const [match] = await tx.select().from(matchesTable).where(eq(matchesTable.id, matchId)).for("update");
      if (!match) throw new MatchEditConflictError("Match not found");

      const stake = parsed.data.stake ?? match.stake;

      const allIds = [...new Set([match.winnerId, match.loserId, winnerId, loserId])].sort((a, b) => a - b);
      const lockedRows: (typeof playersTable.$inferSelect)[] = [];
      for (const id of allIds) {
        const [row] = await tx.select().from(playersTable).where(eq(playersTable.id, id)).for("update");
        if (!row) throw new MatchEditConflictError("One or more players not found");
        lockedRows.push(row);
      }

      const pm = new Map(lockedRows.map(p => [p.id, { ...p }]));

      const origW = pm.get(match.winnerId)!;
      const origL = pm.get(match.loserId)!;

      const loserWasElim = origL.status === "ELIMINATED" && (origL.points + match.stake) > 0;

      origW.elo               = Math.max(800, origW.elo - match.eloChange);
      origW.points            = Math.max(0, origW.points - match.stake);
      origW.seasonWins        = Math.max(0, origW.seasonWins - 1);
      origW.seasonGamesPlayed = Math.max(0, origW.seasonGamesPlayed - 1);
      origW.careerWins        = Math.max(0, origW.careerWins - 1);
      origW.careerGamesPlayed = Math.max(0, origW.careerGamesPlayed - 1);
      origW.careerPoints      = origW.careerPoints - match.stake;

      origL.elo               = origL.elo + match.eloChange;
      origL.points            = origL.points + match.stake;
      origL.seasonLosses      = Math.max(0, origL.seasonLosses - 1);
      origL.seasonGamesPlayed = Math.max(0, origL.seasonGamesPlayed - 1);
      origL.careerLosses      = Math.max(0, origL.careerLosses - 1);
      origL.careerGamesPlayed = Math.max(0, origL.careerGamesPlayed - 1);
      origL.careerPoints      = origL.careerPoints + match.stake;
      if (loserWasElim) {
        origL.status = "ACTIVE";
        origL.timesEliminated = Math.max(0, origL.timesEliminated - 1);
        origW.eliminationsCount = Math.max(0, origW.eliminationsCount - 1);
      }

      const newW = pm.get(winnerId)!;
      const newL = pm.get(loserId)!;
      const newWasUpsetWin = newW.points < newL.points;

      const { newWinnerElo, newLoserElo, change: newEloChange } = applyEloChange(newW.elo, newL.elo);
      const newLoserPts    = Math.max(0, newL.points - stake);
      const newLoserElim   = newLoserPts === 0;

      newW.elo               = newWinnerElo;
      newW.points            = newW.points + stake;
      newW.seasonWins        = newW.seasonWins + 1;
      newW.seasonGamesPlayed = newW.seasonGamesPlayed + 1;
      newW.careerWins        = newW.careerWins + 1;
      newW.careerGamesPlayed = newW.careerGamesPlayed + 1;
      newW.careerPoints      = newW.careerPoints + stake;

      newL.elo               = newLoserElo;
      newL.points            = newLoserPts;
      newL.seasonLosses      = newL.seasonLosses + 1;
      newL.seasonGamesPlayed = newL.seasonGamesPlayed + 1;
      newL.careerLosses      = newL.careerLosses + 1;
      newL.careerGamesPlayed = newL.careerGamesPlayed + 1;
      newL.careerPoints      = newL.careerPoints - stake;
      if (newLoserElim) {
        newL.status = "ELIMINATED";
        newL.timesEliminated = newL.timesEliminated + 1;
        newW.eliminationsCount = newW.eliminationsCount + 1;
      }

      for (const p of pm.values()) {
        await tx.update(playersTable).set({
          elo:               p.elo,
          points:            p.points,
          seasonWins:        p.seasonWins,
          seasonLosses:      p.seasonLosses,
          seasonGamesPlayed: p.seasonGamesPlayed,
          careerWins:        p.careerWins,
          careerLosses:      p.careerLosses,
          careerGamesPlayed: p.careerGamesPlayed,
          careerPoints:      p.careerPoints,
          status:            p.status,
          eliminationsCount: p.eliminationsCount,
          timesEliminated:   p.timesEliminated,
        }).where(eq(playersTable.id, p.id));
      }

      const newWPlayer = pm.get(winnerId)!;
      const newLPlayer = pm.get(loserId)!;
      const [updated] = await tx.update(matchesTable).set({
        winnerId,
        loserId,
        winnerName: newWPlayer.name,
        loserName:  newLPlayer.name,
        eloChange:  newEloChange,
        stake,
        wasUpsetWin: newWasUpsetWin,
        ...(notes !== undefined ? { notes } : {}),
      }).where(eq(matchesTable.id, matchId)).returning();

      // Remove the now-stale generated feed card. A corrected result can be
      // announced again by the normal result flow if it is re-entered; keeping
      // the old winner/loser text visible would be actively misleading.
      await tx.execute(sql`
        UPDATE community_posts
        SET status = 'rejected'
        WHERE post_type = 'auto'
          AND auto_meta->>'matchId' = ${String(matchId)}
          AND auto_meta->>'type' = 'match'
      `);

      // Editions freeze their dialogue. Retire the old story row under a
      // non-canonical key so live viewers invalidate that segment, while the
      // next programme build can create a fresh canonical story row from the
      // corrected winner/loser facts. Reusing the same row would make an old
      // Edition's frozen words look valid again after regeneration.
      await tx.execute(sql`
        UPDATE broadcast_stories
        SET story_key = story_key || ':superseded:' || id::text,
            facts = facts - 'matchId' - 'resultRef',
            lifecycle = 'RESOLVED',
            resolved_at = NOW(),
            updated_at = NOW()
        WHERE league_type = 'singles'
          AND anchor_match_id = ${matchId}
          AND story_key NOT LIKE '%:superseded:%'
      `);

      // The result being edited is guaranteed to be the newest one, so a
      // short replay of each affected player's result sequence gives an exact
      // current streak, including earlier uneven-team appearances.
      for (const playerId of allIds) {
        const history = await tx.execute(sql`
          SELECT m.played_at,
                 CASE WHEN mp.player_id IS NOT NULL THEN mp.team = 'winner'
                      ELSE m.winner_id = ${playerId} END AS won
          FROM matches m
          LEFT JOIN match_participants mp
            ON mp.match_id = m.id AND mp.player_id = ${playerId}
          WHERE m.winner_id = ${playerId} OR m.loser_id = ${playerId} OR mp.player_id = ${playerId}
          ORDER BY m.played_at DESC, m.id DESC
        `);
        const rows = history.rows as { won: boolean }[];
        let count = 0;
        if (rows.length > 0) {
          const firstWon = rows[0].won;
          for (const row of rows) {
            if (row.won !== firstWon) break;
            count++;
          }
          await tx.update(playersTable).set({
            currentWinStreak: firstWon ? count : 0,
            currentLossStreak: firstWon ? 0 : count,
          }).where(eq(playersTable.id, playerId));
        } else {
          await tx.update(playersTable).set({ currentWinStreak: 0, currentLossStreak: 0 })
            .where(eq(playersTable.id, playerId));
        }
      }

      return { updated, newEloChange, affectedPlayerIds: allIds };
    });
  } catch (err) {
    if (err instanceof MatchEditConflictError) {
      res.status(404).json({ error: err.message });
      return;
    }
    throw err;
  }

  invalidateProgressCache(result.affectedPlayerIds);

  void logAdminAction(req, "match.edit", "match", matchId, {
    before: { winner: matchPreCheck.winnerName, loser: matchPreCheck.loserName, stake: matchPreCheck.stake, notes: matchPreCheck.notes },
    after:  { winner: result.updated.winnerName, loser: result.updated.loserName, stake: result.updated.stake, notes: result.updated.notes },
  });

  res.json({ match: result.updated, eloChange: result.newEloChange });
});

// ── Retire player while preserving league history ────────────────────────────
router.delete("/admin/players/:id", async (req, res): Promise<void> => {
  const playerId = Number(req.params.id);
  if (isNaN(playerId)) { res.status(400).json({ error: "Invalid id" }); return; }

  const [player] = await db.select({ id: playersTable.id, name: playersTable.name })
    .from(playersTable).where(eq(playersTable.id, playerId));
  if (!player) { res.status(404).json({ error: "Player not found" }); return; }

  await db.update(playersTable).set({ isActive: false, status: "INACTIVE" }).where(eq(playersTable.id, playerId));

  req.log.info({ playerId, name: player.name }, "Player retired by admin");
  void logAdminAction(req, "player.retire", "player", playerId, { name: player.name });
  res.json({ ok: true, retired: player.name });
});

router.get("/admin/session", (_req, res): void => {
  res.json({ ok: true });
});

// ── Override player Elo ────────────────────────────────────────────────────────
const EloOverrideBody = z.object({ elo: z.number().int().min(800).max(2000) });

router.patch("/admin/players/:id/elo", async (req, res): Promise<void> => {
  const playerId = Number(req.params.id);
  if (isNaN(playerId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const parsed = EloOverrideBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }

  const { elo } = parsed.data;
  // calcTier() (lib/elo.ts) is the one canonical source for tier — every
  // page derives a player's tier from it, so an admin Elo override always
  // agrees with what the player's own profile shows for the same Elo.
  const tier = calcTier(elo);

  const [before] = await db.select({ elo: playersTable.elo, name: playersTable.name }).from(playersTable).where(eq(playersTable.id, playerId));

  const [updated] = await db.update(playersTable)
    .set({ elo })
    .where(eq(playersTable.id, playerId))
    .returning();

  if (!updated) { res.status(404).json({ error: "Player not found" }); return; }
  void logAdminAction(req, "player.elo_override", "player", playerId, {
    name: before?.name, beforeElo: before?.elo, afterElo: elo, tier,
  });
  res.json({ ok: true, elo, tier });
});

// ── Retroactive achievement sweep ─────────────────────────────────────────────
router.post("/admin/achievement-sweep", async (_req, res): Promise<void> => {
  const result = await retroactiveSweep();
  res.json({ ok: true, ...result });
});

// ── Get all seasons with standings for admin (3 queries total, not N+1) ───────
// Scoped to Singles — the season-editor admin UI predates Doubles/Shift Wars
// having their own season rows and only knows how to render singles-shaped
// standings; see /admin/seasons/doubles and /admin/seasons/shift-wars below
// for their own independent season lists.
router.get("/admin/seasons", async (_req, res): Promise<void> => {
  const seasons = await db.select().from(seasonsTable).where(eq(seasonsTable.leagueType, "singles")).orderBy(seasonsTable.id);
  if (seasons.length === 0) { res.json([]); return; }

  const seasonIds = seasons.map(s => s.id);
  const [allStandings, allPlayers] = await Promise.all([
    db.select().from(seasonStandingsTable).where(inArray(seasonStandingsTable.seasonId, seasonIds)),
    db.select({ id: playersTable.id, name: playersTable.name }).from(playersTable),
  ]);

  const playerMap = new Map(allPlayers.map(p => [p.id, p.name]));
  const standingsBySeason = new Map<number, typeof allStandings>();
  for (const s of allStandings) {
    if (!standingsBySeason.has(s.seasonId)) standingsBySeason.set(s.seasonId, []);
    standingsBySeason.get(s.seasonId)!.push(s);
  }

  const result = seasons.map(season => ({
    ...season,
    standings: (standingsBySeason.get(season.id) ?? [])
      .map(s => ({ ...s, playerName: playerMap.get(s.playerId) ?? "Unknown" }))
      .sort((a, b) => a.position - b.position),
  }));

  res.json(result);
});

// ── Doubles Event / Shift Wars season history — own independent lists now
// that they don't share the singles seasons row anymore ───────────────────
router.get("/admin/seasons/doubles", async (_req, res): Promise<void> => {
  const seasons = await db.select().from(seasonsTable).where(eq(seasonsTable.leagueType, "doubles")).orderBy(seasonsTable.id);
  res.json(seasons);
});

router.get("/admin/seasons/shift-wars", async (_req, res): Promise<void> => {
  const seasons = await db.select().from(seasonsTable).where(eq(seasonsTable.leagueType, "shift_wars")).orderBy(seasonsTable.id);
  res.json(seasons);
});

// ── Admin announcements — push a message to all (or specific) players ───────
// The delivery pipeline (createAnnouncement -> createNotification -> real
// push + in-app notification row) already existed in notificationService.ts;
// it just never had a route in front of it, and was silently failing until
// the notifications table above got its missing columns (see seedCommunityTables).
//
// This previously passed a hardcoded guessed admin player id ("the one real
// admin, matches the convention already used by /admin/test-comms below" —
// which wasn't actually true; test-comms uses the logged-in session's real
// player id, not a constant). admin_announcements.admin_id had a NOT NULL +
// FK to players(id), so that guess threw a foreign-key violation on every
// single call unless that exact id happened to exist — meaning the whole
// feature could fail outright before a single player notification was ever
// created. Admin access here is PIN-only and was never tied to a player
// record, so there's no real admin player id to pass; createAnnouncement
// now takes null, and relax_admin_announcements_admin_id.ts made the column
// nullable to match (see that migration's comment for the full reasoning).

const AnnouncementBody = z.object({
  title: z.string().min(1),
  body: z.string().min(1),
  target_players: z.array(z.number().int().positive()).nullable().optional(),
  critical: z.boolean().optional(),
});

router.post("/admin/announcements", requireAdminSession, async (req, res): Promise<void> => {
  const parsed = AnnouncementBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const { title, body, target_players, critical } = parsed.data;
  try {
    const announcementId = await createAnnouncement(
      null, title, body, target_players ?? null, critical ?? false
    );
    res.json({ ok: true, id: announcementId });
  } catch (err) {
    req.log.error({ err }, "POST /admin/announcements failed");
    res.status(500).json({ error: "Failed to send announcement" });
  }
});

// ── Notification analytics — open/click rates over the last 30 days ─────────
/** What used outbound bandwidth, per route, over the last `days` days (default 7). */
router.get("/admin/bandwidth", requireAdminSession, async (req, res): Promise<void> => {
  const days = Math.min(60, Math.max(1, Number(req.query.days) || 7));
  res.json(await bandwidthReport(days));
});

router.get("/admin/notifications/analytics", requireAdminSession, async (req, res): Promise<void> => {
  try {
    const stats = await getNotificationAnalytics();
    res.json({
      total_sent:    Number(stats?.total_sent ?? 0),
      total_opened:  Number(stats?.total_opened ?? 0),
      open_rate:     Number(stats?.open_rate ?? 0),
      total_clicked: Number(stats?.total_clicked ?? 0),
      click_rate:    Number(stats?.click_rate ?? 0),
    });
  } catch (err) {
    req.log.error({ err }, "GET /admin/notifications/analytics failed");
    res.status(500).json({ error: "Failed to load analytics" });
  }
});

// ── Test comms: send a real notification through the real pipeline ──────────
// This used to hardcode player ids 1 and 2 ("Graeme" and "Sean") and write
// fake rows straight into direct_messages/community_posts/notifications —
// no admin auth check, no existence check on those ids, no try/catch. The
// moment either hardcoded id didn't match a real row, the insert threw a
// foreign-key violation and Express returned a bare, undiagnosable 500 —
// almost certainly what was being hit. It also never actually tested push
// delivery: every insert went straight to the table, bypassing both real
// notification pipelines (and the push send they trigger) entirely, so a
// 200 from the old version never actually proved anything was reaching a
// device. It also wrote a fake DM into a real inbox and a fake post into
// the real community feed, live, every time it ran — worth not doing.
//
// This version requires admin auth, takes the target player as a real
// parameter (defaulting to the admin's own account), confirms that player
// exists before touching anything, and sends one real notification of each
// kind through the actual pipelines (notificationService.ts +
// communityNotify.ts's thin wrapper over it) — including a real push
// attempt via sendTestNotification, whose result says exactly what
// happened rather than just "ok: true".
const TestCommsBody = z.object({ playerId: z.number().int().positive().optional() });

router.post("/admin/test-comms", requireAdminSession, async (req, res): Promise<void> => {
  const adminPlayerId = (req.session as any)?.playerId as number | undefined;
  if (!adminPlayerId) { res.status(401).json({ error: "Login required" }); return; }

  const parsed = TestCommsBody.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const targetId = parsed.data.playerId ?? adminPlayerId;

  try {
    const target = (await db.execute(sql`SELECT id, name FROM players WHERE id = ${targetId}`)).rows[0] as any;
    if (!target) { res.status(404).json({ error: `No player with id ${targetId}` }); return; }

    // Real push attempt, real diagnostics — see notificationService.ts.
    const push = await sendTestNotification(targetId);

    // One of each in-app notification "shape" this pipeline handles, so the
    // notification list/preferences UI has something real to show too.
    void createCommunityNotification({
      playerId: targetId,
      type: "post_liked",
      actorId: adminPlayerId,
      entityType: "post",
      message: "Test — community notifications are working!",
    });

    res.json({ ok: true, target: { id: target.id, name: target.name }, push });
  } catch (err: any) {
    // See routes/notifications.ts's own version of this fix — Drizzle
    // wraps the real Postgres error in a generic "Failed query: ..."
    // message and puts the actual reason on err.cause.
    const detail = err?.cause?.message ?? err?.message ?? String(err);
    req.log.error({ err }, "POST /admin/test-comms failed");
    res.status(500).json({ error: "Failed to send test comms", detail });
  }
});

// ── Full data export (JSON backup) — requires admin session ───────────────────
router.get("/admin/export", async (_req, res): Promise<void> => {
  const backup = await buildBackup();
  const filename = `tkdl-backup-${new Date().toISOString().split("T")[0]}.json`;
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  void logAdminAction(_req,"backup.export","backup",null,{tables:Object.keys(backup.data).length,rows:Object.values(backup.data).reduce((sum,rows)=>sum+rows.length,0),version:"3.0"});
  res.json(backup);
});

const BackupPreviewBody = z.object({
  format: z.literal("tkdl-league-backup"),
  version: z.literal("3.0"),
  exportedAt: z.string().datetime(),
  manifest: z.record(z.string(), z.number().int().nonnegative()),
});

// Compare backup metadata with the live database without uploading any rows
// or writing anything. The browser validates the actual file contents first.
router.post("/admin/backup/preview", async (req, res): Promise<void> => {
  const parsed=BackupPreviewBody.safeParse(req.body);
  if(!parsed.success){res.status(400).json({error:"Unsupported or malformed backup manifest"});return;}
  const excluded=new Set(["sessions","users","push_subscriptions","pending_push_notifications","notification_batches","card_clash_debug_logs","app_schema_migrations","app_bootstrap_versions","season_reset_lock","broadcast_admin_build_lock"]);
  const publicTables=await db.execute(sql`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`);
  const allowed=(publicTables.rows as any[]).map(row=>String(row.tablename)).filter(name=>/^[a-z][a-z0-9_]*$/.test(name)&&!excluded.has(name));
  const comparisons=await Promise.all(Object.entries(parsed.data.manifest).map(async([table,backupRows])=>{
    if(table==="account_directory"){
      const current=await db.execute(sql`SELECT COUNT(*)::int count FROM users`);
      const currentRows=Number((current.rows[0] as any)?.count??0);
      return {table,backupRows,currentRows,delta:backupRows-currentRows,available:true,securityFiltered:true};
    }
    if(!allowed.includes(table))return {table,backupRows,currentRows:null,delta:null,available:false,securityFiltered:false};
    const current=await db.execute(sql.raw(`SELECT COUNT(*)::int count FROM "${table}"`));
    const currentRows=Number((current.rows[0] as any)?.count??0);
    return {table,backupRows,currentRows,delta:backupRows-currentRows,available:true,securityFiltered:false};
  }));
  const manifestTables=new Set(Object.keys(parsed.data.manifest));
  res.json({
    readOnly:true,exportedAt:parsed.data.exportedAt,
    backupRows:Object.values(parsed.data.manifest).reduce((n,v)=>n+v,0),
    currentRows:comparisons.reduce((n,row)=>n+(row.currentRows??0),0),
    comparisons:comparisons.sort((a,b)=>Math.abs(Number(b.delta??0))-Math.abs(Number(a.delta??0))||a.table.localeCompare(b.table)),
    tablesMissingFromBackup:allowed.filter(table=>!manifestTables.has(table)),
    unavailableTables:comparisons.filter(row=>!row.available).map(row=>row.table),
    restoreEnabled:false,
  });
});

/** Neon this month: estimated awake hours (free plan: 100 compute-hours, ~400 h at 0.25 CU) and data sent back by Neon (free: 5 GB). */
router.get("/admin/neon-usage", async (_req, res): Promise<void> => {
  const awake = await awakeReport(14);
  await flushBandwidth();
  const e = await db.execute(sql`SELECT COALESCE(SUM(bytes),0)::bigint b FROM bandwidth_daily WHERE route = ${DB_READ_KEY}
    AND date_trunc('month', day) = date_trunc('month', (NOW() AT TIME ZONE 'Europe/London')::date)`).catch(() => ({ rows: [{ b: 0 }] }));
  const clips = clipsConfigured() ? await clipUsage().catch(() => null) : null;
  res.json({ ...awake, egressBytes: Number((e.rows[0] as { b: string | number }).b), limits: { computeHours: 100, cu: 0.25, egressBytes: 5 * 1024 ** 3 }, clips });
});

/** Database space: how full the free 1 GB is, the biggest tables, and what the daily tidy removes. */
router.get("/admin/storage", async (_req, res): Promise<void> => { res.json(await storageReport()); });
router.post("/admin/storage/tidy", async (req, res): Promise<void> => {
  const removed = await runTidy();
  void logAdminAction(req, "storage.tidy", "storage", null, removed);
  res.json({ removed, ...(await storageReport()) });
});

/** Automatic backups that have run (the weekly GitHub job), newest first. */
router.get("/admin/backup/runs", async (_req, res): Promise<void> => {
  await ensureBackupRuns();
  const r = await db.execute(sql`SELECT kind, at, tables, rows FROM backup_runs ORDER BY at DESC LIMIT 12`);
  res.json({ runs: r.rows, configured: !!process.env.BACKUP_TOKEN });
});

// ── Admin audit log — recent admin actions (match edits, standings edits,
// Elo overrides, player deletes, season resets, playoff results) ─────────────
router.get("/admin/audit-log", async (req, res): Promise<void> => {
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const rows = await getRecentAdminActions(limit);
  res.json(rows);
});

// ── Doubles event: random team draw for a season ───────────────────────────────
// Draw logic itself lives in lib/doublesDraw.ts, shared with the automatic
// reroll that happens at the start of every new season (see seasonReset.ts) —
// this route is now just the manual "reroll" trigger from the admin panel.
const DoublesDrawBody = z.object({ force: z.boolean().optional().default(false) });

router.post("/admin/seasons/:id/doubles/draw", async (req, res): Promise<void> => {
  const seasonId = Number(req.params.id);
  if (isNaN(seasonId)) { res.status(400).json({ error: "Invalid season id" }); return; }
  const parsed = DoublesDrawBody.safeParse(req.body ?? {});
  const force = parsed.success ? parsed.data.force : false;

  const [season] = await db.select().from(seasonsTable).where(eq(seasonsTable.id, seasonId));
  if (!season) { res.status(404).json({ error: "Season not found" }); return; }

  const beforeResult=await db.execute(sql`
    SELECT
      (SELECT COUNT(*)::int FROM doubles_teams WHERE season_id=${seasonId}) team_count,
      (SELECT COUNT(*)::int FROM doubles_matches WHERE season_id=${seasonId}) standard_match_count,
      (SELECT COUNT(*)::int FROM doubles_combined_matches WHERE season_id=${seasonId}) combined_match_count
  `);
  const before:any=beforeResult.rows[0]??{};

  const result = await drawDoublesTeams(seasonId, { force });
  if (!result.ok) {
    const status = result.error.startsWith("Doubles teams already exist") ? 409 : 400;
    res.status(status).json({ error: result.error });
    return;
  }
  void logAdminAction(req,force?"doubles.teams.redraw":"doubles.teams.draw","season",seasonId,{
    seasonName:season.name,
    previousTeams:Number(before.team_count??0),
    removedMatches:Number(before.standard_match_count??0)+Number(before.combined_match_count??0),
    newTeams:result.teams.length,
  });
  res.status(201).json({ teams: result.teams });
});

// ── Past season tables (Singles) ────────────────────────────────────────────
// Check what each finished season's final table says against its match rows;
// tidy takes off players with a 0-0 row and no matches that season (backed up,
// restorable). Nothing changes until an admin presses Tidy.
router.get("/admin/season-tables/check", async (_req, res): Promise<void> => {
  res.json({ seasons: await checkSinglesSeasonTables(db as never) });
});
router.post("/admin/season-tables/tidy", async (req, res): Promise<void> => {
  const r = await tidySinglesSeasonTables(db as never);
  for (const m of r.moved) if (m.to <= 3) await grantIfNotHas(m.playerId, "UNBREAKABLE").catch(err => logger.error({ err, m }, "UNBREAKABLE grant failed"));
  if (r.removed.length || r.moved.length) scheduleAchievementsV2Sync();
  await logAdminAction(req, "season_tables.tidy", "seasons", null, { removed: r.removed.length, moved: r.moved.length });
  res.json(r);
});
router.post("/admin/season-tables/restore", async (req, res): Promise<void> => {
  const restored = await restoreRemovedStandings(db as never);
  await logAdminAction(req, "season_tables.restore", "seasons", null, { restored });
  res.json({ restored });
});

export default router;
