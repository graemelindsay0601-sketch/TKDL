/**
 * Autoscore lab (24 Dec 2026): every dart thrown in the lab is saved with each engine's guess, the dart the player
 * confirmed, the calibration and small before/after pictures. The results page scores each engine against what players
 * confirmed, and the pictures let new engines be tested on real throws later. Capped at 300 darts (about 30 MB).
 * Behind the "autoscore_lab" switch.
 */
import { Router, type Request } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@workspace/db";
import { isFeatureAvailable, FEATURES } from "../services/feature-flags-service";
import { engineTable, type G } from "../lib/autoscore-table";

const router = Router();
type S = { userId?: number; playerId?: number; isAdmin?: boolean };
const sess = (req: Request) => req.session as unknown as S;
const on = (req: Request) => isFeatureAvailable(FEATURES.AUTOSCORE_LAB, sess(req).isAdmin ?? false).catch(() => false);
export const MAX_CAPTURES = 300;

let ready: Promise<unknown> | null = null;
const ensure = () => ready ??= db.execute(sql`CREATE TABLE IF NOT EXISTS autoscore_captures (
  id SERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), user_id INTEGER, player_id INTEGER,
  confirmed JSONB NOT NULL, guesses JSONB NOT NULL, calibration JSONB NOT NULL, placement JSONB, device TEXT,
  width INTEGER, height INTEGER, before_jpg BYTEA, after_jpg BYTEA)`).catch(e => { ready = null; throw e; });

const dart = z.object({ segment: z.number().int().min(0).max(25), multiplier: z.number().int().min(1).max(3), label: z.string().max(8) });
const jpeg = z.string().max(160_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/);
const body = z.object({
  confirmed: dart,
  guesses: z.array(dart.extend({ engine: z.string().max(40), confidence: z.number().min(0).max(1), tip: z.object({ x: z.number(), y: z.number() }), board: z.object({ x: z.number(), y: z.number() }) })).max(8),
  calibration: z.array(z.object({ x: z.number(), y: z.number() })).length(4),
  placement: z.object({ angle: z.number(), fill: z.number() }).optional(),
  device: z.string().max(120).optional(),
  width: z.number().int().max(4000), height: z.number().int().max(4000),
  before: jpeg.optional(), after: jpeg.optional(),
});
const bytes = (u?: string) => (u ? Buffer.from(u.slice(u.indexOf(",") + 1), "base64") : null);

router.post("/autoscore/captures", async (req, res): Promise<void> => {
  if (!(await on(req))) { res.status(404).json({ error: "Not found" }); return; }
  const s = sess(req);
  if (!s.userId) { res.status(401).json({ error: "Log in to save lab darts" }); return; }
  const b = body.safeParse(req.body);
  if (!b.success) { res.status(400).json({ error: "Bad capture" }); return; }
  await ensure();
  const d = b.data;
  const row = (await db.execute(sql`INSERT INTO autoscore_captures (user_id, player_id, confirmed, guesses, calibration, placement, device, width, height, before_jpg, after_jpg)
    VALUES (${s.userId}, ${s.playerId ?? null}, ${JSON.stringify(d.confirmed)}::jsonb, ${JSON.stringify(d.guesses)}::jsonb, ${JSON.stringify(d.calibration)}::jsonb,
      ${d.placement ? JSON.stringify(d.placement) : null}::jsonb, ${d.device ?? null}, ${d.width}, ${d.height}, ${bytes(d.before)}, ${bytes(d.after)}) RETURNING id`)).rows[0] as { id: number };
  // Keep the newest MAX_CAPTURES pictures; older rows keep their numbers but lose the pictures.
  await db.execute(sql`UPDATE autoscore_captures SET before_jpg = NULL, after_jpg = NULL
    WHERE before_jpg IS NOT NULL AND id <= (SELECT id FROM autoscore_captures ORDER BY id DESC OFFSET ${MAX_CAPTURES} LIMIT 1)`);
  res.json({ id: row.id });
});

router.get("/autoscore/results", async (req, res): Promise<void> => {
  if (!(await on(req))) { res.status(404).json({ error: "Not found" }); return; }
  await ensure();
  const rows = (await db.execute(sql`SELECT id, created_at, confirmed, guesses, placement, device, before_jpg IS NOT NULL has_pics FROM autoscore_captures ORDER BY id DESC LIMIT 2000`)).rows as any[];
  const table = engineTable(rows.map(r => ({ confirmed: r.confirmed, guesses: r.guesses, angle: r.placement?.angle ?? null })));
  res.set("Cache-Control", "private, no-store");
  res.json({ darts: rows.length, engines: table, recent: rows.slice(0, 40).map(r => ({ id: r.id, at: r.created_at, confirmed: r.confirmed.label,
    guesses: (r.guesses as G[]).map(g => ({ engine: g.engine, label: g.label })), angle: r.placement?.angle ?? null, device: r.device, pics: r.has_pics })) });
});

router.get("/autoscore/captures/:id/:which", async (req, res): Promise<void> => {
  if (!(await on(req))) { res.status(404).end(); return; }
  const col = req.params.which === "before" ? sql`before_jpg` : req.params.which === "after" ? sql`after_jpg` : null;
  if (!col) { res.status(400).end(); return; }
  const r = (await db.execute(sql`SELECT ${col} img FROM autoscore_captures WHERE id = ${Number(req.params.id) || 0}`)).rows[0] as { img: Buffer | null } | undefined;
  if (!r?.img) { res.status(404).end(); return; }
  res.set("Content-Type", "image/jpeg").set("Cache-Control", "private, max-age=86400").send(r.img);
});

/** Admin: everything, pictures included, to test new engines on real throws. */
router.get("/autoscore/export", async (req, res): Promise<void> => {
  if (!(await on(req)) || !sess(req).isAdmin) { res.status(404).end(); return; }
  await ensure();
  const rows = (await db.execute(sql`SELECT id, created_at, confirmed, guesses, calibration, placement, device, width, height,
      encode(before_jpg, 'base64') before_b64, encode(after_jpg, 'base64') after_b64 FROM autoscore_captures ORDER BY id`)).rows;
  res.set("Content-Disposition", `attachment; filename="tkdl-autoscore-${new Date().toISOString().slice(0, 10)}.json"`).json({ captures: rows });
});

router.delete("/autoscore/captures", async (req, res): Promise<void> => {
  if (!(await on(req)) || !sess(req).isAdmin) { res.status(404).end(); return; }
  await ensure();
  await db.execute(sql`DELETE FROM autoscore_captures`);
  res.json({ ok: true });
});

export default router;
