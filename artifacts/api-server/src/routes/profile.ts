// Profile 2.0 routes.
import { Router } from "express";
import { playerCards, allPlayerCards } from "../lib/player-card-db";
import { personalBests, signatureFinish, lastNight, getShowcase, setShowcase, showcaseOptions, resolveShowcase } from "../lib/profile-extras-db";
import { authedWriteRateLimit } from "../middleware/writeRateLimit";

const me = (req: any): number | null => (req.session as any)?.playerId ?? null;
const pidOf = (req: any) => { const id = Number(req.params.id); return Number.isInteger(id) && id > 0 ? id : null; };

const router = Router();

router.get("/players/:id/card", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const c = await playerCards(id);
    if (!c) { res.status(404).json({ error: "Player not found" }); return; }
    res.json(c);
  } catch (err) { req.log?.error({ err }, "Player card failed"); res.status(500).json({ error: "Failed to load the player card" }); }
});

router.get("/player-cards", async (req, res): Promise<void> => {
  try { res.json(await allPlayerCards()); }
  catch (err) { req.log?.error({ err }, "Player cards failed"); res.status(500).json({ error: "Failed to load player cards" }); }
});

// Profile 2.0 part 2: Personal Bests, Signature Finish, Last Night, Showcase (one call for the page).
router.get("/players/:id/profile-extras", async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const [bests, signature, latest, items, cards] = await Promise.all([personalBests(id), signatureFinish(id), lastNight(id), getShowcase(id), playerCards(id)]);
    const showcase = await resolveShowcase(id, items, bests, (cards?.cards ?? []) as any);
    res.json({ bests, signature, latest, showcase });
  } catch (err) { req.log?.error({ err }, "Profile extras failed"); res.status(500).json({ error: "Failed to load profile extras" }); }
});

router.get("/players/:id/showcase/options", async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  if (me(req) !== id) { res.status(403).json({ error: "Only you can edit your showcase" }); return; }
  try { res.json(await showcaseOptions(id)); } catch (err) { req.log?.error({ err }, "Showcase options failed"); res.status(500).json({ error: "Failed" }); }
});

router.put("/players/:id/showcase", authedWriteRateLimit, async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  if (me(req) !== id) { res.status(403).json({ error: "Only you can edit your showcase" }); return; }
  try { const r = await setShowcase(id, req.body?.items); if ("error" in r) { res.status(400).json(r); return; } res.json(r); }
  catch (err) { req.log?.error({ err }, "Showcase save failed"); res.status(500).json({ error: "Failed to save" }); }
});

export default router;
