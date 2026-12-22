/**
 * GET /backup/auto: the weekly automatic backup (.github/workflows/weekly-backup.yml) fetches the league
 * backup here. Locked with a long secret (BACKUP_TOKEN on Render, the same value as a GitHub secret);
 * without BACKUP_TOKEN set the route doesn't exist. The workflow encrypts the file before GitHub keeps it.
 */
import { Router, type IRouter } from "express";
import { timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { buildBackup, ensureBackupRuns } from "../lib/backup-export";
import { logger } from "../lib/logger";

const router: IRouter = Router();
let last = 0;

function tokenOk(given: unknown): boolean {
  const want = process.env.BACKUP_TOKEN ?? "";
  if (want.length < 24 || typeof given !== "string") return false;
  const a = Buffer.from(given), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

router.get("/backup/auto", async (req, res): Promise<void> => {
  if (!process.env.BACKUP_TOKEN) { res.status(404).json({ error: "Not found" }); return; }
  if (!tokenOk(req.get("x-backup-token"))) { res.status(401).json({ error: "Not allowed" }); return; }
  // At most one every 10 minutes, whatever happens.
  if (Date.now() - last < 10 * 60_000) { res.status(429).json({ error: "Backed up a moment ago" }); return; }
  last = Date.now();
  try {
    const backup = await buildBackup();
    await ensureBackupRuns();
    await db.execute(sql`INSERT INTO backup_runs (kind, tables, rows) VALUES ('weekly', ${Object.keys(backup.data).length}, ${Object.values(backup.data).reduce((n, r) => n + r.length, 0)})`);
    await db.execute(sql`DELETE FROM backup_runs WHERE at < now() - interval '400 days'`);
    res.json(backup);
  } catch (e) {
    logger.error({ err: e }, "automatic backup failed");
    res.status(500).json({ error: "Backup failed" });
  }
});

export default router;
