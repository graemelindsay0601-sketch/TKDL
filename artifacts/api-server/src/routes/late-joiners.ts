import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@workspace/db";
import { requireAdminSession } from "../middleware/requireAdminSession";
import { logAdminAction } from "../lib/adminAudit";
import { activeSinglesSeasonId, ensureLateJoinersTable, lateJoinersFor } from "../lib/late-joiners";

/**
 * Late joiners (see lib/late-joiners.ts). Admin: let a player into this month's Singles on points the admin picks,
 * optionally onto a Doubles team with a free 3rd seat and a Shift Wars team. Public: who's a late joiner this month.
 */
const router: IRouter = Router();
const rows = async <T,>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];

/** Public: this month's late joiners (for the badge). */
router.get("/late-joiners", async (_req, res) => {
  try {
    const sid = await activeSinglesSeasonId();
    res.set("Cache-Control", "no-store");
    res.json({ seasonId: sid, players: sid ? await lateJoinersFor(sid) : [] });
  } catch { res.json({ seasonId: null, players: [] }); }
});

/** Admin: everything the join screen needs. */
router.get("/admin/late-joiners", requireAdminSession, async (_req, res) => {
  await ensureLateJoinersTable();
  const sid = await activeSinglesSeasonId();
  const players = await rows<{ id: number; name: string; is_active: boolean; status: string; points: number; shift_wars_team_id: number | null }>(
    sql`SELECT id, name, is_active, status, points, shift_wars_team_id FROM players ORDER BY name`);
  const active = players.filter(p => p.is_active).map(p => Number(p.points));
  const doublesSeason = (await rows<{ id: number }>(sql`SELECT id FROM seasons WHERE is_active = true AND league_type = 'doubles' ORDER BY id DESC LIMIT 1`))[0];
  const doublesTeams = doublesSeason ? await rows<{ id: number; team_name: string; player1_id: number; player2_id: number; player3_id: number | null; points: number }>(
    sql`SELECT id, team_name, player1_id, player2_id, player3_id, points FROM doubles_teams WHERE season_id = ${doublesSeason.id} ORDER BY team_name`) : [];
  const shiftTeams = await rows<{ id: number; name: string }>(sql`SELECT id, name FROM shift_wars_teams ORDER BY name`);
  const inDoubles = new Set(doublesTeams.flatMap(t => [t.player1_id, t.player2_id, t.player3_id]).filter(Boolean).map(Number));
  res.set("Cache-Control", "no-store");
  res.json({
    seasonId: sid,
    lateJoiners: sid ? await lateJoinersFor(sid) : [],
    players: players.map(p => ({ id: Number(p.id), name: p.name, isActive: !!p.is_active, status: p.status, points: Number(p.points),
      shiftWarsTeamId: p.shift_wars_team_id == null ? null : Number(p.shift_wars_team_id), inDoubles: inDoubles.has(Number(p.id)) })),
    suggest: {
      seasonStart: 25,
      average: active.length ? Math.round(active.reduce((a, b) => a + b, 0) / active.length) : 25,
      lowest: active.some(n => n > 0) ? Math.min(...active.filter(n => n > 0)) : 25,
    },
    doublesTeams: doublesTeams.map(t => ({ id: Number(t.id), name: t.team_name, points: Number(t.points), hasSpace: t.player3_id == null })),
    shiftWarsTeams: shiftTeams.map(t => ({ id: Number(t.id), name: t.name })),
  });
});

const JoinBody = z.object({
  playerId: z.number().int().positive(),
  points: z.number().int().min(1).max(10000),
  doublesTeamId: z.number().int().positive().nullable().optional(),
  shiftWarsTeamId: z.number().int().positive().nullable().optional(),
});

