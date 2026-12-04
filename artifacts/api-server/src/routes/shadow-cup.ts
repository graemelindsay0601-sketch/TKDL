import { Router } from "express";
import { authedWriteRateLimit } from "../middleware/writeRateLimit";
import { currentCup, cupMatch } from "../lib/shadow-cup-db";
import { shadowSlayers } from "../lib/shadow-duels";
import { ladderTable, ladderMatch } from "../lib/shadow-ladder-db";
import { isFeatureAvailable, FEATURES } from "../services/feature-flags-service";
import { ghostRecord, recordGhostRun, todaysGhost } from "../lib/shadow-ghost-run-db";
import { unlockDarts } from "../lib/shadow-profile-db";
import { UNLOCK_DARTS } from "../lib/shadow-profile";
import { bountyLeg, bountyView, recordHunt, voidClaim } from "../lib/shadow-bounty-db";
import { requireAdminSession } from "../middleware/requireAdminSession";
import { monthlyReport, monthStats, prevMonth } from "../lib/shadow-monthly-report";
import { loggedDarts } from "../lib/shadow-profile-db";
import { londonDay } from "../lib/shadow-ghost-run";
import { doublesView, saveDoubles } from "../lib/shadow-doubles-db";
import { predictionsView } from "../lib/shadow-predictions-db";
import { mirrorView, takeOver } from "../lib/shadow-mirror-db";
import { recordRehearsal, rehearsalHistory, rehearsalOpponents, rehearsalShadow } from "../lib/shadow-rehearsal-db";
import { createHaunt, hauntsFor, hauntRecord, legendsList, currentPossession, exorcise } from "../lib/shadow-extras-db";

const router = Router();
const me = (req: any): number | null => (req.session as any)?.playerId ?? null;

router.get("/shadow-cup", async (_req, res): Promise<void> => {
  res.json(await currentCup().catch(() => null));
});

router.get("/shadow-cup/matches/:id", async (req, res): Promise<void> => {
  const m = await cupMatch(Number(req.params.id)).catch(() => null);
  if (!m) { res.status(404).json({ error: "Not available yet" }); return; }
  res.json(m);
});

router.get("/shadow-bot/slayers", async (_req, res): Promise<void> => {
  res.json(await shadowSlayers().catch(() => []));
});

// ── Shadow Ladder ──
router.get("/shadow-ladder", async (_req, res): Promise<void> => {
  res.json(await ladderTable().catch(() => ({ night: null, rows: [] })));
});
router.get("/shadow-ladder/matches/:id", async (req, res): Promise<void> => {
  const m = await ladderMatch(Number(req.params.id)).catch(() => null);
  if (!m) { res.status(404).json({ error: "Not found" }); return; }
  res.json(m);
});

