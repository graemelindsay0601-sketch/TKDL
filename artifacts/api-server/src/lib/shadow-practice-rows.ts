/**
 * The Practice games that feed a player's (live) Shadow.
 *
 * A two-player Practice game counts for both players, whoever was logged in and whichever side they
 * were on (Graeme's call, 20 Dec 2026): Player 2's darts used to be ignored, so someone picked on a
 * shared device never built a Shadow. Bot games have no Player 2, so a bot's darts never count.
 *
 * Because a name picked on a shared device isn't proof of who threw, an admin can take a game out of
 * one player's Shadow (shadow_removed_sessions). Removing it changes nothing else: the game stays in
 * Practice history and stats.
 */
import { sql, type SQL } from "drizzle-orm";
import { db } from "@workspace/db";

export async function ensureShadowRemovals(): Promise<void> {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_removed_sessions (
    session_id INTEGER NOT NULL, player_id INTEGER NOT NULL, removed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    removed_by TEXT, PRIMARY KEY (session_id, player_id))`);
}

/**
 * One row per Practice game this player threw in, seen from their side: the columns are named
 * p1_* whichever side they were on, so a query written for Player 1 works unchanged.
 * Use as: FROM ${shadowPracticeRows(id)} ps
 */
export function shadowPracticeRows(playerId: number): SQL {
  return sql`(
    SELECT s.id, s.created_at, s.game_type_key, s.game_type_name, s.session_data,
      s.p1_darts, s.p1_score, s.p1_180s, s.p1_checkout_hits, s.p1_checkout_attempts, s.session_data->'dartLog' AS dart_log
    FROM practice_sessions s WHERE s.player1_id = ${playerId}
      AND NOT EXISTS (SELECT 1 FROM shadow_removed_sessions r WHERE r.session_id = s.id AND r.player_id = ${playerId})
    UNION ALL
    SELECT s.id, s.created_at, s.game_type_key, s.game_type_name, s.session_data,
      s.p2_darts, s.p2_score, s.p2_180s, s.p2_checkout_hits, s.p2_checkout_attempts, s.session_data->'p2DartLog'
    FROM practice_sessions s WHERE s.player2_id = ${playerId} AND s.player1_id IS DISTINCT FROM ${playerId}
      AND NOT EXISTS (SELECT 1 FROM shadow_removed_sessions r WHERE r.session_id = s.id AND r.player_id = ${playerId})
  )`;
}
