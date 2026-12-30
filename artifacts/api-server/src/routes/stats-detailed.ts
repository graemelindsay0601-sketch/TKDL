import { Router } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { statsService } from "../services/stats-service";
import { streakService } from "../services/streak-service";
import { drillProgressService } from "../services/drill-progress-service";
import { postMatchAnalysisService } from "../services/post-match-analysis-service";
import { generatePracticeRoutine } from "./practice";
import { practiceSeats } from "../lib/practice-seats";

const router = Router();

type TimeWindow = "7days" | "30days" | "90days" | "all";
function getDateFilter(window: string | undefined): Date {
  const now = new Date();
  switch (window as TimeWindow) {
    case "7days":  return new Date(now.getTime() - 7  * 24 * 60 * 60 * 1000);
    case "30days": return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    case "90days": return new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    default:       return new Date(0); // "all"
  }
}

// GET /api/players/:id/stats/categories - Game type breakdown
router.get("/players/:id/stats/categories", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    const window = (req.query.window as any) || "all";
    
    if (isNaN(playerId)) {
      res.status(400).json({ error: "Invalid player ID" });
      return;
    }

    const breakdown = await statsService.getGameTypeBreakdown(playerId, window);
    res.json(breakdown);
  } catch (err) {
    req.log.error({ err }, "Failed to get category breakdown");
    res.status(500).json({ error: "Failed to get stats" });
  }
});

// GET /api/players/:id/stats/category/:category - Detailed stats for M501, Tour, Practice, League
router.get("/players/:id/stats/category/:category", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    const category = req.params.category as any;
    const window = (req.query.window as any) || "all";
    
    if (isNaN(playerId)) {
      res.status(400).json({ error: "Invalid player ID" });
      return;
    }

    if (!["M501", "Tour", "Practice", "League"].includes(category)) {
      res.status(400).json({ error: "Invalid category. Must be M501, Tour, Practice, or League" });
      return;
    }

    const stats = await statsService.getCategoryStats(playerId, category, window);
    res.json(stats);
  } catch (err) {
    req.log.error({ err }, "Failed to get category stats");
    res.status(500).json({ error: "Failed to get stats" });
  }
});

// GET /api/players/:id/stats/category/:category/trends - Monthly trends for category
router.get("/players/:id/stats/category/:category/trends", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    const category = req.params.category as any;
    
    if (isNaN(playerId)) {
      res.status(400).json({ error: "Invalid player ID" });
      return;
    }

    if (!["M501", "Tour", "Practice", "League"].includes(category)) {
      res.status(400).json({ error: "Invalid category" });
      return;
    }

    const trends = await statsService.getCategoryTrends(playerId, category);
    res.json(trends);
  } catch (err) {
    req.log.error({ err }, "Failed to get category trends");
    res.status(500).json({ error: "Failed to get trends" });
  }
});

// GET /api/players/:id/stats/category/:category/darts - Dart profile for category
router.get("/players/:id/stats/category/:category/darts", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    const category = req.params.category as any;
    
    if (isNaN(playerId)) {
      res.status(400).json({ error: "Invalid player ID" });
      return;
    }

    if (!["M501", "Tour", "Practice", "League"].includes(category)) {
      res.status(400).json({ error: "Invalid category" });
      return;
    }

    const profile = await statsService.getCategoryDartProfile(playerId, category);
    res.json(profile);
  } catch (err) {
    req.log.error({ err }, "Failed to get dart profile");
    res.status(500).json({ error: "Failed to get dart profile" });
  }
});

// GET /api/players/:id/stats/category/:category/sessions - Sessions for category
router.get("/players/:id/stats/category/:category/sessions", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    const category = req.params.category as any;
    const limit = Math.min(parseInt(req.query.limit as string, 10) || 50, 100);
    
    if (isNaN(playerId)) {
      res.status(400).json({ error: "Invalid player ID" });
      return;
    }

    if (!["M501", "Tour", "Practice", "League"].includes(category)) {
      res.status(400).json({ error: "Invalid category" });
      return;
    }

    const sessions = await statsService.getCategorySessions(playerId, category, limit);
    res.json(sessions);
  } catch (err) {
    req.log.error({ err }, "Failed to get sessions");
    res.status(500).json({ error: "Failed to get sessions" });
  }
});

