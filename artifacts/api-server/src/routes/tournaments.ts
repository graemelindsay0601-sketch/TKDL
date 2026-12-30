import { Router, type Request, type Response } from "express";
import { asc } from "drizzle-orm";
import { db, gameTypesTable } from "@workspace/db";
import { requireAdminSession } from "../middleware/requireAdminSession";
import { matchSubmitRateLimit } from "../middleware/writeRateLimit";
import { FEATURES, isFeatureAvailable } from "../services/feature-flags-service";
import { tournamentLive } from "../lib/tournament-live";
import { assessTournamentFormat, tournamentEvidenceFor } from "../lib/tournament-format-registry";
import {
  TournamentError, createTournament, setEntries, startTournament, recordResult, resetResult, deleteTournament, setTournamentGame,
  listTournaments, getTournament, getPlayed, getTournamentStats, trophiesFor, playerInFixture,
} from "../lib/tournament-service";

// Tournaments, first release: admin-created, singles, knockout or groups then knockout. Results
// are kept in the tournament only (no league matches, Elo or stats). No spectator mode yet.
// Everything is behind the tournament_creator switch (admin preview until switched on).
const router = Router();
router.use("/admin/tournaments", requireAdminSession);
router.use("/admin/tournament-formats", requireAdminSession);

const isAdmin = (req: Request) => (req.session as any)?.isAdmin === true;
/** A hand-entered score set by set (legs each, side A first): up to 9 sets, 0–9 legs each. Anything else is dropped. */
const setScoresOf = (x: unknown): [number, number][] | null => {
  if (!Array.isArray(x) || x.length < 1 || x.length > 9) return null;
  const ok = x.every(r => Array.isArray(r) && r.length === 2 && r.every(n => Number.isInteger(n) && n >= 0 && n <= 9));
  return ok ? (x as [number, number][]).map(([a, b]) => [a, b]) : null;
};
const enabled = (req: Request) => isFeatureAvailable(FEATURES.TOURNAMENT_CREATOR, isAdmin(req));

