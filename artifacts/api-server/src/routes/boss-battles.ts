/**
 * Boss Battle Mode routes.
 *
 * Pure arcade progress tracking — which bosses a player has beaten, attempts
 * and best time per boss, and a friends leaderboard. Never touches
 * matches/Elo/stats; fights played here aren't submitted anywhere else.
 *
 * - GET  /api/boss-battles/progress/:playerId - defeated boss IDs + per-boss stats
 * - POST /api/boss-battles/attempt            - record one fight's outcome (win or lose)
 * - GET  /api/boss-battles/leaderboard        - friends' ladder progress + fastest times
 *
 * Hardening note: this used to be a single POST /complete that trusted
 * whatever { playerId, bossId } the client sent, with no proof a match was
 * actually played or that the ladder was cleared in order — a defeat could
 * be spoofed by calling the endpoint directly. /attempt now checks bossId
 * against a real allowlist and, for a win, that the previous boss on the
 * ladder is already beaten.
 */

import { Router, Request, Response } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { paramStr } from "../lib/http";
import { bossBattleRateLimit } from "../middleware/writeRateLimit";
import { checkBossBattleAchievements } from "../lib/boss-battle-achievements";
import { isRecentDuplicateSubmit } from "../lib/recentSubmitGuard";
import { BOSS_ROSTER, TOTAL_BOSSES, rosterByOrder } from "../shared/darts-rules/boss-roster";
import { afterBossWin, currentNemesis } from "../lib/boss-rewards-db";
import { FEATURES, isFeatureAvailable } from "../services/feature-flags-service";
import { WORLDS } from "../shared/darts-rules/boss-roster";

const router = Router();

// The roster (ids, order, mastery times) is shared with the app: shared/darts-rules/boss-roster.ts.
const BOSS_ORDER: Record<string, number> = Object.fromEntries(BOSS_ROSTER.map(b => [b.id, b.order]));
const MASTERY_SECONDS: Record<string, number> = Object.fromEntries(BOSS_ROSTER.map(b => [b.id, b.masterySeconds]));
const bossIdForOrder = (order: number) => rosterByOrder(order)?.id;

/** Clamp an untrusted client-reported fight duration to something sane, or
 *  null if it's missing/garbage — a bad timer value should never fail the
 *  whole request, it just means no time gets recorded for this attempt. */
function sanitizeSeconds(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 3600) return null;
  return Math.round(n);
}

router.get("/boss-battles/progress/:playerId", async (req: Request, res: Response) => {
  try {
    const playerId = parseInt(paramStr(req.params.playerId), 10);
    if (!Number.isFinite(playerId)) {
      res.status(400).json({ error: "Invalid playerId" });
      return;
    }
    const [progressRows, statsRows] = await Promise.all([
      db.execute(sql`SELECT boss_id FROM boss_battle_progress WHERE player_id = ${playerId}`),
      db.execute(sql`SELECT boss_id, attempts, wins, best_seconds, clean_sweep, highest_ascension FROM boss_battle_stats WHERE player_id = ${playerId}`),
    ]);
    const stats: Record<string, { attempts: number; wins: number; bestSeconds: number | null; cleanSweep: boolean; highestAscension: number }> = {};
    for (const r of statsRows.rows as any[]) {
      stats[r.boss_id as string] = {
        attempts: Number(r.attempts),
        wins: Number(r.wins),
        bestSeconds: r.best_seconds === null ? null : Number(r.best_seconds),
        cleanSweep: r.clean_sweep === true,
        highestAscension: Number(r.highest_ascension ?? 0),
      };
    }
    res.json({ defeated: progressRows.rows.map((r: any) => r.boss_id as string), stats });
  } catch (err) {
    (req as any).log?.error({ err }, "Failed to load boss battle progress");
    res.status(500).json({ error: "Failed to load boss battle progress" });
  }
});

