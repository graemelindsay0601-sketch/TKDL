// Profile 2.0 routes.
import { Router } from "express";
import { playerCards, allPlayerCards } from "../lib/player-card-db";
import { personalBests, signatureFinish, lastNight, getShowcase, setShowcase, showcaseOptions, resolveShowcase } from "../lib/profile-extras-db";
import { authedWriteRateLimit } from "../middleware/writeRateLimit";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { calcTier } from "../lib/elo";
import { themesFor, setTheme, wrappedFor } from "../lib/profile-themes-db";
import { masteryFor } from "../lib/card-mastery-db";
import { levelFor, prestigeUp } from "../lib/profile-level-db";
import { awardsForSeason, awardSeasons, playerSeasonAwards } from "../lib/season-awards-db";

const me = (req: any): number | null => (req.session as any)?.playerId ?? null;
const pidOf = (req: any) => { const id = Number(req.params.id); return Number.isInteger(id) && id > 0 ? id : null; };

const router = Router();

router.get("/players/:id/card", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const c = await playerCards(id);
    if (!c) { res.status(404).json({ error: "Player not found" }); return; }
    res.json(c);
  } catch (err) { req.log?.error({ err }, "Player card failed"); res.status(500).json({ error: "Failed to load the player card" }); }
});

router.get("/player-cards", async (req, res): Promise<void> => {
  try { res.json(await allPlayerCards()); }
  catch (err) { req.log?.error({ err }, "Player cards failed"); res.status(500).json({ error: "Failed to load player cards" }); }
});

// Profile 2.0 part 2: Personal Bests, Signature Finish, Last Night, Showcase (one call for the page).
router.get("/players/:id/profile-extras", async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const [bests, signature, latest, items, cards] = await Promise.all([personalBests(id), signatureFinish(id), lastNight(id), getShowcase(id), playerCards(id)]);
    const showcase = await resolveShowcase(id, items, bests, (cards?.cards ?? []) as any);
    res.json({ bests, signature, latest, showcase });
  } catch (err) { req.log?.error({ err }, "Profile extras failed"); res.status(500).json({ error: "Failed to load profile extras" }); }
});

router.get("/players/:id/showcase/options", async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  if (me(req) !== id) { res.status(403).json({ error: "Only you can edit your showcase" }); return; }
  try { res.json(await showcaseOptions(id)); } catch (err) { req.log?.error({ err }, "Showcase options failed"); res.status(500).json({ error: "Failed" }); }
});

router.put("/players/:id/showcase", authedWriteRateLimit, async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  if (me(req) !== id) { res.status(403).json({ error: "Only you can edit your showcase" }); return; }
  try { const r = await setShowcase(id, req.body?.items); if ("error" in r) { res.status(400).json(r); return; } res.json(r); }
  catch (err) { req.log?.error({ err }, "Showcase save failed"); res.status(500).json({ error: "Failed to save" }); }
});

