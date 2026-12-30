/** Database side of the Dice Darts records: every finished game, without the dart-by-dart part it doesn't need. */
import { sql } from "drizzle-orm";
import type { DiceGame, DiceSaved } from "./dice-records.ts";

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: Record<string, unknown>[] }> };
export async function loadDiceGames(db: Exec, since?: Date): Promise<DiceGame[]> {
  // The roll-by-roll list is only sent for games from before the counts were kept.
  const rows = (await db.execute(sql`SELECT id, player1_id, player2_id, winner_idx, created_at, session_data->'group' AS grp, session_data->>'winnerId' AS winner_id,
      CASE WHEN session_data->'dice' ? 'counts' THEN (session_data->'dice') - 'rolls' ELSE session_data->'dice' END AS dice
    FROM practice_sessions WHERE game_type_key = 'dice_darts' AND jsonb_typeof(session_data->'dice') = 'object' ${since ? sql`AND created_at >= ${since.toISOString()}::timestamptz` : sql``}`)).rows;
  return rows.flatMap(r => {
    const dice = (typeof r.dice === "string" ? JSON.parse(r.dice) : r.dice) as DiceSaved, grp = typeof r.grp === "string" ? JSON.parse(r.grp) : r.grp;
    if (!dice || !Array.isArray(dice.seats) || r.player1_id === null) return [];
    const group = Array.isArray(grp) ? grp.map((g: { id?: unknown }) => Number(g?.id)) : null;
    const ids: (number | null)[] = group ?? (dice.seats.length === 1 ? [Number(r.player1_id)] : [Number(r.player1_id), r.player2_id === null ? null : Number(r.player2_id)]);
    const w = group ? group.indexOf(Number(r.winner_id)) : r.winner_idx === null ? -1 : Number(r.winner_idx);
    return [{ id: Number(r.id), at: new Date(r.created_at as string), ids, winner: w >= 0 && w < ids.length ? w : null, dice }];
  });
}