router.post("/boss-battles/attempt", bossBattleRateLimit, async (req: Request, res: Response) => {
  try {
    const { playerId, bossId, won, elapsedSeconds, cleanSweep, ascension } = req.body ?? {};
    const pid = parseInt(playerId, 10);
    if (!Number.isFinite(pid) || typeof bossId !== "string" || !(bossId in BOSS_ORDER)) {
      res.status(400).json({ error: "A valid playerId and bossId are required" });
      return;
    }

    // No login/session check here, on purpose — boss-battle.tsx dropped its
    // login requirement so anyone can pick a name from the roster and play,
    // same as Master-501/Practice/Tour/Matches. bossBattleRateLimit is the
    // established guard for this class of route (unauthenticated write,
    // throttle scripted floods) rather than an ownership check that would
    // reintroduce a login requirement the app deliberately doesn't want.
    const order = BOSS_ORDER[bossId];
    const didWin = won === true;
    const didCleanSweep = didWin && cleanSweep === true;
    const ascensionLevel = Math.max(0, Math.min(2, Math.round(Number(ascension) || 0)));

    // Same reasoning as board-curse.ts's /record route: this body has no
    // per-attempt nonce or timing data to hash for real idempotency, so a
    // retried/double-tapped submit is indistinguishable from a second real
    // fight by content alone. Treat the exact same outcome arriving again
    // within a few seconds as a duplicate (see recentSubmitGuard.ts).
    if (isRecentDuplicateSubmit(`boss-battle-attempt:${pid}:${bossId}:${ascensionLevel}:${didWin}`)) {
      res.json({ success: true });
      return;
    }

    const [player] = (await db.execute(sql`SELECT id, name FROM players WHERE id = ${pid}`)).rows as any[];
    if (!player) {
      res.status(400).json({ error: "Player not found" });
      return;
    }

    // Server-side unlock check — mirrors the client's isUnlocked logic, but
    // this is the copy that actually matters: a win can't be recorded for
    // any boss past order 1 unless the previous one is already beaten.
    if (didWin && order > 1) {
      const prevBossId = bossIdForOrder(order - 1);
      // The previous boss beaten, or this one already beaten (the ladder grew from 6 to 20 bosses,
      // so an old clear behind a new boss stays playable).
      const [prevDefeat] = (await db.execute(sql`
        SELECT 1 FROM boss_battle_progress WHERE player_id = ${pid} AND boss_id IN (${prevBossId ?? ""}, ${bossId}) LIMIT 1
      `)).rows as any[];
      if (!prevDefeat) {
        res.status(400).json({ error: "Beat the previous boss on the ladder first" });
        return;
      }
    }

    if (ascensionLevel > 0) {
      const current = (await db.execute(sql`SELECT 1 FROM boss_battle_progress WHERE player_id=${pid} AND boss_id=${bossId} LIMIT 1`)).rows[0];
      if (!current) { res.status(400).json({ error: "Defeat this boss before attempting Ascension" }); return; }
      if (ascensionLevel === 2) {
        const mastery = (await db.execute(sql`SELECT clean_sweep,best_seconds FROM boss_battle_stats WHERE player_id=${pid} AND boss_id=${bossId}`)).rows[0] as any;
        if (!mastery?.clean_sweep || mastery.best_seconds == null || Number(mastery.best_seconds) > MASTERY_SECONDS[bossId]) {
          res.status(400).json({ error: "Earn all three mastery medals before Ascension II" }); return;
        }
      }
    }

    const bestSeconds = didWin ? sanitizeSeconds(elapsedSeconds) : null;
    const nemesisBefore = didWin ? await currentNemesis(pid).catch(() => null) : null;
    const [previousProgress, previousStats] = await Promise.all([
      db.execute(sql`SELECT 1 FROM boss_battle_progress WHERE player_id=${pid} AND boss_id=${bossId} LIMIT 1`),
      db.execute(sql`SELECT best_seconds,clean_sweep,highest_ascension FROM boss_battle_stats WHERE player_id=${pid} AND boss_id=${bossId} LIMIT 1`),
    ]);
    const firstDefeat = didWin && previousProgress.rows.length === 0;
    const previousBest = (previousStats.rows[0] as any)?.best_seconds;
    const newBest = bestSeconds !== null && (previousBest === null || previousBest === undefined || bestSeconds < Number(previousBest));
    const firstCleanSweep = didCleanSweep && (previousStats.rows[0] as any)?.clean_sweep !== true;
    const firstSpeedMastery = bestSeconds !== null && bestSeconds <= MASTERY_SECONDS[bossId]
      && (previousBest == null || Number(previousBest) > MASTERY_SECONDS[bossId]);
    const newAscension = didWin && ascensionLevel > Number((previousStats.rows[0] as any)?.highest_ascension ?? 0);
    const milestoneKind = firstDefeat ? (order === TOTAL_BOSSES ? "boss_ladder_clear" : "boss_defeat")
      : newAscension ? "boss_ascension" : firstCleanSweep || firstSpeedMastery ? "boss_mastery" : newBest ? "boss_personal_best" : null;
    const milestoneLabel = milestoneKind === "boss_ladder_clear"
      ? `${player.name} cleared the full Boss Battle ladder`
      : milestoneKind === "boss_defeat"
        ? `${player.name} defeated boss ${order} of ${TOTAL_BOSSES}`
        : milestoneKind === "boss_personal_best"
          ? `${player.name} set a new best time against boss ${order}`
        : milestoneKind === "boss_mastery"
            ? `${player.name} earned a new mastery medal against boss ${order}`
          : milestoneKind === "boss_ascension"
            ? `${player.name} cleared Ascension ${ascensionLevel} against boss ${order}`
          : null;

    // Both statements below are individually safe via ON CONFLICT, but they
    // used to run as two separate round-trips — a crash or lost connection
    // between them could leave a win's stats incremented without the
    // corresponding ladder unlock recorded (or vice versa). One transaction
    // makes them succeed or fail together.
    await db.transaction(async (tx) => {
      await tx.execute(sql`
        INSERT INTO boss_battle_stats (player_id, boss_id, attempts, wins, best_seconds, clean_sweep, highest_ascension)
        VALUES (${pid}, ${bossId}, 1, ${didWin ? 1 : 0}, ${bestSeconds}, ${didCleanSweep}, ${didWin ? ascensionLevel : 0})
        ON CONFLICT (player_id, boss_id) DO UPDATE SET
          attempts     = boss_battle_stats.attempts + 1,
          wins         = boss_battle_stats.wins + ${didWin ? 1 : 0},
          clean_sweep  = boss_battle_stats.clean_sweep OR ${didCleanSweep},
          highest_ascension = GREATEST(boss_battle_stats.highest_ascension, ${didWin ? ascensionLevel : 0}),
          best_seconds = CASE
            WHEN ${bestSeconds}::int IS NULL THEN boss_battle_stats.best_seconds
            WHEN boss_battle_stats.best_seconds IS NULL THEN ${bestSeconds}
            WHEN ${bestSeconds}::int < boss_battle_stats.best_seconds THEN ${bestSeconds}
            ELSE boss_battle_stats.best_seconds
          END
      `);

      if (didWin) {
        await tx.execute(sql`
          INSERT INTO boss_battle_progress (player_id, boss_id)
          VALUES (${pid}, ${bossId})
          ON CONFLICT (player_id, boss_id) DO NOTHING
        `);
      }
      await tx.execute(sql`
        INSERT INTO arcade_runs (player_id,mode,game_type,format,boss_id,opponent_label,outcome,elapsed_seconds,milestone_kind,milestone_label,metadata)
        VALUES (${pid},'boss_battle',NULL,'solo',${bossId},${ascensionLevel ? `Boss ${order} · Ascension ${ascensionLevel}` : `Boss ${order}`},${didWin ? "win" : "loss"},${bestSeconds},${milestoneKind},${milestoneLabel},${JSON.stringify({ cleanSweep: didCleanSweep, ascension: ascensionLevel })}::jsonb)
      `);
    });

    // .catch() required — a bare `void` call with no handler becomes an
    // unhandled promise rejection if checkBossBattleAchievements ever throws,
    // crashing the whole Node process (Node >=15 default behavior) after this
    // attempt has already committed and responded successfully.
    const achievements = await checkBossBattleAchievements(pid);
    const rewards = didWin ? await afterBossWin(pid, player.name, bossId, firstDefeat, nemesisBefore) : {};
    res.json({ success: true, saved: true, achievements, ...rewards });
  } catch (err) {
    (req as any).log?.error({ err }, "Failed to record boss battle attempt");
    res.status(500).json({ error: "Failed to record boss battle attempt" });
  }
});