// ── Ghost Run: one leg against your own Shadow (behind its feature switch) ──
const ghostOn = (req: any) => isFeatureAvailable(FEATURES.SHADOW_GHOST_RUN, (req.session as any)?.isAdmin === true);
router.get("/shadow-ghost-run", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await ghostOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  try {
    const t = await todaysGhost(id);
    if ("locked" in t) { res.json({ locked: true, darts: t.darts, needed: t.needed }); return; }
    res.json({ locked: false, day: t.day, ghost: t.ghost, record: await ghostRecord(id, t.day) });
  } catch (err) { req.log.error({ err }, "Ghost Run read failed"); res.status(503).json({ error: "Could not load your ghost" }); }
});
router.post("/shadow-ghost-run/result", authedWriteRateLimit, async (req, res): Promise<void> => {
  if (!(await ghostOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  const { visits, lastDarts } = (req.body ?? {}) as { visits?: unknown; lastDarts?: unknown };
  if (!Array.isArray(visits) || typeof lastDarts !== "number") { res.status(400).json({ error: "visits and lastDarts required" }); return; }
  try {
    const r = await recordGhostRun(id, visits as number[], lastDarts);
    if ("error" in r) { res.status(r.status).json({ error: r.error }); return; }
    res.json(r);
  } catch (err) { req.log.error({ err }, "Ghost Run save failed"); res.status(503).json({ error: "Could not save your run" }); }
});

// ── Haunt a friend ──
router.get("/shadow-haunts", async (req, res): Promise<void> => {
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  res.json(await hauntsFor(id));
});
router.post("/shadow-haunts", authedWriteRateLimit, async (req, res): Promise<void> => {
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  const r = await createHaunt(id, Number(req.body?.targetId));
  if (r.error) { res.status(400).json({ error: r.error }); return; }
  res.status(201).json(r);
});
router.get("/players/:id/haunt-record", async (req, res): Promise<void> => {
  res.json(await hauntRecord(Number(req.params.id)).catch(() => ({ won: 0, lost: 0, victims: [] })));
});

// ── Legend shadows ──
router.get("/shadow-legends", async (req, res): Promise<void> => {
  res.json(await legendsList(me(req)).catch(() => []));
});

// ── Possession ──
router.get("/shadow-possession", async (_req, res): Promise<void> => {
  res.json(await currentPossession().catch(() => null));
});
router.post("/shadow-possession/exorcise", authedWriteRateLimit, async (req, res): Promise<void> => {
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  const r = await exorcise(id, String(req.body?.week ?? ""), String(req.body?.boss ?? "a boss"));
  if ("error" in r) { res.status(400).json(r); return; }
  res.json(r);
});

// ── Rehearsal: a warm-up leg against your next opponent's Shadow (behind its feature switch) ──
const rehearsalOn = (req: any) => isFeatureAvailable(FEATURES.SHADOW_REHEARSAL, (req.session as any)?.isAdmin === true);
router.get("/shadow-rehearsal", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await rehearsalOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  try {
    const mine = await unlockDarts(id);
    if (mine.total < UNLOCK_DARTS) { res.json({ locked: true, darts: mine.total, needed: UNLOCK_DARTS }); return; }
    const [opponents, history] = await Promise.all([rehearsalOpponents(id), rehearsalHistory(id)]);
    res.json({ locked: false, opponents, history });
  } catch (err) { req.log.error({ err }, "Rehearsal read failed"); res.status(503).json({ error: "Could not load rehearsals" }); }
});
router.get("/shadow-rehearsal/:opponentId", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await rehearsalOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  try {
    const t = await rehearsalShadow(id, Number(req.params.opponentId));
    if ("error" in t) { res.status(t.status).json({ error: t.error }); return; }
    res.json(t);
  } catch (err) { req.log.error({ err }, "Rehearsal shadow failed"); res.status(503).json({ error: "Could not load their Shadow" }); }
});
router.post("/shadow-rehearsal/:opponentId/result", authedWriteRateLimit, async (req, res): Promise<void> => {
  if (!(await rehearsalOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  const { visits, lastDarts } = (req.body ?? {}) as { visits?: unknown; lastDarts?: unknown };
  if (!Array.isArray(visits) || typeof lastDarts !== "number") { res.status(400).json({ error: "visits and lastDarts required" }); return; }
  try {
    const r = await recordRehearsal(id, Number(req.params.opponentId), visits as number[], lastDarts);
    if ("error" in r) { res.status(r.status).json({ error: r.error }); return; }
    res.json(r);
  } catch (err) { req.log.error({ err }, "Rehearsal save failed"); res.status(503).json({ error: "Could not save your rehearsal" }); }
});

// ── Shadow Bounty: the week's strongest Shadow; first to beat it claims it (behind its feature switch) ──
const bountyOn = (req: any) => isFeatureAvailable(FEATURES.SHADOW_BOUNTY, (req.session as any)?.isAdmin === true);
router.get("/shadow-bounty", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await bountyOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  try { res.json({ ...(await bountyView(id)), canVoid: (req.session as any)?.isAdmin === true }); }
  catch (err) { req.log.error({ err }, "Bounty read failed"); res.status(503).json({ error: "Could not load the bounty" }); }
});
router.post("/admin/shadow-bounty/:week/void", requireAdminSession, async (req, res): Promise<void> => {
  try {
    const week = String(req.params.week);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) { res.status(400).json({ error: "Bad week" }); return; }
    const r = await voidClaim(week);
    req.log.info({ week, removed: r.removed }, "Shadow Bounty claim removed by admin");
    res.json(r);
  } catch (err) { req.log.error({ err }, "Bounty void failed"); res.status(503).json({ error: "Could not remove the claim" }); }
});
router.get("/shadow-bounty/leg", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await bountyOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  try {
    const t = await bountyLeg(id);
    if ("error" in t) { res.status(t.status).json({ error: t.error }); return; }
    res.json(t);
  } catch (err) { req.log.error({ err }, "Bounty leg failed"); res.status(503).json({ error: "Could not load the bounty" }); }
});
router.post("/shadow-bounty/result", authedWriteRateLimit, async (req, res): Promise<void> => {
  if (!(await bountyOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  const { visits, lastDarts } = (req.body ?? {}) as { visits?: unknown; lastDarts?: unknown };
  if (!Array.isArray(visits) || typeof lastDarts !== "number") { res.status(400).json({ error: "visits and lastDarts required" }); return; }
  try {
    const r = await recordHunt(id, visits as number[], lastDarts);
    if ("error" in r) { res.status(r.status).json({ error: r.error }); return; }
    res.json(r);
  } catch (err) { req.log.error({ err }, "Bounty save failed"); res.status(503).json({ error: "Could not save your hunt" }); }
});

// ── Monthly Shadow Report: how your Shadow changed last month, measured darts only (behind its switch) ──
const reportOn = (req: any) => isFeatureAvailable(FEATURES.SHADOW_MONTHLY_REPORT, (req.session as any)?.isAdmin === true);
router.get("/shadow-monthly-report", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await reportOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  try {
    const thisMonth = londonDay().slice(0, 7), latest = prevMonth(thisMonth);
    // Any of the last 12 complete months; the latest by default.
    const months: string[] = []; for (let m = latest; months.length < 12; m = prevMonth(m)) months.push(m);
    const ask = typeof req.query.month === "string" ? req.query.month : latest;
    const month = months.includes(ask) ? ask : latest;
    const darts = await loggedDarts(id);
    res.json({ report: monthlyReport(darts, month), months, thisMonthSoFar: monthStats(darts, thisMonth).darts });
  } catch (err) { req.log.error({ err }, "Monthly Shadow Report failed"); res.status(503).json({ error: "Could not build your report" }); }
});

// ── Shadow Doubles: you and a teammate's Shadow against a pair of Shadows (behind its switch) ──
const doublesOn = (req: any) => isFeatureAvailable(FEATURES.SHADOW_DOUBLES, (req.session as any)?.isAdmin === true);
router.get("/shadow-doubles", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await doublesOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  try { res.json(await doublesView(id)); }
  catch (err) { req.log.error({ err }, "Shadow Doubles read failed"); res.status(503).json({ error: "Could not load Shadow Doubles" }); }
});
router.post("/shadow-doubles/result", authedWriteRateLimit, async (req, res): Promise<void> => {
  if (!(await doublesOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  try {
    const r = await saveDoubles(id, req.body ?? {});
    if ("error" in r) { res.status(400).json(r); return; }
    res.json(r);
  } catch (err) { req.log.error({ err }, "Shadow Doubles save failed"); res.status(503).json({ error: "Could not save that result" }); }
});

// ── Shadow Predictions: the Shadows play out this week's regular pairings (behind its switch) ──
const predictionsOn = (req: any) => isFeatureAvailable(FEATURES.SHADOW_PREDICTIONS, (req.session as any)?.isAdmin === true);
router.get("/shadow-predictions", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await predictionsOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  try { res.json(await predictionsView()); }
  catch (err) { req.log.error({ err }, "Shadow Predictions failed"); res.status(503).json({ error: "Could not load the predictions" }); }
});

// ── Mirror Season: every Shadow plays the month's round robin; step in for your own matches (behind its switch) ──
const mirrorOn = (req: any) => isFeatureAvailable(FEATURES.SHADOW_MIRROR_SEASON, (req.session as any)?.isAdmin === true);
router.get("/shadow-mirror", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!(await mirrorOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  try { res.json(await mirrorView(id)); }
  catch (err) { req.log.error({ err }, "Mirror Season read failed"); res.status(503).json({ error: "Could not load Mirror Season" }); }
});
router.post("/shadow-mirror/:fixtureId/take-over", authedWriteRateLimit, async (req, res): Promise<void> => {
  if (!(await mirrorOn(req))) { res.status(404).json({ error: "Not available" }); return; }
  const id = me(req); if (!id) { res.status(401).json({ error: "Login required" }); return; }
  try {
    const r = await takeOver(id, Number(req.params.fixtureId), Number(req.body?.legsFor), Number(req.body?.legsAgainst));
    if ("error" in r) { res.status(r.status).json({ error: r.error }); return; }
    res.json(r);
  } catch (err) { req.log.error({ err }, "Mirror Season take-over failed"); res.status(503).json({ error: "Could not save that result" }); }
});

export default router;
