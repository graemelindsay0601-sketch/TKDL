import { Router } from "express";
import { buildRecordsBoard } from "../lib/records-board";
import { recentRecords } from "../lib/league-records-db";
import { matchOfTheWeek } from "../lib/match-of-the-week-db";
import { isFeatureAvailable, FEATURES } from "../services/feature-flags-service";

const router = Router();
router.get("/league-records/recent", async (_req, res): Promise<void> => { res.json(await recentRecords(7)); });

/** Last week's most dramatic singles match (behind the match_of_the_week switch). */
router.get("/match-of-the-week", async (req, res): Promise<void> => {
  try {
    if (!(await isFeatureAvailable(FEATURES.MATCH_OF_THE_WEEK, (req.session as any)?.isAdmin === true))) { res.status(404).json({ error: "Not available" }); return; }
    res.set("Cache-Control", "no-store"); res.json(await matchOfTheWeek());
  } catch (err) { req.log.error({ err }, "Match of the week failed"); res.status(500).json({ error: "Unavailable" }); }
});

/** The League Records page: every record, worked out live. */
router.get("/league-records/board", async (req, res): Promise<void> => {
  try { res.set("Cache-Control", "no-store"); res.json(await buildRecordsBoard()); }
  catch (err) { req.log.error({ err }, "Records board failed"); res.status(500).json({ error: "Records unavailable" }); }
});
export default router;
