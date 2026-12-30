import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { requireAdminSession } from "../middleware/requireAdminSession";
import { allHistoryCredit, computeAll, reportHtml, winsCheck, loadLeague } from "../lib/achievements-v2/report.ts";
import { seasonSweep } from "../lib/achievements-v2/league.ts";
import { rewardCounts } from "../lib/achievements-v2/rewards.ts";
import { settings, isEnabled, syncNow, lastSync } from "../lib/achievements-v2/live.ts";
import { FEATURES, isFeatureAvailable } from "../services/feature-flags-service";
import { toView, storedStates, liveStates, runningSeasonIds, recentUnlocks, unseenUnlocks, markSeen } from "../lib/achievements-v2/view.ts";
import { resetClassicsFrozenCache } from "../lib/achievement-grant";
import { ENABLED_KEY, LAUNCHED_KEY, WELCOME_COINS } from "../lib/achievements-v2/store.ts";

/**
 * Achievements v2, before launch: an admin-only, read-only report of what history credit would give every player.
 * Nothing is saved or awarded. Open /api/admin/achievements-v2/report in the browser after verifying the admin PIN.
 */
const router: IRouter = Router();
router.get("/admin/achievements-v2/report", requireAdminSession, async (req, res) => {
  const all = await computeAll(db as never);
  const reports = await allHistoryCredit(db as never, all);
  const checks = await winsCheck(db as never).catch(() => undefined);
  const rewards = rewardCounts(all);
  res.set("Cache-Control", "no-store");
  if (req.query.format === "json") { res.json({ reports, checks, rewards }); return; }
  res.type("html").send(reportHtml(reports, checks, rewards));
});

/**
 * Grand Slam / Full house check for one player: every finished singles season they played 1v1 in, who counted
 * (anyone with a 1v1 league match that season), and who they haven't played or beaten. Read only.
 */
router.get("/admin/achievements-v2/grand-slam", requireAdminSession, async (req, res) => {
  const me = Number(req.query.playerId);
  if (!Number.isInteger(me) || me <= 0) { res.status(400).json({ error: "playerId required" }); return; }
  const data = await loadLeague(db as never);
  const name = new Map(data.players.map(p => [p.id, p.name]));
  const names = (ids: Iterable<number>) => [...ids].map(id => name.get(id) ?? `#${id}`).sort();
  const seasons = data.seasons.filter(s => !s.isActive && (s.leagueType ?? "singles") === "singles")
    .sort((a, b) => (b.startDate?.getTime() ?? b.id) - (a.startDate?.getTime() ?? a.id) || b.id - a.id)
    .map(s => ({ s, sw: seasonSweep(data.matches, s.id, me) }))
    .filter(({ sw }) => sw.played.size > 0)
    .map(({ s, sw }) => ({ seasonId: s.id, start: s.startDate, end: s.endDate, counted: names(sw.others), beaten: names(sw.beaten),
      notBeaten: names(sw.notBeaten), notPlayed: names(sw.notPlayed), grandSlam: sw.others.length >= 4 && sw.notBeaten.length === 0,
      fullHouse: sw.others.length >= 4 && sw.notPlayed.length === 0 }));
  res.set("Cache-Control", "no-store");
  res.json({ playerId: me, name: name.get(me) ?? null, seasons });
});

/**
 * Grand Slam / Full house progress this month for one player: who counts so far (anyone with a 1v1 league
 * match in the running Singles season), who they've beaten and played, and who's left. Public, read only.
 */
router.get("/achievements-v2/players/:id/sweep", async (req, res) => {
  const me = Number(req.params.id);
  if (!Number.isInteger(me) || me <= 0) { res.status(400).json({ error: "Bad player" }); return; }
  const data = await loadLeague(db as never);
  const season = data.seasons.filter(s => s.isActive && (s.leagueType ?? "singles") === "singles").sort((a, b) => b.id - a.id)[0];
  res.set("Cache-Control", "no-store");
  if (!season) { res.json({ season: null }); return; }
  const sw = seasonSweep(data.matches, season.id, me);
  const name = new Map(data.players.map(p => [p.id, p.name]));
  const names = (ids: Iterable<number>) => [...ids].map(id => name.get(id) ?? `#${id}`).sort((a, b) => a.localeCompare(b));
  res.json({ season: { id: season.id, start: season.startDate, end: season.endDate },
    counted: sw.others.length, beaten: names(sw.beaten), played: names(sw.played), notBeaten: names(sw.notBeaten), notPlayed: names(sw.notPlayed) });
});

/** The switch and its state. Turning it on runs the history credit in the background (no coins except the welcome bonus). */
router.get("/admin/achievements-v2/status", requireAdminSession, async (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ enabled: await isEnabled(), launchedAt: await settings.get(LAUNCHED_KEY), welcomeCoins: WELCOME_COINS, lastSync });
});
router.post("/admin/achievements-v2/enable", requireAdminSession, async (_req, res) => {
  await settings.set(ENABLED_KEY, "true");
  resetClassicsFrozenCache();
  void syncNow();
  res.json({ enabled: true, started: true });
});
router.post("/admin/achievements-v2/disable", requireAdminSession, async (_req, res) => {
  await settings.set(ENABLED_KEY, "false");
  resetClassicsFrozenCache();
  res.json({ enabled: false });
});
router.post("/admin/achievements-v2/sync", requireAdminSession, async (_req, res) => {
  if (!(await isEnabled())) { res.status(409).json({ error: "Achievements v2 is switched off" }); return; }
  res.json({ result: await syncNow() });
});

/** One player's achievements for the page and the profile shelf. Before launch only an admin can preview (worked out live). */
router.get("/achievements-v2/players/:id", async (req, res) => {
  const playerId = Number(req.params.id);
  if (!Number.isInteger(playerId) || playerId <= 0) { res.status(400).json({ error: "Invalid player" }); return; }
  const enabled = await isEnabled();
  const preview = !enabled && req.query.preview === "1" && !!(req.session as { isAdmin?: boolean } | undefined)?.isAdmin;
  if (!enabled && !preview) { res.json({ enabled: false }); return; }
  const exec = db as never;
  const dice = await isFeatureAvailable(FEATURES.DICE_DARTS, !!(req.session as { isAdmin?: boolean } | undefined)?.isAdmin).catch(() => false);
  const states = preview ? await liveStates(exec, playerId) : await storedStates(exec, playerId);
  res.set("Cache-Control", "no-store");
  res.json({ enabled, preview, view: toView(states, await runningSeasonIds(exec), { dice }), recent: preview ? [] : await recentUnlocks(exec, playerId) });
});
/** Whether the new achievements are live (the app hides the page and shelf until they are). */
router.get("/achievements-v2/status", async (req, res) => { res.set("Cache-Control", "no-store"); res.json({ enabled: await isEnabled(), admin: !!(req.session as { isAdmin?: boolean } | undefined)?.isAdmin }); });

/** The signed-in player's new unlocks to celebrate, and marking them shown. */
router.get("/achievements-v2/me/unseen", async (req, res) => {
  const playerId = (req.session as { playerId?: number } | undefined)?.playerId;
  res.set("Cache-Control", "no-store");
  if (!playerId || !(await isEnabled())) { res.json({ unlocks: [] }); return; }
  res.json({ unlocks: await unseenUnlocks(db as never, playerId) });
});
router.post("/achievements-v2/me/seen", async (req, res) => {
  const playerId = (req.session as { playerId?: number } | undefined)?.playerId;
  if (!playerId) { res.status(401).json({ error: "Login required" }); return; }
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 50);
  await markSeen(db as never, playerId, ids);
  res.json({ ok: true });
});
export default router;
