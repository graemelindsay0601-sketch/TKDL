import { Router } from "express";
import { asc } from "drizzle-orm";
import { db, gameTypesTable } from "@workspace/db";
import { requireAdminSession } from "../middleware/requireAdminSession";
import { FEATURES, isFeatureAvailable } from "../services/feature-flags-service";
import { assessTournamentFormat, type TournamentFormatEvidence } from "../lib/tournament-format-registry";

const router = Router();
router.use("/admin/tournaments", requireAdminSession);
router.use("/admin/tournament-formats", requireAdminSession);

async function previewEnabled(req: any): Promise<boolean> {
  return isFeatureAvailable(FEATURES.TOURNAMENT_CREATOR, req.session?.isAdmin === true);
}

router.get("/admin/tournament-formats", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await previewEnabled(req))) {
    res.status(403).json({ error: "Tournament Creator Testing Grounds preview is switched off" });
    return;
  }

  const gameTypes = await db.select().from(gameTypesTable).orderBy(asc(gameTypesTable.sortOrder));
  const formats = gameTypes.map(gameType => {
    // Certification is intentionally explicit. Merely appearing in GameScorer
    // or the legacy single-match broadcast does not certify a tournament adapter.
    const evidence: TournamentFormatEvidence = {
      key: gameType.key,
      name: gameType.name,
      engine: gameType.engine,
      category: gameType.category,
      enabled: gameType.enabled,
      scorerResult: false,
      winnerResolution: false,
      officialPersistence: false,
      spectatorProjection: false,
    };
    return { ...evidence, ...assessTournamentFormat(evidence) };
  });

  res.json({
    preview: "admin_only",
    creationEnabled: false,
    message: "No game format is selectable until its scorer, winner, official result and durable spectator adapters have passed certification.",
    formats,
  });
});

router.get("/admin/tournaments", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await previewEnabled(req))) {
    res.status(403).json({ error: "Tournament Creator Testing Grounds preview is switched off" });
    return;
  }
  res.json({
    preview: "admin_only",
    tournaments: [],
    message: "Tournament storage is installed. Tournament creation remains locked until at least one competitive format is certified.",
  });
});

export default router;
