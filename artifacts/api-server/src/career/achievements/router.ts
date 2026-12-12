import { Router, type Request, type Response, type NextFunction } from "express";
import type {} from "express-session";
import { CareerError } from "../service.ts";
import { isFeatureAvailable, FEATURES } from "../../services/feature-flags-service.ts";
import type { createCareerAchievementsService } from "./service.ts";

/** GET /saves/:id/achievements, behind career_achievements (admin preview first). */
export function createCareerAchievementsRouter(service: ReturnType<typeof createCareerAchievementsService>) {
  const router = Router();
  router.get("/saves/:id/achievements", async (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    const s = req.session as { playerId?: number; isAdmin?: boolean } | undefined;
    if (!Number.isSafeInteger(s?.playerId) || (s?.playerId ?? 0) <= 0) { res.status(401).json({ error: "Authentication required" }); return; }
    if (!(await isFeatureAvailable(FEATURES.CAREER_ACHIEVEMENTS, s?.isAdmin === true).catch(() => false))) { res.status(404).json({ error: "Not available" }); return; }
    res.json(await service.read({ playerId: s!.playerId!, isAdmin: s?.isAdmin === true }, String(req.params.id)));
  });
  router.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof CareerError) res.status(error.status).json({ error: error.message });
    else { req.log?.error({ err: error }, "Career achievements failed"); res.status(500).json({ error: "Career achievements failed" }); }
  });
  return router;
}
