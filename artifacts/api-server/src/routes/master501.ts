import { Router } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { z } from "zod/v4";
import { logger } from "../lib/logger";
import { checkM501Achievements } from "../lib/master501-achievements";
import { checkAndGrantTitles } from "../lib/titles";
import { matchSubmitRateLimit } from "../middleware/writeRateLimit";
import { FEATURES, isFeatureAvailable } from "../services/feature-flags-service";
import { cupTable, m501Shelf } from "../lib/m501-cup-db";

const router = Router();

import { M501_TIERS, M501_ROUNDS, M501_BOSSES, M501_MODIFIERS, getM501Config, isM501Modifier, m501Points, m501Pos, nextTierRound } from "../lib/m501-ladder";
export { M501_TIERS, M501_ROUNDS, M501_BOSSES, getM501Config };

const cupOn = (req: any) => isFeatureAvailable(FEATURES.M501_CUP, (req.session as any)?.isAdmin === true).catch(() => false);
const bossesOn = (req: any) => isFeatureAvailable(FEATURES.M501_BOSSES, (req.session as any)?.isAdmin === true).catch(() => false);

// GET /api/master501/config
router.get("/master501/config", async (req, res) => {
  res.json({ tiers: M501_TIERS, rounds: M501_ROUNDS, ...((await bossesOn(req)) ? { bosses: M501_BOSSES } : {}) });
});

// GET /api/master501/progress/:playerId
/** This week's Master 501 Cup table and last week's winner. 404 while the Cup is off for this viewer. */
router.get("/master501/cup", async (req, res): Promise<void> => {
  try {
    if (!(await cupOn(req))) { res.status(404).json({ error: "Not found" }); return; }
    res.json(await cupTable());
  } catch (err) { logger.error({ err }, "Master 501 Cup table failed"); res.status(500).json({ error: "Could not load the Cup" }); }
});

/** Profile shelf. Empty (not an error) while the Cup is off for this viewer. */
router.get("/players/:id/m501-shelf", async (req, res): Promise<void> => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || !(await cupOn(req))) { res.json({ shelf: null }); return; }
    res.json({ shelf: await m501Shelf(id) });
  } catch (err) { logger.error({ err }, "Master 501 shelf failed"); res.status(500).json({ error: "Could not load" }); }
});

router.get("/master501/progress/:playerId", async (req, res): Promise<void> => {
  try {
    const playerId = Number(req.params.playerId);
    const progResult = await db.execute(sql`
      SELECT current_tier, current_round FROM master501_progress WHERE player_id = ${playerId}
    `);
    const prog  = (progResult.rows as any[])[0] as any;
    const tier  = prog?.current_tier  ?? 1;
    const round = prog?.current_round ?? 1;

    const runsResult = await db.execute(sql`
      SELECT id, tier, round, dart_limit, legs_format, legs_won, legs_lost, result,
             started_at, completed_at
      FROM master501_runs
      WHERE player_id = ${playerId} AND result IS NOT NULL
      ORDER BY completed_at DESC LIMIT 20
    `);

    const bosses = await bossesOn(req);
    // Switched off with someone waiting at a boss: they carry on as if it weren't there.
    const shown = !bosses && round === 4 ? nextTierRound(tier, 4) : { tier, round };
    res.json({
      currentTier:  shown.tier,
      currentRound: shown.round,
      config:       getM501Config(shown.tier, shown.round),
      history:      runsResult.rows as any[],
      ...(bosses ? { bosses: M501_BOSSES } : {}),
      ...((await cupOn(req)) ? { cup: { modifiers: M501_MODIFIERS } } : {}),
    });
  } catch (err) {
    req.log.error({ err });
    res.status(500).json({ error: "Failed to load progress" });
  }
});

