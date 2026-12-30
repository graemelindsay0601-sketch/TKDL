import { sql } from "drizzle-orm";

/**
 * Every Practice game once per person who played it, seen from their side: player1_id is that person,
 * p1_* are their numbers, winner_idx 0 means they won, and session_data.dartLog is their darts.
 *
 * Many pages were written for Player 1 only, so whoever was picked second on the shared device had
 * their darts saved but never shown or counted (Graeme, 29 Dec 2026: Sean's side was blank). Those
 * queries read this instead of practice_sessions and work unchanged:
 *   FROM ${practiceSeats} ps WHERE ps.player1_id = ${id}
 * Filter on player1_id, so each half uses its own index. Bots have no player id, so never appear.
 */
export const practiceSeats = sql`(
  SELECT id, player1_id, player2_id, 1 AS seat, game_type_key, game_type_name, winner_idx, detail, darts_thrown, duration_seconds, created_at, session_data,
    p1_darts, p1_score, p1_180s, p1_checkout_attempts, p1_checkout_hits
  FROM practice_sessions
  UNION ALL
  SELECT id, player2_id, player1_id, 2, game_type_key, game_type_name, 1 - winner_idx, detail, darts_thrown, duration_seconds, created_at,
    (session_data - 'dartLog' - 'p2DartLog') || CASE WHEN session_data ? 'p2DartLog' THEN jsonb_build_object('dartLog', session_data->'p2DartLog') ELSE '{}'::jsonb END,
    p2_darts, p2_score, p2_180s, p2_checkout_attempts, p2_checkout_hits
  FROM practice_sessions WHERE player2_id IS NOT NULL AND player2_id IS DISTINCT FROM player1_id
)`;