// Compare two players: basics, all four cards, personal bests and their head to head.
router.get("/compare/:a/:b", async (req, res): Promise<void> => {
  const a = Number(req.params.a), b = Number(req.params.b);
  if (![a, b].every(n => Number.isInteger(n) && n > 0) || a === b) { res.status(400).json({ error: "Pick two different players" }); return; }
  try {
    const basics = (await db.execute(sql`SELECT id, name, elo, points, season_wins, season_losses, career_wins, career_losses, current_win_streak, avatar_updated_at
      FROM players WHERE id IN (${a}, ${b})`)).rows as any[];
    if (basics.length < 2) { res.status(404).json({ error: "Player not found" }); return; }
    const side = async (id: number) => {
      const p = basics.find(x => Number(x.id) === id);
      const [cards, bests] = await Promise.all([playerCards(id), personalBests(id)]);
      return { id, name: String(p.name), elo: Number(p.elo), tier: calcTier(Number(p.elo)), points: Number(p.points),
        season: { wins: Number(p.season_wins), losses: Number(p.season_losses) }, career: { wins: Number(p.career_wins), losses: Number(p.career_losses) },
        streak: Number(p.current_win_streak ?? 0), avatarUpdatedAt: p.avatar_updated_at ?? null, cards: cards?.cards ?? [], bests };
    };
    const [A, B] = await Promise.all([side(a), side(b)]);
    const h2h = (await db.execute(sql`SELECT id, winner_id, game_type, played_at, elo_change FROM matches
      WHERE (winner_id = ${a} AND loser_id = ${b}) OR (winner_id = ${b} AND loser_id = ${a}) ORDER BY played_at DESC`)).rows as any[];
    res.json({ a: A, b: B, h2h: {
      aWins: h2h.filter(m => Number(m.winner_id) === a).length, bWins: h2h.filter(m => Number(m.winner_id) === b).length,
      recent: h2h.slice(0, 8).map(m => ({ id: Number(m.id), winnerId: Number(m.winner_id), gameType: String(m.game_type), at: m.played_at })),
    } });
  } catch (err) { req.log?.error({ err }, "Compare failed"); res.status(500).json({ error: "Failed to compare" }); }
});

// Profile themes: everyone can see which is equipped; only the owner sees the picker and saves.
// Card Mastery: peak band per Player Card and the finishes it has earned.
router.get("/players/:id/mastery", async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  try { res.json(await masteryFor(id)); } catch (err) { req.log?.error({ err }, "Mastery failed"); res.status(500).json({ error: "Failed" }); }
});
router.get("/season-awards/seasons", async (req, res): Promise<void> => {
  try { res.json(await awardSeasons()); } catch (err) { req.log?.error({ err }, "Award seasons failed"); res.status(500).json({ error: "Failed" }); }
});
router.get("/seasons/:id/awards", async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  try { const r = await awardsForSeason(id); if (!r) { res.status(404).json({ error: "Season not found" }); return; } res.json(r); }
  catch (err) { req.log?.error({ err }, "Season awards failed"); res.status(500).json({ error: "Failed" }); }
});
router.get("/players/:id/season-awards", async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  try { res.json(await playerSeasonAwards(id)); } catch (err) { req.log?.error({ err }, "Player awards failed"); res.status(500).json({ error: "Failed" }); }
});
router.get("/players/:id/level", async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  try { res.json(await levelFor(id)); } catch (err) { req.log?.error({ err }, "Level failed"); res.status(500).json({ error: "Failed" }); }
});
router.post("/players/:id/prestige", authedWriteRateLimit, async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  if (me(req) !== id) { res.status(403).json({ error: "Only you can prestige" }); return; }
  try { const r = await prestigeUp(id); if ("error" in r) { res.status(400).json(r); return; } res.json(r); }
  catch (err) { req.log?.error({ err }, "Prestige failed"); res.status(500).json({ error: "Failed" }); }
});
router.get("/players/:id/themes", async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  try { res.json(await themesFor(id)); } catch (err) { req.log?.error({ err }, "Themes failed"); res.status(500).json({ error: "Failed" }); }
});
router.put("/players/:id/theme", authedWriteRateLimit, async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  if (me(req) !== id) { res.status(403).json({ error: "Only you can change your theme" }); return; }
  try { const r = await setTheme(id, String(req.body?.theme ?? "")); if ("error" in r) { res.status(400).json(r); return; } res.json(r); }
  catch (err) { req.log?.error({ err }, "Theme save failed"); res.status(500).json({ error: "Failed to save" }); }
});

// Season Wrapped (?season= to pick one; defaults to the latest season they played in).
router.get("/players/:id/wrapped", async (req, res): Promise<void> => {
  const id = pidOf(req); if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const season = req.query.season ? Number(req.query.season) : null;
  try { res.json(await wrappedFor(id, Number.isInteger(season) ? season : null)); }
  catch (err) { req.log?.error({ err }, "Wrapped failed"); res.status(500).json({ error: "Failed to load Season Wrapped" }); }
});

export default router;