// GET /api/master501/leaderboard
router.get("/master501/leaderboard", async (_req, res): Promise<void> => {
  try {
    const result = await db.execute(sql`
      WITH run_stats AS (
        SELECT player_id,
               COUNT(*)                                    AS total_runs,
               COUNT(CASE WHEN result = 'win'  THEN 1 END) AS total_wins,
               COUNT(CASE WHEN result = 'loss' THEN 1 END) AS total_losses
        FROM master501_runs
        WHERE result IS NOT NULL
        GROUP BY player_id
      ),
      session_stats AS (
        SELECT player1_id,
               COALESCE(SUM(p1_180s),             0)::int                                                                 AS total_180s,
               COALESCE(SUM(p1_checkout_hits),    0)::int                                                                 AS co_hits,
               COALESCE(SUM(p1_checkout_attempts),0)::int                                                                 AS co_attempts,
               COALESCE(MAX(CASE WHEN p1_darts > 0 THEN (p1_score::float / p1_darts) * 3.0 END), 0)::numeric(6,2)        AS best_avg
        FROM practice_sessions
        WHERE session_data->>'mode' = 'master501'
        GROUP BY player1_id
      )
      SELECT
        p.id, p.name,
        COALESCE(m.current_tier,  1)::int AS tier,
        COALESCE(m.current_round, 1)::int AS round,
        COALESCE(rs.total_wins,   0)::int AS total_wins,
        COALESCE(rs.total_losses, 0)::int AS total_losses,
        COALESCE(rs.total_runs,   0)::int AS total_runs,
        COALESCE(ss.best_avg,     0)      AS best_avg,
        COALESCE(ss.total_180s,   0)      AS total_180s,
        COALESCE(ss.co_hits,      0)      AS co_hits,
        COALESCE(ss.co_attempts,  0)      AS co_attempts
      FROM players p
      LEFT JOIN master501_progress m ON m.player_id = p.id
      LEFT JOIN run_stats     rs     ON rs.player_id   = p.id
      LEFT JOIN session_stats ss     ON ss.player1_id  = p.id
      -- Master-501 is casual practice, not the ranked singles ladder — only
      -- players who've left the league (INACTIVE) should drop off it. A
      -- player eliminated from the singles ladder this season should still
      -- be able to play and appear here.
      WHERE p.status != 'INACTIVE'
      ORDER BY
        COALESCE(m.current_tier,  1) DESC,
        COALESCE(m.current_round, 1) DESC,
        COALESCE(rs.total_wins,   0) DESC,
        p.name
    `);
    res.json(result.rows as any[]);
  } catch (err) {
    logger.error({ err });
    res.status(500).json({ error: "Failed" });
  }
});

// GET /api/master501/achievement-definitions
router.get("/master501/achievement-definitions", async (_req, res): Promise<void> => {
  try {
    const result = await db.execute(sql`
      SELECT a.id, a.key, a.name, a.description, a.icon, a.rarity, a.hidden,
             a.criteria_type, a.criteria_value, a.priority,
             COUNT(pa.id)::int AS unlocked_count
      FROM achievements a
      LEFT JOIN player_achievements pa ON pa.achievement_id = a.id
      WHERE a.category = 'Master-501'
      GROUP BY a.id
      ORDER BY a.priority DESC, a.rarity DESC, a.name
    `);
    res.json(result.rows as any[]);
  } catch (err) {
    logger.error({ err });
    res.status(500).json({ error: "Failed" });
  }
});

