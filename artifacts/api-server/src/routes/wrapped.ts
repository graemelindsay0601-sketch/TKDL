import { Router, type IRouter } from "express";
import { buildMyWrapped, buildWrapped } from "../lib/wrapped";
import { isFeatureAvailable } from "../services/feature-flags-service";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const cache = new Map<number, { at: number; data: Awaited<ReturnType<typeof buildWrapped>> }>();

/** TKDL Wrapped: the year in review. Behind the "wrapped" switch (admin preview until switched on for everyone). */
router.get("/wrapped/:year", async (req, res): Promise<void> => {
  const isAdmin = (req.session as { isAdmin?: boolean }).isAdmin ?? false;
  if (!(await isFeatureAvailable("wrapped", isAdmin))) { res.status(404).json({ error: "Not available" }); return; }
  const year = Number(req.params.year);
  if (!Number.isInteger(year) || year < 2024 || year > new Date().getFullYear()) { res.status(400).json({ error: "Bad year" }); return; }
  try {
    let hit = cache.get(year);
    if (!hit || Date.now() - hit.at > 10 * 60_000) { hit = { at: Date.now(), data: await buildWrapped(year) }; cache.set(year, hit); }
    const pid = Number((req.session as { playerId?: number }).playerId);
    const me = Number.isInteger(pid) && pid > 0 ? await buildMyWrapped(year, pid) : null;
    res.set("Cache-Control", "private, no-store");
    res.json({ ...hit.data, me: me && me.played + me.practiceDarts > 0 ? me : null });
  } catch (err) {
    logger.error({ err }, "wrapped failed");
    res.status(500).json({ error: "Couldn't build Wrapped" });
  }
});

export default router;
