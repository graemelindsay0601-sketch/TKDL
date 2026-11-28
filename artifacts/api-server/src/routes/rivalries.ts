// Rivalries routes.
import { Router } from "express";
import { allRivalries, rivalsOf } from "../lib/rivalries-db";
import { answerRival, declareRival, mySeries, seasonSeries } from "../lib/rival-series-db";
import { authedWriteRateLimit } from "../middleware/writeRateLimit";

const me = (req: any): number | null => (req.session as any)?.playerId ?? null;

const router = Router();

router.get("/rivalries", async (req, res): Promise<void> => {
  try { res.json(await allRivalries()); }
  catch (err) { req.log?.error({ err }, "Rivalries failed"); res.status(500).json({ error: "Failed to load rivalries" }); }
});

router.get("/players/:id/rivals", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: "Invalid id" }); return; }
  try { res.json(await rivalsOf(id)); }
  catch (err) { req.log?.error({ err }, "Rivals failed"); res.status(500).json({ error: "Failed to load rivals" }); }
});

// Declared rivals + season series.
router.get("/rival-series", async (req, res): Promise<void> => {
  try { res.json(await seasonSeries()); }
  catch (err) { req.log?.error({ err }, "Rival series failed"); res.status(500).json({ error: "Failed to load season series" }); }
});
router.get("/rival-series/me", async (req, res): Promise<void> => {
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  try { res.json(await mySeries(id)); }
  catch (err) { req.log?.error({ err }, "My rival series failed"); res.status(500).json({ error: "Failed" }); }
});
router.post("/rival-series", authedWriteRateLimit, async (req, res): Promise<void> => {
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  try { const r = await declareRival(id, req.body); if ("error" in r) { res.status(400).json(r); return; } res.status(201).json(r); }
  catch (err) { req.log?.error({ err }, "Declare rival failed"); res.status(500).json({ error: "Failed" }); }
});
for (const answer of ["accept", "decline"] as const) {
  router.post(`/rival-series/:id/${answer}`, authedWriteRateLimit, async (req, res): Promise<void> => {
    const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
    try { const r = await answerRival(id, Number(req.params.id), answer === "accept"); if ("error" in r) { res.status(400).json(r); return; } res.json(r); }
    catch (err) { req.log?.error({ err }, "Answer rival failed"); res.status(500).json({ error: "Failed" }); }
  });
}

export default router;