// POST /api/master501/runs — start a run at the player's current tier/round, or at a
// specific tier/round if the player has already unlocked it (for replay).
//
// No login/session check here, deliberately — like /matches, /practice/sessions
// and the other shared-kiosk-friendly write routes, M-501 is meant to be
// playable by anyone selecting their own name from a shared device at the
// board, not gated behind an individual account login. That openness is why
// this (and the PATCH below) carry matchSubmitRateLimit — the same
// "unauthenticated write, so throttle scripted floods" reasoning already
// applied to match/doubles/Shift Wars submission.
router.post("/master501/runs", matchSubmitRateLimit, async (req, res): Promise<void> => {
  try {
    const { playerId, tier: reqTier, round: reqRound } = z.object({
      playerId: z.number().int().positive(),
      tier:     z.number().int().min(1).max(5).optional(),
      round:    z.number().int().min(1).max(4).optional(),
      modifiers: z.array(z.string()).max(3).optional(),
    }).parse(req.body);
    const bosses = await bossesOn(req);
    if (reqRound === 4 && !bosses) { res.status(400).json({ error: "Tier bosses aren't switched on" }); return; }

    await db.execute(sql`
      INSERT INTO master501_progress (player_id, current_tier, current_round)
      VALUES (${playerId}, 1, 1)
      ON CONFLICT (player_id) DO NOTHING
    `);

    const progResult = await db.execute(sql`
      SELECT current_tier, current_round FROM master501_progress WHERE player_id = ${playerId}
    `);
    const prog       = (progResult.rows as any[])[0] as any;
    const curTier    = prog?.current_tier  ?? 1;
    const curRound   = prog?.current_round ?? 1;

    // Resolve the tier/round to actually play
    let tier  = curTier;
    let round = curRound;
    if (round === 4 && !bosses) ({ tier, round } = nextTierRound(tier, 4));

    if (reqTier && reqRound) {
      // Allow replay only if the requested position is at or behind current progress
      const curPos = m501Pos(tier, round);
      const reqPos = m501Pos(reqTier, reqRound);
      if (reqPos <= curPos) {
        tier  = reqTier;
        round = reqRound;
      }
    }

    const base = getM501Config(tier, round)!;
    // Twists (behind m501_cup) apply to ladder rounds only, not bosses.
    const mods = (await cupOn(req)) && round <= 3 ? [...new Set((req.body?.modifiers ?? []).filter(isM501Modifier))] : [];
    const cfg = { ...base, ...(mods.includes("short") ? { dartLimit: base.dartLimit - 3 } : {}), modifiers: mods };

    const runResult = await db.execute(sql`
      INSERT INTO master501_runs (player_id, tier, round, dart_limit, legs_format, legs_won, legs_lost, modifiers)
      VALUES (${playerId}, ${tier}, ${round}, ${cfg.dartLimit}, ${cfg.legs}, 0, 0, ${JSON.stringify(mods)}::jsonb)
      RETURNING id
    `);
    const runRow = (runResult.rows as any[])[0] as any;

    res.json({ runId: runRow.id, tier, round, config: cfg });
  } catch (err) {
    req.log.error({ err });
    res.status(500).json({ error: "Failed to start run" });
  }
});

