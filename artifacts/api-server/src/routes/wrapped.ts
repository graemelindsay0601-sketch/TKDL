import { Router, type IRouter } from "express";
import { buildMyWrapped, buildWrapped, buildWrappedMore } from "../lib/wrapped";
import { isFeatureAvailable } from "../services/feature-flags-service";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const cache = new Map<number, { at: number; data: Awaited<ReturnType<typeof buildWrapped>>; more: Awaited<ReturnType<typeof buildWrappedMore>> | null }>();

/** TKDL Wrapped: the year in review. Behind the "wrapped" switch (admin preview until switched on for everyone). */
router.get("/wrapped/:year", async (req, res): Promise<void> => {
  const isAdmin = (req.session as { isAdmin?: boolean }).isAdmin ?? false;
  if (!(await isFeatureAvailable("wrapped", isAdmin))) { res.status(404).json({ error: "Not available" }); return; }
  const year = Number(req.params.year);
  if (!Number.isInteger(year) || year < 2024 || year > new Date().getFullYear()) { res.status(400).json({ error: "Bad year" }); return; }
  try {
    let hit = cache.get(year);
    if (!hit || Date.now() - hit.at > 10 * 60_000) { 
      // The singles year still opens if something in the extra screens can't be read.
      const [data, more] = await Promise.all([buildWrapped(year), buildWrappedMore(year).catch(err => { logger.error({ err }, "wrapped: extra screens failed"); return null; })]);
      // One best partnership, counted over the whole year and every kind of Doubles match, so two screens never disagree.
      if (more) data.numbers = { ...data.numbers, doubles: more.more.doubles?.matches ?? 0, shiftWars: more.more.shiftWars?.matches ?? 0 };
      const pair = more?.more.doubles?.bestPair;
      if (pair) data.awards = [...data.awards.filter(a => a.key !== "pair"), { key: "pair", label: "Best partnership", name: pair.name, detail: `Doubles ${pair.won}–${pair.lost}` }];
      hit = { at: Date.now(), data, more }; cache.set(year, hit); }
    const pid = Number((req.session as { playerId?: number }).playerId);
    const me = Number.isInteger(pid) && pid > 0 ? await buildMyWrapped(year, pid) : null;
    res.set("Cache-Control", "private, no-store");
    const extra = me && hit.more ? hit.more.mine(pid) : null;
    const any = me && (me.played + me.practiceDarts > 0 || !!extra?.doubles || !!extra?.practiceGames);
    res.json({ ...hit.data, more: hit.more?.more ?? null, me: any ? { ...me, more: extra } : null });
  } catch (err) {
    logger.error({ err }, "wrapped failed");
    res.status(500).json({ error: "Couldn't build Wrapped" });
  }
});

export default router;
