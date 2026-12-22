import { CARD_CLASH_BENCHED } from "../lib/card-clash-bench";
import { Router } from "express";
import { db, featureFlagsTable } from "@workspace/db";
import { requireAdminSession } from "../middleware/requireAdminSession";
import { paramStr } from "../lib/http";
import { currentLeagueId } from "../lib/currentLeague";
import { getAllSettings, setSetting } from "../lib/settingsService";
import {
  getAllFeatureFlags, initializeFeatureFlags,
  enableFeatureForAll, disableFeature, setAdminTestMode, getFeatureStatus,
} from "../services/feature-flags-service";

const router = Router();

router.get("/settings", async (req, res): Promise<void> => {
  const settingsMap = await getAllSettings(await currentLeagueId(req));
  const flags = await db.select().from(featureFlagsTable);

  const out: Record<string, boolean | string> = {};

  // Add settings table values
  for (const [key, value] of Object.entries(settingsMap)) {
    out[key] = value === "true" ? true : value === "false" ? false : value;
  }
  
  // Add feature flags
  for (const flag of flags) {
    if (flag.featureName === "card_clash") out["card_clash_enabled"] = flag.enabled && !CARD_CLASH_BENCHED;
    if (flag.featureName === "card_shop") out["card_shop_enabled"] = flag.enabled;
    if (flag.featureName === "coins") out["coins_enabled"] = flag.enabled;
    // Only reflects "live for everyone" — the admin-preview-only state is
    // NOT exposed here (this endpoint is public/unauthenticated). The nav
    // link additionally shows for an admin session regardless of this flag
    // (see layout.tsx), and the real gate is GET /api/broadcast/status,
    // which does know the caller's session.
    if (flag.featureName === "tkdl_live") out["tkdl_live_enabled"] = flag.enabled;
  }
  
  res.json(out);
});

// Generic, public per-flag status check — same intent as
// /api/card-clash/feature-status, just not hardcoded to three card-clash
// flags. Reads req.session.isAdmin, the same field /api/auth/login sets and
// /api/auth/me reflects back (see routes/auth.ts) — the real, working
// per-player-login admin flag, not the /admin PIN session and not
// `req.user` (nothing in this app ever populates that; a couple of older
// routes read it and are effectively always falling through to "not admin").
// So "admin test mode" here really does mean "only Graeme, signed in as
// himself, sees it," verified server-side off his own session.
/** Several switches in one request (?names=a,b,c), for pages that check a handful at once. */
router.get("/feature-status", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const isAdmin = (req.session as any).isAdmin ?? false;
  const names = String(req.query.names ?? "").split(",").map(n => n.trim()).filter(n => /^[a-z0-9_]{1,60}$/.test(n)).slice(0, 30);
  const out: Record<string, unknown> = {};
  for (const n of [...new Set(names)]) out[n] = await getFeatureStatus(n, isAdmin);
  res.json(out);
});

router.get("/feature-status/:name", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const isAdmin = (req.session as any).isAdmin ?? false;
  const status = await getFeatureStatus(paramStr(req.params.name), isAdmin);
  res.json(status);
});

router.patch("/admin/settings/:key", requireAdminSession, async (req, res): Promise<void> => {
  const key = paramStr(req.params.key);
  const { value } = req.body as { value?: unknown };
  if (value === undefined) { res.status(400).json({ error: "value required" }); return; }
  await setSetting(await currentLeagueId(req), key, String(value));
  res.json({ ok: true, key, value });
});

// ── Feature flags admin panel — the featureFlagsTable/service already existed,
// these were just never registered as routes ─────────────────────────────────

router.get("/admin/feature-flags", requireAdminSession, async (_req, res): Promise<void> => {
  const flags = await getAllFeatureFlags();
  res.json(flags);
});

router.post("/admin/feature-flags/initialize", requireAdminSession, async (_req, res): Promise<void> => {
  await initializeFeatureFlags();
  const flags = await getAllFeatureFlags();
  res.json(flags);
});

router.post("/admin/feature-flags/:name/admin-test", requireAdminSession, async (req, res): Promise<void> => {
  const { enabled } = req.body as { enabled?: boolean };
  const ok = await setAdminTestMode(paramStr(req.params.name), !!enabled);
  if (!ok) { res.status(500).json({ error: "Failed to update admin test mode" }); return; }
  res.json({ ok: true });
});

router.post("/admin/feature-flags/:name/enable-all", requireAdminSession, async (req, res): Promise<void> => {
  const ok = await enableFeatureForAll(paramStr(req.params.name));
  if (!ok) { res.status(500).json({ error: "Failed to enable feature" }); return; }
  res.json({ ok: true });
});

router.post("/admin/feature-flags/:name/disable", requireAdminSession, async (req, res): Promise<void> => {
  const ok = await disableFeature(paramStr(req.params.name));
  if (!ok) { res.status(500).json({ error: "Failed to disable feature" }); return; }
  res.json({ ok: true });
});

export default router;
