/**
 * Clips: 180s, big finishes and moments people clip from the board camera (Graeme, 23 Dec 2026).
 * The video lives in Neon Object Storage (lib/clips-store.ts); the database keeps a row per clip with
 * who, what and a small picture. Behind the "clips" switch (admin preview first).
 *
 * Caps that keep it free: 3 GB stored, 1.5 GB watched a month, one clip at most 8 MB. Unstarred
 * clips are cleared after 90 days. At a cap the upload or the viewing is refused with a plain message.
 */
import { Router, type IRouter, type Request } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import { db } from "@workspace/db";
import { isFeatureAvailable } from "../services/feature-flags-service";
import { CLIP_CAPS, clipsConfigured, removeClip, storedSize, uploadUrl, viewUrl } from "../lib/clips-store";
import { logger } from "../lib/logger";
import { clipUploadRateLimit } from "../middleware/writeRateLimit";

const router: IRouter = Router();
type S = { userId?: number; playerId?: number; isAdmin?: boolean };
const sess = (req: Request) => req.session as unknown as S;

let ensured = false;
export async function ensureClips(): Promise<void> {
  if (ensured) return;
  await db.execute(sql`CREATE TABLE IF NOT EXISTS clips (
    id SERIAL PRIMARY KEY, key TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending',
    kind TEXT NOT NULL, value INTEGER, player_id INTEGER, player_name TEXT NOT NULL, context TEXT,
    bytes INTEGER NOT NULL, mime TEXT NOT NULL, duration_ms INTEGER, thumb TEXT,
    created_by_user INTEGER, created_by_player INTEGER, starred BOOLEAN NOT NULL DEFAULT FALSE, views INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS clips_ready_idx ON clips (status, id DESC)`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS clip_month_usage (month TEXT PRIMARY KEY, view_bytes BIGINT NOT NULL DEFAULT 0, upload_bytes BIGINT NOT NULL DEFAULT 0)`);
  ensured = true;
}

const month = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit" }).format(new Date());

export async function clipUsage() {
  await ensureClips();
  const s = (await db.execute(sql`SELECT COALESCE(SUM(bytes),0)::bigint b, COUNT(*) FILTER (WHERE status = 'ready')::int n FROM clips`)).rows[0] as { b: string; n: number };
  const m = (await db.execute(sql`SELECT view_bytes, upload_bytes FROM clip_month_usage WHERE month = ${month()}`)).rows[0] as { view_bytes: string; upload_bytes: string } | undefined;
  return { storageBytes: Number(s.b), clips: Number(s.n), monthViewBytes: Number(m?.view_bytes ?? 0), monthUploadBytes: Number(m?.upload_bytes ?? 0), caps: CLIP_CAPS };
}

/** Clears unstarred clips past 90 days and uploads that never finished. Safe to run any time. */
export async function tidyClips(): Promise<number> {
  if (!clipsConfigured()) return 0;
  await ensureClips();
  const old = (await db.execute(sql`SELECT id, key FROM clips WHERE (NOT starred AND created_at < NOW() - make_interval(days => ${CLIP_CAPS.keepDays}))
    OR (status = 'pending' AND created_at < NOW() - INTERVAL '1 hour') LIMIT 200`)).rows as { id: number; key: string }[];
  for (const c of old) {
    try { await removeClip(c.key); } catch (err) { logger.warn({ err, key: c.key }, "Couldn't remove clip file (row removed anyway)"); }
    await db.execute(sql`DELETE FROM clips WHERE id = ${c.id}`);
  }
  return old.length;
}

async function available(req: Request): Promise<boolean> {
  return clipsConfigured() && (await isFeatureAvailable("clips", sess(req).isAdmin ?? false));
}

router.get("/clips/status", async (req, res): Promise<void> => {
  const on = await isFeatureAvailable("clips", sess(req).isAdmin ?? false);
  if (!on) { res.json({ available: false }); return; }
  if (!clipsConfigured()) { res.json({ available: false, needsSetup: true }); return; }
  res.json({ available: true, loggedIn: !!sess(req).userId, ...(await clipUsage()) });
});

const StartBody = z.object({
  kind: z.enum(["180", "checkout", "manual"]),
  value: z.number().int().min(0).max(501).nullable().optional(),
  playerName: z.string().trim().min(1).max(60),
  context: z.string().trim().max(80).optional(),
  bytes: z.number().int().min(1000).max(CLIP_CAPS.maxClipBytes),
  mime: z.string().regex(/^video\/(mp4|webm)(;[^\s]{0,80})?$/),
  durationMs: z.number().int().min(0).max(60_000).optional(),
  thumb: z.string().max(40_000).regex(/^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/).optional(),
});

/** Step 1: ask for an upload link. Checks the caps first. */
router.post("/clips/start", clipUploadRateLimit, async (req, res): Promise<void> => {
  if (!(await available(req))) { res.status(404).json({ error: "Clips aren't switched on" }); return; }
  const s = sess(req);
  if (!s.userId) { res.status(401).json({ error: "Log in on this device to save clips to the league gallery" }); return; }
  const p = StartBody.safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: "That clip can't be saved" }); return; }
  const b = p.data;
  await ensureClips();
  await tidyClips();
  const used = (await clipUsage()).storageBytes;
  if (used + b.bytes > CLIP_CAPS.storageBytes) { res.status(507).json({ error: "The league gallery is full. Star the clips to keep and the rest clear after 90 days.", full: true }); return; }
  const player = (await db.execute(sql`SELECT id FROM players WHERE LOWER(name) = LOWER(${b.playerName}) LIMIT 1`)).rows[0] as { id: number } | undefined;
  const ext = b.mime.startsWith("video/mp4") ? "mp4" : "webm";
  const key = `clips/${month()}/${Date.now().toString(36)}-${randomBytes(6).toString("hex")}.${ext}`;
  const row = (await db.execute(sql`INSERT INTO clips (key, kind, value, player_id, player_name, context, bytes, mime, duration_ms, thumb, created_by_user, created_by_player)
    VALUES (${key}, ${b.kind}, ${b.value ?? null}, ${player?.id ?? null}, ${b.playerName}, ${b.context ?? null}, ${b.bytes}, ${b.mime}, ${b.durationMs ?? null}, ${b.thumb ?? null}, ${s.userId}, ${s.playerId ?? null})
    RETURNING id`)).rows[0] as { id: number };
  res.json({ id: row.id, url: await uploadUrl(key, b.mime, b.bytes), headers: { "Content-Type": b.mime } });
});

/** Step 2: the phone says it's uploaded; the size is checked against what was promised. */
router.post("/clips/:id/done", async (req, res): Promise<void> => {
  if (!(await available(req))) { res.status(404).json({ error: "Clips aren't switched on" }); return; }
  await ensureClips();
  const c = (await db.execute(sql`SELECT id, key, bytes, created_by_user, status FROM clips WHERE id = ${Number(req.params.id)}`)).rows[0] as { id: number; key: string; bytes: number; created_by_user: number; status: string } | undefined;
  if (!c || c.created_by_user !== sess(req).userId) { res.status(404).json({ error: "Clip not found" }); return; }
  if (c.status === "ready") { res.json({ ok: true }); return; }
  const size = await storedSize(c.key);
  if (size == null || size > CLIP_CAPS.maxClipBytes || Math.abs(size - c.bytes) > 1024) {
    if (size != null) await removeClip(c.key).catch(() => {});
    await db.execute(sql`DELETE FROM clips WHERE id = ${c.id}`);
    res.status(400).json({ error: "The clip didn't upload properly" }); return;
  }
  await db.execute(sql`UPDATE clips SET status = 'ready', bytes = ${size} WHERE id = ${c.id}`);
  await db.execute(sql`INSERT INTO clip_month_usage (month, upload_bytes) VALUES (${month()}, ${size}) ON CONFLICT (month) DO UPDATE SET upload_bytes = clip_month_usage.upload_bytes + EXCLUDED.upload_bytes`);
  res.json({ ok: true });
});

/** The gallery: newest first, 24 at a time. */
router.get("/clips", async (req, res): Promise<void> => {
  if (!(await available(req))) { res.status(404).json({ error: "Clips aren't switched on" }); return; }
  await ensureClips();
  const s = sess(req);
  const kind = String(req.query.kind ?? "");
  const before = Number(req.query.before) || 2_147_483_647;
  const rows = (await db.execute(sql`SELECT id, kind, value, player_id, player_name, context, duration_ms, thumb, starred, views, created_at, created_by_user, created_by_player
    FROM clips WHERE status = 'ready' AND id < ${before}
      ${kind === "180" ? sql`AND kind = '180'` : kind === "checkout" ? sql`AND kind = 'checkout'` : sql``}
      ${req.query.starred === "1" ? sql`AND starred` : sql``}
      ${req.query.mine === "1" ? sql`AND (player_id = ${s.playerId ?? -1} OR created_by_user = ${s.userId ?? -1})` : sql``}
    ORDER BY id DESC LIMIT 24`)).rows as Record<string, unknown>[];
  res.set("Cache-Control", "no-store");
  res.json({ clips: rows.map(r => ({
    id: r.id, kind: r.kind, value: r.value, playerName: r.player_name, context: r.context, durationMs: r.duration_ms, thumb: r.thumb,
    starred: r.starred, views: r.views, createdAt: r.created_at,
    canDelete: !!s.isAdmin || (s.playerId != null && r.player_id === s.playerId) || (s.userId != null && r.created_by_user === s.userId),
  })) });
});

/** Watch a clip: a short-lived link, counted against the month's viewing cap. */
router.post("/clips/:id/watch", async (req, res): Promise<void> => {
  if (!(await available(req))) { res.status(404).json({ error: "Clips aren't switched on" }); return; }
  await ensureClips();
  const c = (await db.execute(sql`SELECT id, key, bytes FROM clips WHERE id = ${Number(req.params.id)} AND status = 'ready'`)).rows[0] as { id: number; key: string; bytes: number } | undefined;
  if (!c) { res.status(404).json({ error: "Clip not found" }); return; }
  const used = (await clipUsage()).monthViewBytes;
  if (used + c.bytes > CLIP_CAPS.monthViewBytes) { res.status(429).json({ error: "Clips are paused until next month so TKDL stays free. They're all still here.", paused: true }); return; }
  await db.execute(sql`INSERT INTO clip_month_usage (month, view_bytes) VALUES (${month()}, ${c.bytes}) ON CONFLICT (month) DO UPDATE SET view_bytes = clip_month_usage.view_bytes + EXCLUDED.view_bytes`);
  await db.execute(sql`UPDATE clips SET views = views + 1 WHERE id = ${c.id}`);
  res.json({ url: await viewUrl(c.key) });
});

router.post("/clips/:id/star", async (req, res): Promise<void> => {
  if (!(await available(req))) { res.status(404).json({ error: "Clips aren't switched on" }); return; }
  if (!sess(req).userId) { res.status(401).json({ error: "Log in to star clips" }); return; }
  await ensureClips();
  const on = req.body?.on !== false;
  const r = await db.execute(sql`UPDATE clips SET starred = ${on} WHERE id = ${Number(req.params.id)} AND status = 'ready' RETURNING id`);
  if (!r.rows.length) { res.status(404).json({ error: "Clip not found" }); return; }
  res.json({ starred: on });
});

/** The player in the clip, whoever saved it, or an admin. */
router.delete("/clips/:id", async (req, res): Promise<void> => {
  if (!(await available(req))) { res.status(404).json({ error: "Clips aren't switched on" }); return; }
  await ensureClips();
  const s = sess(req);
  const c = (await db.execute(sql`SELECT id, key, player_id, created_by_user FROM clips WHERE id = ${Number(req.params.id)}`)).rows[0] as { id: number; key: string; player_id: number | null; created_by_user: number | null } | undefined;
  if (!c) { res.status(404).json({ error: "Clip not found" }); return; }
  const may = !!s.isAdmin || (s.playerId != null && c.player_id === s.playerId) || (s.userId != null && c.created_by_user === s.userId);
  if (!may) { res.status(403).json({ error: "Only the player in the clip, whoever saved it, or an admin can delete it" }); return; }
  try { await removeClip(c.key); } catch (err) { logger.warn({ err, key: c.key }, "Couldn't remove clip file"); }
  await db.execute(sql`DELETE FROM clips WHERE id = ${c.id}`);
  res.json({ ok: true });
});

export default router;