// GET /api/players/:id/stats/sessions/:sessionId - Session detail
router.get("/players/:id/stats/sessions/:sessionId", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    const sessionId = parseInt(req.params.sessionId, 10);
    
    if (isNaN(playerId) || isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid parameters" });
      return;
    }

    const detail = await statsService.getSessionDetail(playerId, sessionId);
    if (!detail) {
      res.status(404).json({ error: "Session not found" });
      return;
    }

    res.json(detail);
  } catch (err) {
    req.log.error({ err }, "Failed to get session detail");
    res.status(500).json({ error: "Failed to get session detail" });
  }
});

// GET /api/players/:id/stats/coach-feed - Data for coach integration
router.get("/players/:id/stats/coach-feed", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    
    if (isNaN(playerId)) {
      res.status(400).json({ error: "Invalid player ID" });
      return;
    }

    const coachData = await statsService.getCoachFeedData(playerId);
    res.json(coachData);
  } catch (err) {
    req.log.error({ err }, "Failed to get coach feed");
    res.status(500).json({ error: "Failed to get coach feed" });
  }
});

// DEBUG ENDPOINT: /api/players/:id/stats/debug - Diagnostic stats info
router.get("/players/:id/stats/debug", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    
    if (isNaN(playerId)) {
      res.status(400).json({ error: "Invalid player ID" });
      return;
    }

    // Test categories endpoint
    const breakdown = await statsService.getGameTypeBreakdown(playerId, "all");
    
    // Test specific category
    const leagueStats = await statsService.getCategoryStats(playerId, "League", "all");
    
    res.json({
      playerId,
      timestamp: new Date().toISOString(),
      breakdown: {
        count: breakdown.length,
        data: breakdown.slice(0, 2), // Show first 2
      },
      leagueStats: {
        exists: !!leagueStats,
        matches: leagueStats?.matches ?? 0,
        wins: leagueStats?.wins ?? 0,
      },
      note: "This endpoint is for debugging only. Remove before production.",
    });
  } catch (err) {
    req.log.error({ err }, "Debug endpoint failed");
    res.status(500).json({ 
      error: "Debug endpoint failed",
      message: err instanceof Error ? err.message : "Unknown error"
    });
  }
});

// ── Streaks, drill progress, time-of-day, post-match analysis ──────────────────
// The service logic below (streak-service.ts, drill-progress-service.ts,
// post-match-analysis-service.ts) already existed, fully written against real
// match/practice data — it just never had routes registered in front of it.

// GET /api/players/:id/streaks
router.get("/players/:id/streaks", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    if (isNaN(playerId)) { res.status(400).json({ error: "Invalid player ID" }); return; }
    res.json(await streakService.getStreakData(playerId));
  } catch (err) {
    req.log.error({ err }, "Failed to get streaks");
    res.status(500).json({ error: "Failed to get streaks" });
  }
});

// POST /api/players/:id/drills/complete
router.post("/players/:id/drills/complete", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    if (isNaN(playerId)) { res.status(400).json({ error: "Invalid player ID" }); return; }

    // The Coach tab this feeds lives on account.tsx, behind <LoginGate> — so
    // (unlike the shared-kiosk match/practice submission routes) a drill
    // completion should only ever be logged for whoever is signed in.
    const sessionPlayerId = (req.session as any)?.playerId ?? null;
    if (!sessionPlayerId) { res.status(401).json({ error: "Login required" }); return; }
    if (sessionPlayerId !== playerId) { res.status(403).json({ error: "You can only log drills for your own account" }); return; }

    const { drillId, drillTitle, durationMinutes, score, difficulty, notes } = req.body ?? {};
    if (!drillId || !drillTitle || typeof score !== "number") {
      res.status(400).json({ error: "drillId, drillTitle and score are required" }); return;
    }
    const completion = await drillProgressService.completeDrill(
      playerId, drillId, drillTitle, durationMinutes ?? 0, score, difficulty ?? "medium", notes
    );
    res.json(completion);
  } catch (err) {
    req.log.error({ err }, "Failed to complete drill");
    res.status(500).json({ error: "Failed to record drill completion" });
  }
});

