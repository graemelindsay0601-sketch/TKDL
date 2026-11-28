// Rivalries routes.
import { Router } from "express";
import { allRivalries, rivalsOf } from "../lib/rivalries-db";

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

export default router;
