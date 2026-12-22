/**
 * POST /shadow-darts: a finished game's darts for each human who played it, for their Shadow
 * (Graeme, 21 Dec 2026: every game that uses the scorer counts, like two-player Practice).
 * No login needed (the shared work tablet), like Practice saves; rate limited, and the same game
 * (ref) is only ever saved once per player. Bots are never sent. Admin can remove a game.
 */
import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@workspace/db";
import { matchSubmitRateLimit } from "../middleware/writeRateLimit";
import { ensureShadowGameDarts } from "../lib/shadow-practice-rows";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const SOURCES = ["tournament", "online", "career", "boss_battle", "board_curse", "mirror_season", "shadow_doubles", "gauntlet", "team"] as const;
const Dart = z.object({ seg: z.number().int().min(0).max(50), mult: z.number().int().min(0).max(3), val: z.number().int().min(0).max(60) }).passthrough();
const Body = z.object({
  source: z.enum(SOURCES),
  ref: z.string().min(4).max(120),
  gameTypeKey: z.string().max(80).nullish(), gameTypeName: z.string().max(120).nullish(),
  players: z.array(z.object({
    playerId: z.number().int().positive(),
    darts: z.number().int().min(0).max(5000), score: z.number().int().min(0).max(200000),
    s180: z.number().int().min(0).max(500).default(0), checkoutHits: z.number().int().min(0).max(500).default(0), checkoutAttempts: z.number().int().min(0).max(2000).default(0),
    dartLog: z.array(Dart).max(5000),
  })).min(1).max(12), // team games: up to 3v3 (and uneven sides)
});

let ready: Promise<void> | null = null;
router.post("/shadow-darts", matchSubmitRateLimit, async (req, res): Promise<void> => {
  const b = Body.safeParse(req.body);
  if (!b.success) { res.status(400).json({ error: "Those darts don't look right" }); return; }
  try {
    ready ??= ensureShadowGameDarts().catch(e => { ready = null; throw e; });
    await ready;
    let saved = 0;
    for (const p of b.data.players) {
      if (!p.dartLog.length) continue;
      // Real players only: the id must be a player in the league (bots aren't players).
      const ok = (await db.execute(sql`SELECT 1 FROM players WHERE id = ${p.playerId}`)).rows.length > 0;
      if (!ok) continue;
      const r = await db.execute(sql`INSERT INTO shadow_game_darts (source, ref, player_id, game_type_key, game_type_name, darts, score, s180, checkout_hits, checkout_attempts, dart_log)
        VALUES (${b.data.source}, ${b.data.ref}, ${p.playerId}, ${b.data.gameTypeKey ?? null}, ${b.data.gameTypeName ?? null}, ${p.darts}, ${p.score}, ${p.s180}, ${p.checkoutHits}, ${p.checkoutAttempts}, ${JSON.stringify(p.dartLog)}::jsonb)
        ON CONFLICT (ref, player_id) DO NOTHING RETURNING id`);
      saved += r.rows.length;
    }
    res.json({ saved });
  } catch (e) {
    logger.error({ err: e }, "shadow-darts save failed");
    res.status(500).json({ error: "Couldn't save the darts" });
  }
});

export default router;