// GET /api/players/:id/drills/stats
router.get("/players/:id/drills/stats", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    if (isNaN(playerId)) { res.status(400).json({ error: "Invalid player ID" }); return; }
    res.json(await drillProgressService.getPlayerDrillStats(playerId));
  } catch (err) {
    req.log.error({ err }, "Failed to get drill stats");
    res.status(500).json({ error: "Failed to get drill stats" });
  }
});

// GET /api/players/:id/drills/milestones
router.get("/players/:id/drills/milestones", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    if (isNaN(playerId)) { res.status(400).json({ error: "Invalid player ID" }); return; }
    res.json(await drillProgressService.getPlayerDrillMilestones(playerId));
  } catch (err) {
    req.log.error({ err }, "Failed to get drill milestones");
    res.status(500).json({ error: "Failed to get drill milestones" });
  }
});

// GET /api/players/:id/drills/adaptive
router.get("/players/:id/drills/adaptive", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    if (isNaN(playerId)) { res.status(400).json({ error: "Invalid player ID" }); return; }
    const drills = await drillProgressService.getPlayerDrillStats(playerId);
    const DIFFICULTY_ORDER = ["easy", "medium", "hard", "master"] as const;
    const adaptive = drills.map(drill => {
      const score = drill.averageScore ?? 0;
      const currentDifficulty = score >= 90 ? "master" : score >= 75 ? "hard" : score >= 60 ? "medium" : "easy";
      // Every tier up to and including the current one has been reached —
      // this used to hardcode ["easy"] regardless of actual progress, so the
      // Adaptive Difficulty progress bar could never show medium/hard/master
      // as completed even once a player had clearly cleared them.
      const currentIdx = DIFFICULTY_ORDER.indexOf(currentDifficulty);
      return {
        drillId: drill.drillId,
        drillTitle: drill.drillTitle,
        currentDifficulty,
        mastery: drill.averageScore || 0,
        completedDifficulties: DIFFICULTY_ORDER.slice(0, currentIdx + 1),
        nextChallenge: drill.nextGoal || "Complete this level",
        // Not derived from real history yet (would need a proper mastery-over-time
        // model) — null rather than a fabricated number.
        daysToNextLevel: null,
      };
    });
    res.json(adaptive);
  } catch (err) {
    req.log.error({ err }, "Failed to get adaptive difficulty");
    res.status(500).json({ error: "Failed to get adaptive difficulty" });
  }
});

// GET /api/players/:id/drills/next-recommendation
// getNextDrillRecommendation needs the same "coach drills" catalog the Coach
// tab and drill-completion logging already use (id/title/duration, from
// practice-routine's rule-based drill generator) — reused here directly
// rather than guessed at, now that the drill catalog is shared.
router.get("/players/:id/drills/next-recommendation", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    if (isNaN(playerId)) { res.status(400).json({ error: "Invalid player ID" }); return; }
    const { drills } = await generatePracticeRoutine(playerId);
    const recommendation = await drillProgressService.getNextDrillRecommendation(playerId, drills);
    res.json(recommendation);
  } catch (err) {
    req.log.error({ err }, "Failed to get next drill recommendation");
    res.status(500).json({ error: "Failed to get next drill recommendation" });
  }
});

