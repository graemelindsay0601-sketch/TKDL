// Head-to-head in depth: loads the two players' singles meetings that have recorded legs.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { h2hDepth, type DepthLeg, type H2HDepth } from "./h2h-depth";

export async function loadH2HDepth(p1: number, p2: number): Promise<H2HDepth & { totalMatches: number }> {
  const rows = (await db.execute(sql`
    SELECT m.id, m.winner_id, m.loser_id, ml.legs
    FROM matches m LEFT JOIN match_legs ml ON ml.match_id = m.id
    WHERE m.game_type NOT LIKE 'team_%' AND m.game_type <> 'multi_killer'
      AND ((m.winner_id = ${p1} AND m.loser_id = ${p2}) OR (m.winner_id = ${p2} AND m.loser_id = ${p1}))
    ORDER BY m.played_at, m.id`).catch(() => ({ rows: [] }))).rows as any[];
  const depth = h2hDepth(p1, p2, rows.map(r => ({ matchId: Number(r.id), winnerId: Number(r.winner_id), loserId: Number(r.loser_id),
    legs: Array.isArray(r.legs) ? (r.legs as DepthLeg[]) : [] })));
  return { ...depth, totalMatches: rows.length };
}
