/**
 * The game log: every mode sends its finished game here, and the profile's Modes tab reads it back.
 * No login needed to save, like Practice (the shared work tablet); rate limited, and a repeat of the same game is ignored.
 */
import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@workspace/db";
import { matchSubmitRateLimit } from "../middleware/writeRateLimit";
import { playedAtOf } from "../lib/played-at";
import { LOG_SOURCES, logView, modeTotals } from "../lib/game-log";
import { logById, playerModes, save } from "../lib/game-log-db";

const router: IRouter = Router();
const int = (max: number) => z.number().int().min(0).max(max);
const Body = z.object({
  ref: z.string().min(4).max(140), source: z.enum(LOG_SOURCES), gameTypeKey: z.string().max(80).nullish(), gameTypeName: z.string().min(1).max(140),
  seats: z.array(z.object({ id: z.number().int().positive().nullable(), name: z.string().min(1).max(120), side: int(15).optional() })).min(1).max(16),
  winner: int(15).nullable(), detail: z.string().max(300).nullish(), durationSeconds: int(4 * 3600).nullish(), playedAt: z.number().int().positive().optional(),
  stats: z.array(z.object({ darts: int(20000), score: int(1000000).nullable(), s180: int(2000), coHits: int(2000), coAttempts: int(10000) }).nullable()).max(16).nullish(),
  data: z.record(z.string(), z.unknown()).default({}),
});
const MAX_DATA = 600_000;

router.post("/game-log", matchSubmitRateLimit, async (req, res): Promise<void> => {
  const p = Body.safeParse(req.body);
  if (!p.success || JSON.stringify(p.data.data).length > MAX_DATA) { req.log.warn({ issues: p.success ? "too big" : p.error.issues.slice(0, 5) }, "Game log refused"); res.status(400).json({ error: "That game doesn't look right" }); return; }
  try {
    const b = p.data;
    const ids = b.seats.flatMap(s => (s.id ? [s.id] : []));
    if (!ids.length) { res.json({ saved: false }); return; } // nobody in the league played it
    const real = new Set((await db.execute(sql`SELECT id FROM players WHERE id IN (${sql.join(ids.map(i => sql`${i}`), sql`, `)})`)).rows.map(r => Number((r as { id: number }).id)));
    const seats = b.seats.map(s => ({ ...s, id: s.id && real.has(s.id) ? s.id : null }));
    if (seats.every(s => s.id === null)) { res.json({ saved: false }); return; }
    const saved = await save({ ref: b.ref, source: b.source, key: b.gameTypeKey ?? null, name: b.gameTypeName, seats, winner: b.winner, detail: b.detail ?? null, seconds: b.durationSeconds ?? null, stats: b.stats ?? null, data: b.data, at: playedAtOf(b.playedAt) });
    res.json({ saved });
  } catch (err) { req.log.error({ err }, "Game log save failed"); res.status(500).json({ error: "Couldn't save the game" }); }
});

const PAGE = 25;
router.get("/players/:id/modes", async (req, res): Promise<void> => {
  const id = Number(req.params.id), from = Math.max(0, Number(req.query.from) || 0), source = typeof req.query.source === "string" ? req.query.source : null;
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: "Invalid player id" }); return; }
  try {
    const all = await playerModes(id), list = source ? all.filter(g => g.source === source) : all;
    res.set("Cache-Control", "no-cache");
    res.json({ modes: modeTotals(all), games: list.slice(from, from + PAGE), more: list.length > from + PAGE });
  } catch (err) { req.log.error({ err }, "Failed to load a player's modes"); res.status(500).json({ error: "Couldn't load their games" }); }
});

router.get("/game-log/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: "Invalid game" }); return; }
  try { const r = await logById(id); if (!r) { res.status(404).json({ error: "Game not found" }); return; } res.json(logView(r)); }
  catch (err) { req.log.error({ err }, "Failed to load a logged game"); res.status(500).json({ error: "Couldn't load that game" }); }
});
export default router;