router.post("/boss-battles/rush", bossBattleRateLimit, async (req: Request, res: Response) => {
  try {
    const pid = parseInt(req.body?.playerId, 10);
    const wins = Math.max(0, Math.min(TOTAL_BOSSES, Math.round(Number(req.body?.wins) || 0)));
    const rawElapsed = Number(req.body?.elapsedSeconds);
    const elapsedSeconds = Number.isFinite(rawElapsed) && rawElapsed > 0 && rawElapsed <= 21600 ? Math.round(rawElapsed) : null;
    const cleared = req.body?.cleared === true && wins === TOTAL_BOSSES;
    if (!Number.isFinite(pid) || elapsedSeconds === null) {
      res.status(400).json({ error: "A valid playerId and elapsedSeconds are required" });
      return;
    }
    const [player, progress] = await Promise.all([
      db.execute(sql`SELECT name FROM players WHERE id=${pid}`),
      db.execute(sql`SELECT COUNT(*)::int count FROM boss_battle_progress WHERE player_id=${pid}`),
    ]);
    if (!player.rows[0] || Number((progress.rows[0] as any)?.count ?? 0) < TOTAL_BOSSES) {
      res.status(400).json({ error: "Clear the ladder before entering Boss Rush" });
      return;
    }
    const previousClear = cleared ? await db.execute(sql`SELECT 1 FROM arcade_runs WHERE player_id=${pid} AND mode='boss_rush' AND outcome='win' LIMIT 1`) : null;
    const firstClear = cleared && previousClear?.rows.length === 0;
    await db.execute(sql`
      INSERT INTO arcade_runs (player_id,mode,format,opponent_label,outcome,elapsed_seconds,streak,milestone_kind,milestone_label)
      VALUES (${pid},'boss_rush','solo','Full Boss Ladder',${cleared ? "win" : "loss"},${elapsedSeconds},${wins},${firstClear ? "boss_rush_clear" : null},${firstClear ? `${String((player.rows[0] as any).name)} cleared Boss Rush` : null})
    `);
    res.json({ success: true, saved: true, firstClear });
  } catch (err) {
    (req as any).log?.error({ err }, "Failed to save Boss Rush");
    res.status(500).json({ error: "Failed to save Boss Rush" });
  }
});

