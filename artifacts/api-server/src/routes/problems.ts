/**
 * Problems players hit (lib/problem-report.ts in the app): crashes, script errors and failed saves,
 * shown in Admin › Problems (Graeme, 22 Dec 2026). The same problem on the same screen is one row
 * with a count, and rows go after 30 days. No login needed to report, so it's rate limited and capped.
 */
import { Router, type IRouter } from "express";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@workspace/db";
import { problemReportRateLimit } from "../middleware/writeRateLimit";

const router: IRouter = Router();

export async function ensureClientProblems(): Promise<void> {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS client_problems (
    id SERIAL PRIMARY KEY, hash TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, message TEXT NOT NULL, where_path TEXT NOT NULL,
    detail TEXT, device TEXT, player_id INTEGER, offline BOOLEAN NOT NULL DEFAULT false, count INTEGER NOT NULL DEFAULT 1,
    first_at TIMESTAMPTZ NOT NULL DEFAULT now(), last_at TIMESTAMPTZ NOT NULL DEFAULT now(), cleared_at TIMESTAMPTZ)`);
}
let ready: Promise<void> | null = null;
const ensure = () => (ready ??= ensureClientProblems().catch(e => { ready = null; throw e; }));

const Body = z.object({
  kind: z.enum(["crash", "error", "save_failed"]),
  message: z.string().min(1).max(300),
  where: z.string().max(200),
  detail: z.string().max(1500).optional(),
  device: z.string().max(120).optional(),
  offline: z.boolean().optional(),
});

router.post("/problems", problemReportRateLimit, async (req, res): Promise<void> => {
  const b = Body.safeParse(req.body);
  if (!b.success) { res.status(400).json({ error: "Bad report" }); return; }
  try {
    await ensure();
    // Ids in a path ("/players/12") are the same screen.
    const where = b.data.where.replace(/\/\d+(?=\/|$)/g, "/:id").replace(/\/[0-9a-f-]{20,}(?=\/|$)/gi, "/:id");
    const hash = createHash("sha1").update(`${b.data.kind}|${b.data.message}|${where}`).digest("hex");
    const playerId = Number((req.session as { playerId?: number } | undefined)?.playerId) || null;
    // A cap on distinct problems, so a broken client can't fill the database.
    const n = Number(((await db.execute(sql`SELECT count(*)::int n FROM client_problems`)).rows[0] as { n: number }).n);
    if (n >= 500) {
      await db.execute(sql`UPDATE client_problems SET count = count + 1, last_at = now() WHERE hash = ${hash}`);
      res.json({ ok: true }); return;
    }
    await db.execute(sql`INSERT INTO client_problems (hash, kind, message, where_path, detail, device, player_id, offline)
      VALUES (${hash}, ${b.data.kind}, ${b.data.message}, ${where}, ${b.data.detail ?? null}, ${b.data.device ?? null}, ${playerId}, ${b.data.offline ?? false})
      ON CONFLICT (hash) DO UPDATE SET count = client_problems.count + 1, last_at = now(), cleared_at = NULL,
        device = EXCLUDED.device, player_id = COALESCE(EXCLUDED.player_id, client_problems.player_id), detail = COALESCE(EXCLUDED.detail, client_problems.detail)`);
    if (Math.random() < 0.05) await db.execute(sql`DELETE FROM client_problems WHERE last_at < now() - interval '30 days'`);
    res.json({ ok: true });
  } catch { res.status(500).json({ error: "Couldn't record it" }); }
});

// Admin (guarded by the admin PIN check on every /admin/ path).
router.get("/admin/problems", async (_req, res): Promise<void> => {
  await ensure();
  await db.execute(sql`DELETE FROM client_problems WHERE last_at < now() - interval '30 days'`);
  const r = await db.execute(sql`SELECT c.id, c.kind, c.message, c.where_path, c.detail, c.device, c.offline, c.count, c.first_at, c.last_at, c.cleared_at, p.name player
    FROM client_problems c LEFT JOIN players p ON p.id = c.player_id ORDER BY (c.cleared_at IS NULL) DESC, c.last_at DESC LIMIT 200`);
  res.json({ problems: r.rows });
});
router.post("/admin/problems/:id/clear", async (req, res): Promise<void> => {
  await ensure();
  await db.execute(sql`UPDATE client_problems SET cleared_at = now() WHERE id = ${Number(req.params.id)}`);
  res.json({ ok: true });
});
router.post("/admin/problems/clear-all", async (_req, res): Promise<void> => {
  await ensure();
  await db.execute(sql`UPDATE client_problems SET cleared_at = now() WHERE cleared_at IS NULL`);
  res.json({ ok: true });
});
/** How many open problems, for the Admin badge. */
router.get("/admin/problems/count", async (_req, res): Promise<void> => {
  await ensure();
  const r = await db.execute(sql`SELECT count(*)::int n FROM client_problems WHERE cleared_at IS NULL`);
  res.json({ open: Number((r.rows[0] as { n: number }).n) });
});

export default router;