// GET /api/players/:id/stats/time-of-day
router.get("/players/:id/stats/time-of-day", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    if (isNaN(playerId)) { res.status(400).json({ error: "Invalid player ID" }); return; }

    // played_at is TIMESTAMPTZ, so bare EXTRACT(HOUR FROM played_at) returns
    // the hour in whatever timezone the DB session happens to default to —
    // UTC on this hosted Postgres, not league-local time. A match actually
    // played at 9pm Europe/London (8pm UTC in summer, or 9pm UTC in winter)
    // would land in the wrong bucket, or drift across the DST change twice a
    // year, purely because nothing pinned the zone. The rest of this
    // codebase already treats this as a real footgun, not a non-issue —
    // see batchingService.ts's `sent_at AT TIME ZONE 'Europe/London'` and
    // the add_performance_indexes_5 migration's comment on exactly this —
    // so this query gets the same explicit conversion.
    const result = await db.execute(sql`
      WITH matches_with_hour AS (
        SELECT
          EXTRACT(HOUR FROM played_at AT TIME ZONE 'Europe/London')::int as hour,
          winner_id = ${playerId} as won,
          CASE WHEN winner_id = ${playerId} THEN winner_darts ELSE loser_darts END as darts,
          CASE WHEN winner_id = ${playerId}
            THEN winner_checkout_hits::float / NULLIF(winner_checkout_attempts, 0)
            ELSE loser_checkout_hits::float / NULLIF(loser_checkout_attempts, 0)
          END as checkout_rate
        FROM matches
        WHERE winner_id = ${playerId} OR loser_id = ${playerId}
      ),
      hour_stats AS (
        SELECT
          CASE
            WHEN hour >= 9 AND hour < 12 THEN '9am-12pm'
            WHEN hour >= 12 AND hour < 15 THEN '12pm-3pm'
            WHEN hour >= 15 AND hour < 18 THEN '3pm-6pm'
            WHEN hour >= 18 AND hour < 21 THEN '6pm-9pm'
            ELSE 'Other'
          END as time_window,
          COUNT(*)::int as total_matches,
          COUNT(CASE WHEN won THEN 1 END)::int as wins,
          COALESCE(AVG(darts), 0)::numeric as avg_darts,
          COALESCE(AVG(checkout_rate), 0)::numeric as avg_checkout
        FROM matches_with_hour
        GROUP BY time_window
      )
      SELECT
        time_window as hour,
        total_matches as matches,
        wins,
        (wins::float / NULLIF(total_matches, 0))::numeric as "winRate",
        avg_darts as "avgDarts",
        avg_checkout as "avgCheckout"
      FROM hour_stats
      ORDER BY time_window
    `);

    // Postgres NUMERIC comes back from pg as a string (no default type
    // parser, unlike float8/int), and avg_darts/avg_checkout/winRate are all
    // cast to ::numeric above — sending result.rows straight through handed
    // the frontend strings for all three, which crashed
    // TimeOfDayPerformance's `(stat.avgDarts ?? 0).toFixed(0)` (?? only
    // catches null/undefined, not "a string that isn't a number"). Same
    // explicit Number() coercion the sibling /stats/monthly-trends endpoint
    // below already uses for its own ::numeric column.
    res.json((result.rows as any[]).map(r => ({
      hour:        r.hour,
      matches:     Number(r.matches),
      wins:        Number(r.wins),
      winRate:     Number(r.winRate),
      avgDarts:    Number(r.avgDarts),
      avgCheckout: Number(r.avgCheckout),
    })));
  } catch (err) {
    req.log.error({ err }, "Failed to get time-of-day stats");
    res.status(500).json({ error: "Failed to get time-of-day stats" });
  }
});

// GET /api/stats/format-breakdown
// League-wide game-type popularity, used by the Analytics tab's "Game Format
// Breakdown" (advanced-analytics.tsx) — that view previously had no backend
// data behind it at all (its state setter was never called). This mirrors
// the query already used by the admin-only /admin/practice/stats endpoint,
// just without the admin gate, since it's read-only aggregate data safe for
// any logged-in player to see.
router.get("/stats/format-breakdown", async (req, res) => {
  try {
    const result = await db.execute(sql`
      SELECT
        game_type_name AS "gameType",
        COUNT(*)::int  AS "totalMatches"
      FROM practice_sessions
      GROUP BY game_type_name
      ORDER BY "totalMatches" DESC
      LIMIT 10
    `);
    const rows = result.rows as any[];
    const total = rows.reduce((s, r) => s + Number(r.totalMatches), 0);
    res.json(rows.map(r => ({
      gameType:     r.gameType,
      totalMatches: Number(r.totalMatches),
      popularity:   total > 0 ? (Number(r.totalMatches) / total) * 100 : 0,
    })));
  } catch (err) {
    req.log.error({ err }, "Failed to get format breakdown");
    res.status(500).json({ error: "Failed to get format breakdown" });
  }
});