/** Run a handler behind the switch, turning TournamentError into its status and message. */
const handle = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response): Promise<void> => {
  try {
    if (!(await enabled(req))) { res.status(404).json({ error: "Not available" }); return; }
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (err) {
    if (err instanceof TournamentError) { res.status(err.status).json({ error: err.message }); return; }
    req.log?.error({ err }, "Tournament request failed");
    res.status(500).json({ error: "Something went wrong" });
  }
};

router.get("/admin/tournament-formats", handle(async () => {
  const gameTypes = await db.select().from(gameTypesTable).orderBy(asc(gameTypesTable.sortOrder));
  const formats = gameTypes.map(g => {
    const evidence = tournamentEvidenceFor({ key: g.key, name: g.name, engine: g.engine, category: g.category, enabled: g.enabled });
    return { key: g.key, name: g.name, engine: g.engine, category: g.category, ...assessTournamentFormat(evidence) };
  });
  return { formats };
}));

// canManage: this session has the admin PIN unlocked, so admin controls work.
router.get("/tournaments", handle(async req => ({ tournaments: await listTournaments(isAdmin(req)), canManage: isAdmin(req) })));
router.get("/tournaments/:id", handle(async req => ({ ...(await getTournament(String(req.params.id), isAdmin(req))), canManage: isAdmin(req) })));
/** A played match or tie, night by night: score, sets and (for nights played from 21 Dec 2026) every leg. */
/** Whole-tournament stats: shown to everyone, as "so far" while the tournament is on. */
router.get("/tournaments/:id/stats", handle(async req => getTournamentStats(String(req.params.id), isAdmin(req))));
router.get("/tournaments/:id/fixtures/:fixtureId/played", handle(async req => getPlayed(String(req.params.id), String(req.params.fixtureId), isAdmin(req))));

/** Result from the scorer. No login needed (the shared tablet), like league match saves; admins can correct. */
router.post("/tournaments/:id/fixtures/:fixtureId/result", matchSubmitRateLimit, handle(async req => {
  const b = req.body ?? {};
  // Typed-in scores need a login and go through player-result (Graeme, 29 Dec 2026); this is only a page loaded before that.
  if (b.entered === true) throw new TournamentError(401, "Refresh the page, then log in to enter a score");
  return recordResult(String(req.params.id), { fixtureId: String(req.params.fixtureId), winner: b.winner, legsA: b.legsA, legsB: b.legsB,
    detail: b.detail, stats: b.stats, bestOf: b.bestOf, key: b.key, source: "scorer", gameKey: b.gameKey ?? null, setsBestOf: b.setsBestOf ?? null, legsPerSet: b.legsPerSet ?? null });
}));

/** A result typed in by one of the two players in the match (logged in), for a night played without the scorer. Clearing one stays admin-only. */
router.post("/tournaments/:id/fixtures/:fixtureId/player-result", matchSubmitRateLimit, handle(async req => {
  const b = req.body ?? {};
  const playerId = Number((req.session as any)?.playerId);
  if (!playerId) throw new TournamentError(401, "Log in to enter a result");
  const by = await playerInFixture(String(req.params.id), String(req.params.fixtureId), playerId);
  if (!by) throw new TournamentError(403, "Only the two players in this match can enter its result");
  return recordResult(String(req.params.id), { fixtureId: String(req.params.fixtureId), winner: b.winner, legsA: b.legsA, legsB: b.legsB,
    detail: typeof b.detail === "string" ? b.detail : `Entered by ${by}`, stats: { enteredBy: by, ...(setScoresOf(b.setScores) ? { setScores: setScoresOf(b.setScores) } : {}) },
    bestOf: b.bestOf, key: b.key, source: "players", gameKey: b.gameKey ?? null, setsBestOf: b.setsBestOf ?? null, legsPerSet: b.legsPerSet ?? null,
    expectNight: b.expectNight ?? null });
}));

/** Tournament trophies for a profile. Empty (not an error) while tournaments are switched off for this viewer. */
/** Spectator mode (behind tournament_live): this tournament's match on the oche right now, if any. Read-only. */
router.get("/tournaments/:id/live", async (req, res) => {
  try {
    res.set("Cache-Control", "private, no-cache");
    if (!(await isFeatureAvailable(FEATURES.TOURNAMENT_LIVE, isAdmin(req)).catch(() => false))) { res.json({ live: null }); return; }
    const { live } = await tournamentLive();
    res.json({ live: live && live.tournament.id === String(req.params.id) ? live : null });
  } catch (err) { req.log?.error({ err }, "Tournament live failed"); res.json({ live: null }); }
});

router.get("/players/:id/tournament-trophies", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || !(await enabled(req))) { res.json({ trophies: [] }); return; }
    res.set("Cache-Control", "no-cache");
    res.json({ trophies: await trophiesFor(id) });
  } catch (err) {
    req.log?.error({ err }, "Tournament trophies failed");
    res.status(500).json({ error: "Something went wrong" });
  }
});

router.post("/admin/tournaments", handle(async req => {
  const b = req.body ?? {};
  const id = await createTournament({ name: b.name, description: b.description, gameTypeKey: b.gameTypeKey, format: b.format,
    settings: b.settings ?? {}, playerIds: b.playerIds ?? [], seedOrder: b.seedOrder }, (req.session as any)?.userId ? String((req.session as any).userId) : null);
  return { id };
}));
router.put("/admin/tournaments/:id/entries", handle(async req => {
  await setEntries(String(req.params.id), req.body?.playerIds ?? [], req.body?.seedOrder);
}));
router.post("/admin/tournaments/:id/start", handle(async req => { await startTournament(String(req.params.id)); }));
router.post("/admin/tournaments/:id/fixtures/:fixtureId/result", handle(async req => {
  const b = req.body ?? {};
  return recordResult(String(req.params.id), { fixtureId: String(req.params.fixtureId), winner: b.winner, legsA: b.legsA, legsB: b.legsB,
    detail: b.detail ?? "Entered by admin", stats: setScoresOf(b.setScores) ? { setScores: setScoresOf(b.setScores) } : null, bestOf: b.bestOf, key: b.key, source: "admin", gameKey: b.gameKey ?? null, setsBestOf: b.setsBestOf ?? null, legsPerSet: b.legsPerSet ?? null,
    expectNight: b.expectNight ?? null });
}));
/** Change the game (fixed, or Players' choice) even while the tournament is running. */
router.put("/admin/tournaments/:id/game", handle(async req => { await setTournamentGame(String(req.params.id), String(req.body?.gameTypeKey ?? "")); }));
router.post("/admin/tournaments/:id/fixtures/:fixtureId/reset", handle(async req => { await resetResult(String(req.params.id), String(req.params.fixtureId)); }));
router.delete("/admin/tournaments/:id", handle(async req => { await deleteTournament(String(req.params.id)); }));

export default router;