// PATCH /api/master501/runs/:runId — record final match result
router.patch("/master501/runs/:runId", matchSubmitRateLimit, async (req, res): Promise<void> => {
  try {
    const runId = Number(req.params.runId);
    const { result, legsWon, legsLost } = z.object({
      result:   z.enum(["win", "loss"]),
      legsWon:  z.number().int().min(0),
      legsLost: z.number().int().min(0),
    }).parse(req.body);

    const runResult = await db.execute(sql`
      SELECT player_id, tier, round, modifiers FROM master501_runs WHERE id = ${runId}
    `);
    const run = (runResult.rows as any[])[0] as any;
    if (!run) { res.status(404).json({ error: "Run not found" }); return; }

    const legsFormatVal = getM501Config(run.tier as number, run.round as number)?.legs ?? 5;

    // Guarded on result IS NULL so this UPDATE only ever "wins" once for a
    // given run — a retried or double-submitted PATCH (flaky network, a
    // double-tap on a shared kiosk device) would otherwise re-log a second
    // practice_sessions row below and re-run the coin/achievement/challenge
    // awards further down, double-counting all of it. rowCount tells us
    // whether THIS call was the one that actually recorded the result.
    const updateResult = await db.execute(sql`
      UPDATE master501_runs
      SET legs_won = ${legsWon}, legs_lost = ${legsLost},
          result = ${result}, completed_at = NOW(),
          points = ${result === "win" && (await cupOn(req)) ? m501Points(Number(run.tier), Number(run.round), Array.isArray(run.modifiers) ? run.modifiers : []) : null}
      WHERE id = ${runId} AND result IS NULL
    `);
    if ((updateResult.rowCount ?? 0) === 0) {
      res.status(409).json({ error: "This run's result has already been recorded" });
      return;
    }

    // Also log a practice_sessions row for this run — this was silently
    // missing before (a real gap a user report named directly: "you were
    // also supposed to log practice matches m-501"). Three other places in
    // this codebase already assume M-501 completions land here:
    // master501.ts's own leaderboard query above (session_stats CTE reads
    // practice_sessions WHERE session_data->>'mode' = 'master501'),
    // master501-achievements.ts's own mode filter, and practice.ts's
    // "sessions by source (practice / tour / master501)" breakdown — none
    // of which ever had a row to find, since this PATCH only ever touched
    // master501_runs. Only real, already-verified values go in: legsWon/
    // legsLost/result/tier/round are exactly what this handler already
    // received and persisted above. Per-dart stats (p1_darts, p1_score,
    // 180s, checkout hits) aren't tracked at this level — the M-501 client
    // never submits them — so those columns stay their existing NULL/0
    // defaults rather than inventing numbers, honoring the same fact
    // firewall the broadcast story engine applies elsewhere. This also
    // makes the run count toward story-engine.ts's own PRACTICE_ACTIVITY
    // detector, which sources its sessionCount from this same table.
    await db.execute(sql`
      INSERT INTO practice_sessions
        (player1_id, game_type_key, game_type_name, winner_idx, detail, session_data)
      VALUES
        (${run.player_id}, 'master501', 'Master-501',
         ${result === "win" ? 0 : null},
         ${`Tier ${run.tier} · Round ${run.round} (${legsWon}-${legsLost})`},
         ${sql`${JSON.stringify({ mode: "master501", tier: run.tier, round: run.round, result, legsWon, legsLost })}::jsonb`})
    `);

    let nextTier  = run.tier  as number;
    let nextRound = run.round as number;

    if (result === "win") {
      const n = nextTierRound(run.tier, run.round, await bossesOn(req));
      nextTier  = n.tier;
      nextRound = n.round;

      // Only advance progress if winning this run would actually move it forward.
      // Replay wins (at a tier/round already behind current progress) are counted
      // in stats and achievements but must never regress the progress pointer.
      const curProgResult = await db.execute(sql`
        SELECT current_tier, current_round FROM master501_progress WHERE player_id = ${run.player_id}
      `);
      const curProg  = (curProgResult.rows as any[])[0] as any;
      const curTier  = curProg?.current_tier  ?? 1;
      const curRound = curProg?.current_round ?? 1;
      const curPos   = m501Pos(curTier, curRound);
      const nextPos  = m501Pos(nextTier, nextRound);

      if (nextPos > curPos) {
        await db.execute(sql`
          UPDATE master501_progress
          SET current_tier = ${nextTier}, current_round = ${nextRound}, updated_at = NOW()
          WHERE player_id = ${run.player_id}
        `);
      } else {
        // Replay win: return the player's actual current position instead of the
        // next-step from the replayed round (so the UI can show their real progress).
        nextTier  = curTier;
        nextRound = curRound;
      }
    }

    void (async () => {
      // Each await below used to run unguarded — any throw inside either
      // check (DB hiccup, bad data) would become an unhandled promise
      // rejection with no .catch() anywhere in the chain, which crashes the
      // whole Node process under default behavior (Node >=15), taking down
      // the server for every connected player well after this match had
      // already committed and responded successfully. Isolated in its own
      // try/catch, matching the coin/challenge block below.
      try {
        await checkM501Achievements(Number(run.player_id), {
          tier:        Number(run.tier),
          round:       Number(run.round),
          result,
          legsWon,
          legsLost,
          legsFormat:  legsFormatVal,
        });
        await checkAndGrantTitles(Number(run.player_id));
      } catch (err) {
        console.error("M-501 achievement/title award error:", err);
      }

      // Award coins on M-501 completion (10 coins per win) + update challenges
      try {
        const { addCoinsToPlayer } = await import("../services/card-shop-service");
        const { challengeManager } = await import("../services/challenge-manager");
        
        if (result === "win") {
          await addCoinsToPlayer(Number(run.player_id), 10, "match_win", "Master 501 win");
        }
        
        // Update challenges for this M-501 match/round
        await challengeManager.updateProgressFromGameResult(Number(run.player_id), {
          gameMode: "M501",
          won: result === "win",
        });
      } catch (err) {
        console.error("M-501 coin/challenge award error:", err);
      }
    })();

    res.json({
      result,
      points: result === "win" && (await cupOn(req)) ? m501Points(Number(run.tier), Number(run.round), Array.isArray(run.modifiers) ? run.modifiers : []) : null,
      nextTier,
      nextRound,
      nextConfig: getM501Config(nextTier, nextRound),
      maxed: result === "win" && Number(run.tier) === 5 && (Number(run.round) === 4 || (Number(run.round) === 3 && !(await bossesOn(req)))),
    });
  } catch (err) {
    req.log.error({ err });
    res.status(500).json({ error: "Failed to record result" });
  }
});

export default router;