// GET /api/stats/monthly-trends
// League-wide matches + checkout rate per month, used by the Analytics
// tab's "Trends" view — same "state setter never called" situation as
// format-breakdown above.
router.get("/stats/monthly-trends", async (req, res) => {
  try {
    const result = await db.execute(sql`
      WITH sides AS (
        SELECT played_at,
          winner_checkout_hits::float / NULLIF(winner_checkout_attempts, 0) AS checkout_rate
        FROM matches
        WHERE played_at >= NOW() - INTERVAL '6 months'
        UNION ALL
        SELECT played_at,
          loser_checkout_hits::float / NULLIF(loser_checkout_attempts, 0) AS checkout_rate
        FROM matches
        WHERE played_at >= NOW() - INTERVAL '6 months'
      )
      SELECT
        to_char(date_trunc('month', played_at), 'Mon YYYY') AS month,
        date_trunc('month', played_at)                      AS month_start,
        COUNT(*)::int / 2                                   AS matches,
        COALESCE(AVG(checkout_rate), 0)::numeric            AS "avgCheckout"
      FROM sides
      GROUP BY date_trunc('month', played_at)
      ORDER BY month_start ASC
    `);
    res.json((result.rows as any[]).map(r => ({
      month:      r.month,
      matches:    Number(r.matches),
      avgCheckout: Number(r.avgCheckout),
    })));
  } catch (err) {
    req.log.error({ err }, "Failed to get monthly trends");
    res.status(500).json({ error: "Failed to get monthly trends" });
  }
});

// GET /api/matches/:matchId/analysis?playerId=X
router.get("/matches/:matchId/analysis", async (req, res) => {
  try {
    const matchId = parseInt(req.params.matchId, 10);
    const playerId = parseInt(req.query.playerId as string, 10);
    if (isNaN(matchId) || isNaN(playerId)) {
      res.status(400).json({ error: "Invalid matchId or playerId" }); return;
    }
    res.json(await postMatchAnalysisService.analyzeMatch(matchId, playerId));
  } catch (err) {
    req.log.error({ err }, "Failed to analyze match");
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to analyze match" });
  }
});

// GET /api/players/:id/matches/recent?limit=10&showAnalyzed=false
router.get("/players/:id/matches/recent", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    if (isNaN(playerId)) { res.status(400).json({ error: "Invalid player ID" }); return; }
    const limit = Math.min(parseInt((req.query.limit as string) ?? "10", 10) || 10, 50);

    const result = await db.execute(sql`
      SELECT
        m.id,
        CASE WHEN winner_id = ${playerId} THEN loser_id ELSE winner_id END as "opponentId",
        p.name as "opponentName",
        winner_id = ${playerId} as won,
        m.played_at as "playedAt"
      FROM matches m
      JOIN players p ON (
        CASE WHEN m.winner_id = ${playerId} THEN m.loser_id ELSE m.winner_id END = p.id
      )
      WHERE winner_id = ${playerId} OR loser_id = ${playerId}
      ORDER BY m.played_at DESC
      LIMIT ${limit}
    `);

    res.json(result.rows);
  } catch (err) {
    req.log.error({ err }, "Failed to get recent matches");
    res.status(500).json({ error: "Failed to get recent matches" });
  }
});

// ── Overall / by-game-type / dart-profile / trends ──────────────────────────────
// These back four components (overall-stats.tsx, by-game-type.tsx,
// dart-analysis.tsx, trends.tsx) that were imported in account.tsx but never
// rendered — unlike the rest of this file, there was no pre-written service
// logic to wire up here; this is new logic built from the matches/
// practice_sessions tables to match what those components already expect.