/** Admin: let a player in. Sets them active on the chosen points and marks them a late joiner for this month. */
router.post("/admin/late-joiners", requireAdminSession, async (req, res) => {
  const parsed = JoinBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Pick a player and their starting points" }); return; }
  const { playerId, points, doublesTeamId, shiftWarsTeamId } = parsed.data;
  await ensureLateJoinersTable();
  const sid = await activeSinglesSeasonId();
  if (!sid) { res.status(400).json({ error: "There's no Singles season running" }); return; }
  try {
    const result = await db.transaction(async tx => {
      const [p] = (await tx.execute(sql`SELECT id, name FROM players WHERE id = ${playerId} FOR UPDATE`)).rows as { id: number; name: string }[];
      if (!p) throw new Error("Player not found");
      // Their season record comes from this season's matches (usually none yet), not whatever an old month left behind.
      const [c] = (await tx.execute(sql`SELECT COUNT(*) FILTER (WHERE winner_id = ${playerId})::int w, COUNT(*) FILTER (WHERE loser_id = ${playerId})::int l
        FROM matches WHERE season_id = ${sid}`)).rows as { w: number; l: number }[];
      await tx.execute(sql`UPDATE players SET is_active = true, status = 'ACTIVE', points = ${points}, peak_points = ${points},
        season_wins = ${c.w}, season_losses = ${c.l}, season_games_played = ${c.w + c.l} WHERE id = ${playerId}`);
      await tx.execute(sql`INSERT INTO late_joiners (season_id, player_id, start_points) VALUES (${sid}, ${playerId}, ${points})
        ON CONFLICT (season_id, player_id) DO UPDATE SET start_points = EXCLUDED.start_points`);
      let doubles: string | null = null;
      if (doublesTeamId) {
        const [t] = (await tx.execute(sql`SELECT dt.id, dt.team_name, dt.player1_id, dt.player2_id, dt.player3_id FROM doubles_teams dt
          JOIN seasons s ON s.id = dt.season_id AND s.is_active = true AND s.league_type = 'doubles' WHERE dt.id = ${doublesTeamId} FOR UPDATE`)).rows as
          { id: number; team_name: string; player1_id: number; player2_id: number; player3_id: number | null }[];
        if (!t) throw new Error("That Doubles team isn't in this month's Doubles");
        if (t.player3_id != null) throw new Error(`${t.team_name} already has three players`);
        const already = (await tx.execute(sql`SELECT 1 FROM doubles_teams WHERE season_id = (SELECT season_id FROM doubles_teams WHERE id = ${doublesTeamId})
          AND ${playerId} IN (player1_id, player2_id, COALESCE(player3_id, 0)) LIMIT 1`)).rows.length > 0;
        if (already) throw new Error(`${p.name} is already on a Doubles team this month`);
        await tx.execute(sql`UPDATE doubles_teams SET player3_id = ${playerId} WHERE id = ${doublesTeamId}`);
        doubles = t.team_name;
      }
      let shift: string | null = null;
      if (shiftWarsTeamId) {
        const [t] = (await tx.execute(sql`SELECT id, name FROM shift_wars_teams WHERE id = ${shiftWarsTeamId}`)).rows as { id: number; name: string }[];
        if (!t) throw new Error("Shift Wars team not found");
        await tx.execute(sql`UPDATE players SET shift_wars_team_id = ${shiftWarsTeamId} WHERE id = ${playerId}`);
        shift = t.name;
      }
      return { name: p.name, doubles, shift };
    });
    void logAdminAction(req, "player.late_join", "player", playerId, { playerName: result.name, seasonId: sid, points, doublesTeam: result.doubles, shiftWarsTeam: result.shift });
    res.json({ ok: true, ...result, points });
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : "Couldn't add them" });
  }
});

/** Admin: take the late-joiner mark off (badge and title rule). Points and teams stay as they are. */
router.delete("/admin/late-joiners/:playerId", requireAdminSession, async (req, res) => {
  const playerId = Number(req.params.playerId);
  const sid = await activeSinglesSeasonId();
  if (!sid || !Number.isInteger(playerId)) { res.status(400).json({ error: "Nothing to remove" }); return; }
  await ensureLateJoinersTable();
  await db.execute(sql`DELETE FROM late_joiners WHERE season_id = ${sid} AND player_id = ${playerId}`);
  void logAdminAction(req, "player.late_join_removed", "player", playerId, { seasonId: sid });
  res.json({ ok: true });
});

export default router;
