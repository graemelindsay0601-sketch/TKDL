import { sql } from "drizzle-orm";
import { db } from "@workspace/db";

/**
 * Late joiners: players the admin lets into a Singles season after it started.
 *
 * - The admin picks their starting points (and can add them to a Doubles team with a free 3rd seat, and a Shift Wars team).
 * - For that season they show a "Late joiner" badge, can't be Singles champion, and any points anyone wins or loses
 *   against them are left out of the title race ("title points"). The table itself still shows real points.
 * - It only lasts that season: rows are tied to the season, so the monthly reset ends it.
 */

let ensured: Promise<void> | null = null;
export function ensureLateJoinersTable(): Promise<void> {
  ensured ??= db.execute(sql`
    CREATE TABLE IF NOT EXISTS late_joiners (
      season_id    INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
      player_id    INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      start_points INTEGER NOT NULL,
      joined_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (season_id, player_id)
    )`).then(() => undefined).catch(e => { ensured = null; throw e; });
  return ensured;
}

type Exec = { execute: typeof db.execute };

export async function activeSinglesSeasonId(x: Exec = db): Promise<number | null> {
  const r = (await x.execute(sql`SELECT id FROM seasons WHERE is_active = true AND COALESCE(league_type, 'singles') = 'singles' ORDER BY id DESC LIMIT 1`)).rows[0] as { id: number } | undefined;
  return r ? Number(r.id) : null;
}

export async function lateJoinersFor(seasonId: number, x: Exec = db): Promise<{ playerId: number; startPoints: number; joinedAt: string }[]> {
  await ensureLateJoinersTable();
  const rows = (await x.execute(sql`SELECT player_id, start_points, joined_at FROM late_joiners WHERE season_id = ${seasonId} ORDER BY joined_at`)).rows as { player_id: number; start_points: number; joined_at: string }[];
  return rows.map(r => ({ playerId: Number(r.player_id), startPoints: Number(r.start_points), joinedAt: String(r.joined_at) }));
}

import { pointsFromLateJoiners, type SingleRow, type TeamRow } from "./late-joiners-calc";
export { pointsFromLateJoiners, type SingleRow, type TeamRow };

/** Title points for every player this season: points minus whatever came from games against late joiners. */
export async function titleAdjustments(seasonId: number, x: Exec = db): Promise<{ late: Set<number>; adj: Map<number, number> }> {
  const late = new Set((await lateJoinersFor(seasonId, x)).map(r => r.playerId));
  if (!late.size) return { late, adj: new Map() };
  const singles = ((await x.execute(sql`
    SELECT m.winner_id, m.loser_id, m.stake FROM matches m
    WHERE m.season_id = ${seasonId} AND NOT EXISTS (SELECT 1 FROM match_participants mp WHERE mp.match_id = m.id)`)).rows as { winner_id: number; loser_id: number; stake: number }[])
    .map(r => ({ winnerId: Number(r.winner_id), loserId: Number(r.loser_id), stake: Number(r.stake) }));
  const team = ((await x.execute(sql`
    SELECT mp.match_id, mp.player_id, mp.team, mp.points_delta FROM match_participants mp
    JOIN matches m ON m.id = mp.match_id WHERE m.season_id = ${seasonId}`)).rows as { match_id: number; player_id: number; team: string; points_delta: number }[])
    .map(r => ({ matchId: Number(r.match_id), playerId: Number(r.player_id), team: (r.team === "winner" ? "winner" : "loser") as "winner" | "loser", pointsDelta: Number(r.points_delta) }));
  return { late, adj: pointsFromLateJoiners(late, singles, team) };
}