// GET /api/players/:id/stats/overview?window=7days|30days|90days|all
router.get("/players/:id/stats/overview", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    if (isNaN(playerId)) { res.status(400).json({ error: "Invalid player ID" }); return; }
    const cutoff = getDateFilter(req.query.window as string);

    const compResult = await db.execute(sql`
      SELECT
        COUNT(*)::int AS matches,
        COALESCE(SUM(CASE WHEN winner_id = ${playerId} THEN 1 ELSE 0 END), 0)::int AS wins,
        COALESCE(SUM(CASE WHEN winner_id = ${playerId} THEN winner_darts ELSE loser_darts END), 0)::int AS total_darts,
        COALESCE(SUM(CASE WHEN winner_id = ${playerId} THEN winner_180s ELSE loser_180s END), 0)::int AS total_180s,
        COALESCE(SUM(CASE WHEN winner_id = ${playerId} THEN winner_checkout_hits ELSE loser_checkout_hits END), 0)::int AS checkout_hits,
        COALESCE(SUM(CASE WHEN winner_id = ${playerId} THEN winner_checkout_attempts ELSE loser_checkout_attempts END), 0)::int AS checkout_attempts
      FROM matches
      WHERE (winner_id = ${playerId} OR loser_id = ${playerId}) AND played_at >= ${cutoff}
    `);
    const comp: any = compResult.rows[0] ?? {};

    // practice_sessions holds both true solo-Practice sessions AND M501
    // tour-mode session logs (the only two things that ever write to this
    // table) — without excluding M501 rows here, the "practice" bucket
    // below silently absorbed M501 activity too, double-counting it against
    // whatever the M501-specific views already report. Same M501 exclusion
    // pattern used by getCategorySessions/categorizeGameType elsewhere.
    const pracResult = await db.execute(sql`
      WITH player_sessions AS (
        SELECT id AS session_id, created_at, game_type_key,
               p1_darts AS darts, p1_180s AS one_eighties, p1_checkout_hits AS checkout_hits
        FROM practice_sessions
        WHERE player1_id = ${playerId}
        UNION ALL
        SELECT id AS session_id, created_at, game_type_key,
               p2_darts AS darts, p2_180s AS one_eighties, p2_checkout_hits AS checkout_hits
        FROM practice_sessions
        WHERE player2_id = ${playerId}
      )
      SELECT
        COUNT(DISTINCT session_id)::int AS sessions,
        COALESCE(SUM(darts), 0)::int AS total_darts,
        COALESCE(SUM(one_eighties), 0)::int AS total_180s,
        COALESCE(SUM(checkout_hits), 0)::int AS checkout_hits
      FROM player_sessions
      WHERE created_at >= ${cutoff}
        AND game_type_key NOT ILIKE '%M501%' AND game_type_key NOT ILIKE '%MASTER%'
    `);
    const prac: any = pracResult.rows[0] ?? {};

    const matches = Number(comp.matches ?? 0);
    const wins = Number(comp.wins ?? 0);
    const totalDarts = Number(comp.total_darts ?? 0);
    const checkoutHits = Number(comp.checkout_hits ?? 0);
    const checkoutAttempts = Number(comp.checkout_attempts ?? 0);

    res.json({
      competitive: {
        matches,
        wins,
        losses: matches - wins,
        winRate: matches > 0 ? wins / matches : 0,
        totalDarts,
        total180s: Number(comp.total_180s ?? 0),
        checkoutHits,
        checkoutAttempts,
        checkoutRate: checkoutAttempts > 0 ? checkoutHits / checkoutAttempts : 0,
        avgDartsPerMatch: matches > 0 ? totalDarts / matches : 0,
      },
      practice: {
        sessions: Number(prac.sessions ?? 0),
        totalDarts: Number(prac.total_darts ?? 0),
        total180s: Number(prac.total_180s ?? 0),
        checkoutHits: Number(prac.checkout_hits ?? 0),
      },
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get stats overview");
    res.status(500).json({ error: "Failed to get stats overview" });
  }
});

// GET /api/players/:id/stats/by-game-type?window=7days|30days|90days|all
router.get("/players/:id/stats/by-game-type", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    if (isNaN(playerId)) { res.status(400).json({ error: "Invalid player ID" }); return; }
    const cutoff = getDateFilter(req.query.window as string);

    const result = await db.execute(sql`
      SELECT
        game_type AS "gameType",
        COUNT(*)::int AS matches,
        COALESCE(SUM(CASE WHEN winner_id = ${playerId} THEN 1 ELSE 0 END), 0)::int AS wins,
        COALESCE(SUM(CASE WHEN winner_id = ${playerId} THEN winner_darts ELSE loser_darts END), 0)::int AS "totalDarts",
        COALESCE(SUM(CASE WHEN winner_id = ${playerId} THEN winner_180s ELSE loser_180s END), 0)::int AS "total180s"
      FROM matches
      WHERE (winner_id = ${playerId} OR loser_id = ${playerId}) AND played_at >= ${cutoff}
      GROUP BY game_type
      ORDER BY matches DESC
    `);

    res.json(result.rows.map((r: any) => {
      const matches = Number(r.matches);
      const wins = Number(r.wins);
      return {
        gameType: r.gameType,
        matches,
        wins,
        losses: matches - wins,
        winRate: matches > 0 ? wins / matches : 0,
        totalDarts: Number(r.totalDarts ?? 0),
        total180s: Number(r.total180s ?? 0),
      };
    }));
  } catch (err) {
    req.log.error({ err }, "Failed to get by-game-type stats");
    res.status(500).json({ error: "Failed to get by-game-type stats" });
  }
});

