/** Dice Darts records and the daily challenge. Behind the "dice_darts" switch (admins first). */
import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { FEATURES, isFeatureAvailable } from "../services/feature-flags-service";
import { dailyBoard, dailyRolls, dailyStreak, dayBefore, diceRecords, londonDay } from "../lib/dice-records";
import { loadDiceGames } from "../lib/dice-records-db";

const router: IRouter = Router();
const gate = async (req: Request, res: Response, next: NextFunction) => {
  if (await isFeatureAvailable(FEATURES.DICE_DARTS, (req.session as { isAdmin?: boolean } | undefined)?.isAdmin === true).catch(() => false)) next();
  else res.status(404).json({ error: "Not found" });
};

router.get("/dice-darts/records", gate, async (req, res) => {
  try {
    const known = new Set((await db.execute(sql`SELECT id FROM players`)).rows.map(r => Number((r as { id: number }).id)));
    res.set("Cache-Control", "no-store");
    res.json(diceRecords(await loadDiceGames(db as never), known));
  } catch (err) { req.log.error({ err }, "Dice Darts records failed"); res.status(500).json({ error: "Couldn't load the records" }); }
});

router.get("/dice-darts/daily", gate, async (req, res) => {
  try {
    const now = new Date(), today = londonDay(now), yesterday = dayBefore(today), me = Number(req.query.playerId) || null;
    const games = (await loadDiceGames(db as never, new Date(now.getTime() - 62 * 86400000))).filter(g => g.dice.daily);
    res.set("Cache-Control", "no-store");
    res.json({ day: today, rolls: dailyRolls(today), board: dailyBoard(games, today), yesterday: dailyBoard(games, yesterday)[0] ?? null, streak: me ? dailyStreak(games, me, today) : 0 });
  } catch (err) { req.log.error({ err }, "Dice Darts daily failed"); res.status(500).json({ error: "Couldn't load today's challenge" }); }
});

export default router;