/** Profile Trophies shelf (Boss Battle part 4, behind boss_extras): bestiary, Ascension medals, Boss Rush best. Empty while off. */
router.get("/players/:id/boss-shelf", async (req: Request, res: Response) => {
  try {
    const pid = parseInt(paramStr(req.params.id), 10);
    const on = await isFeatureAvailable(FEATURES.BOSS_EXTRAS, (req.session as any)?.isAdmin === true).catch(() => false);
    if (!Number.isFinite(pid) || !on) { res.json({ shelf: null }); return; }
    const [prog, stats, rush] = await Promise.all([
      db.execute(sql`SELECT boss_id FROM boss_battle_progress WHERE player_id = ${pid}`),
      db.execute(sql`SELECT COUNT(*) FILTER (WHERE highest_ascension >= 1)::int a1, COUNT(*) FILTER (WHERE highest_ascension >= 2)::int a2 FROM boss_battle_stats WHERE player_id = ${pid}`),
      db.execute(sql`SELECT MIN(elapsed_seconds) FILTER (WHERE outcome = 'win')::int best, MAX(streak)::int most FROM arcade_runs WHERE player_id = ${pid} AND mode = 'boss_rush'`),
    ]);
    const beaten = new Set((prog.rows as any[]).map(r => String(r.boss_id)).filter(id => id in BOSS_ORDER));
    const worlds = WORLDS.filter(w => BOSS_ROSTER.filter(b => b.world === w.id).every(b => beaten.has(b.id))).map(w => w.name);
    const st = stats.rows[0] as any ?? {}, ru = rush.rows[0] as any ?? {};
    res.json({ shelf: beaten.size ? {
      beaten: beaten.size, total: TOTAL_BOSSES, worlds,
      ascension: { one: Number(st.a1 ?? 0), two: Number(st.a2 ?? 0) },
      rush: { bestSeconds: ru.best == null ? null : Number(ru.best), mostBosses: ru.most == null ? 0 : Number(ru.most) },
    } : null });
  } catch (err) {
    (req as any).log?.error({ err }, "Failed to load boss shelf");
    res.status(500).json({ error: "Failed to load boss shelf" });
  }
});

router.get("/boss-battles/leaderboard", async (req: Request, res: Response) => {
  try {
    const progressRows = (await db.execute(sql`
      SELECT bp.player_id, p.name AS player_name, bp.boss_id, bp.defeated_at
      FROM boss_battle_progress bp
      JOIN players p ON p.id = bp.player_id
      ORDER BY bp.defeated_at ASC
    `)).rows as any[];

    const byPlayer = new Map<number, { playerId: number; playerName: string; bossesDefeated: number; lastDefeatAt: string }>();
    for (const r of progressRows) {
      const existing = byPlayer.get(r.player_id);
      if (existing) {
        existing.bossesDefeated += 1;
        existing.lastDefeatAt = r.defeated_at;
      } else {
        byPlayer.set(r.player_id, { playerId: r.player_id, playerName: r.player_name, bossesDefeated: 1, lastDefeatAt: r.defeated_at });
      }
    }
    const players = Array.from(byPlayer.values())
      .map(p => ({ ...p, fullClear: p.bossesDefeated >= TOTAL_BOSSES }))
      .sort((a, b) => b.bossesDefeated - a.bossesDefeated || new Date(a.lastDefeatAt).getTime() - new Date(b.lastDefeatAt).getTime());

    const statsRows = (await db.execute(sql`
      SELECT bs.boss_id, p.name AS player_name, bs.best_seconds
      FROM boss_battle_stats bs
      JOIN players p ON p.id = bs.player_id
      WHERE bs.best_seconds IS NOT NULL
      ORDER BY bs.best_seconds ASC
    `)).rows as any[];
    const fastestPerBoss: Record<string, { playerName: string; seconds: number }> = {};
    for (const r of statsRows) {
      if (!fastestPerBoss[r.boss_id]) {
        fastestPerBoss[r.boss_id] = { playerName: r.player_name, seconds: Number(r.best_seconds) };
      }
    }

    res.json({ totalBosses: TOTAL_BOSSES, players, fastestPerBoss });
  } catch (err) {
    (req as any).log?.error({ err }, "Failed to load boss battle leaderboard");
    res.status(500).json({ error: "Failed to load boss battle leaderboard" });
  }
});

export default router;