// GET /api/players/:id/stats/game-type/:type/detail?window=7days|30days|90days|all
// :type is the raw game_type key (e.g. "x01", "cricket") as returned by
// by-game-type above — kept URL-safe rather than a display name with spaces.
router.get("/players/:id/stats/game-type/:type/detail", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    if (isNaN(playerId)) { res.status(400).json({ error: "Invalid player ID" }); return; }
    const gameType = req.params.type;
    const cutoff = getDateFilter(req.query.window as string);

    const result = await db.execute(sql`
      SELECT
        id,
        (winner_id = ${playerId}) AS won,
        CASE WHEN winner_id = ${playerId} THEN loser_name ELSE winner_name END AS opponent,
        CASE WHEN winner_id = ${playerId} THEN winner_darts ELSE loser_darts END AS "dartsUsed",
        played_at AS "playedAt"
      FROM matches
      WHERE (winner_id = ${playerId} OR loser_id = ${playerId})
        AND game_type = ${gameType}
        AND played_at >= ${cutoff}
      ORDER BY played_at DESC
      LIMIT 50
    `);

    res.json(result.rows);
  } catch (err) {
    req.log.error({ err }, "Failed to get game-type detail");
    res.status(500).json({ error: "Failed to get game-type detail" });
  }
});

// GET /api/players/:id/stats/dart-profile
// Which board segments this player throws at most, from logged practice
// session dart-by-dart data (session_data.dartLog) — the same source the
// practice-routine coach recommendations already read from.
router.get("/players/:id/stats/dart-profile", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    if (isNaN(playerId)) { res.status(400).json({ error: "Invalid player ID" }); return; }

    const result = await db.execute(sql`
      WITH darts AS (
        SELECT (dart->>'seg')::int AS seg
        FROM ${practiceSeats} ps,
             jsonb_array_elements(ps.session_data->'dartLog') AS t(dart)
        WHERE ps.player1_id = ${playerId} AND ps.session_data ? 'dartLog' AND NOT (dart ? 'typed')
      ),
      counted AS (
        SELECT seg, COUNT(*)::int AS hits
        FROM darts
        WHERE seg IS NOT NULL
        GROUP BY seg
      ),
      total AS (SELECT COALESCE(SUM(hits), 0)::int AS total FROM counted)
      SELECT
        seg AS target,
        hits,
        CASE WHEN (SELECT total FROM total) > 0
          THEN ROUND(hits::numeric / (SELECT total FROM total) * 100, 1)
          ELSE 0
        END AS frequency
      FROM counted
      ORDER BY hits DESC
    `);

    const all = result.rows.map((r: any) => ({
      target: Number(r.target),
      hits: Number(r.hits),
      frequency: Number(r.frequency),
    }));

    res.json({
      mostFrequentTargets: all.slice(0, 5),
      allTargetFrequencies: all,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get dart profile");
    res.status(500).json({ error: "Failed to get dart profile" });
  }
});

// GET /api/players/:id/stats/trends — win rate by month, last 6 months
router.get("/players/:id/stats/trends", async (req, res) => {
  try {
    const playerId = parseInt(req.params.id, 10);
    if (isNaN(playerId)) { res.status(400).json({ error: "Invalid player ID" }); return; }

    const result = await db.execute(sql`
      SELECT
        to_char(date_trunc('month', played_at), 'Mon YYYY') AS month,
        date_trunc('month', played_at) AS month_start,
        COUNT(*)::int AS matches,
        COALESCE(SUM(CASE WHEN winner_id = ${playerId} THEN 1 ELSE 0 END), 0)::int AS wins
      FROM matches
      WHERE (winner_id = ${playerId} OR loser_id = ${playerId})
        AND played_at >= NOW() - INTERVAL '6 months'
      GROUP BY date_trunc('month', played_at)
      ORDER BY month_start ASC
    `);

    res.json(result.rows.map((r: any) => {
      const matches = Number(r.matches);
      const wins = Number(r.wins);
      return {
        month: r.month,
        matches,
        wins,
        winRate: matches > 0 ? wins / matches : 0,
      };
    }));
  } catch (err) {
    req.log.error({ err }, "Failed to get trends");
    res.status(500).json({ error: "Failed to get trends" });
  }
});

export default router;
