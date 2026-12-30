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
 *
 * Group games (3 to 8 players) are saved against Player 1 with everyone listed in session_data.group;
 * the third part gives each of the others their game too (played, won or not).
 *
 * Party and group games keep everyone's darts in session_data.throws, [seat, [number, ring][]] per visit;
 * `thrower` is this person's seat in there (thrownDarts below counts them). They are kept apart from dartLog and
 * p1_darts on purpose: those are 501-style darts and feed averages.
 */
export const practiceSeats = sql`(
  SELECT id, player1_id, player2_id, 1 AS seat, 0 AS thrower, game_type_key, game_type_name, winner_idx, detail, darts_thrown, duration_seconds, created_at, session_data,
    p1_darts, p1_score, p1_180s, p1_checkout_attempts, p1_checkout_hits
  FROM practice_sessions
  UNION ALL
  SELECT id, player2_id, player1_id, 2, 1, game_type_key, game_type_name, 1 - winner_idx, detail, darts_thrown, duration_seconds, created_at,
    (session_data - 'dartLog' - 'p2DartLog') || CASE WHEN session_data ? 'p2DartLog' THEN jsonb_build_object('dartLog', session_data->'p2DartLog') ELSE '{}'::jsonb END,
    p2_darts, p2_score, p2_180s, p2_checkout_attempts, p2_checkout_hits
  FROM practice_sessions WHERE player2_id IS NOT NULL AND player2_id IS DISTINCT FROM player1_id
  UNION ALL
  SELECT s.id, (g.v->>'id')::int, NULL::int, 3, (g.at - 1)::int, s.game_type_key, s.game_type_name, CASE WHEN (s.session_data->>'winnerId')::int = (g.v->>'id')::int THEN 0 ELSE 1 END,
    s.detail, s.darts_thrown, s.duration_seconds, s.created_at, s.session_data - 'dartLog' - 'p2DartLog',
    NULL::int, NULL::int, 0, 0, 0
  FROM practice_sessions s CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.session_data->'group') = 'array' THEN s.session_data->'group' ELSE '[]'::jsonb END) WITH ORDINALITY g(v, at)
  WHERE s.session_data ? 'group' AND (g.v->>'id') ~ '^[0-9]{1,9}$' AND (g.v->>'id')::int IS DISTINCT FROM s.player1_id AND (g.v->>'id')::int IS DISTINCT FROM s.player2_id
)`;

/** How many darts this person threw in a party or group game, from session_data.throws; null when there are none kept. `ps` is the practiceSeats alias. */
export const thrownDarts = (ps: string) => sql.raw(`(SELECT SUM(jsonb_array_length(t.v->1))::int
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${ps}.session_data->'throws') = 'array' THEN ${ps}.session_data->'throws' ELSE '[]'::jsonb END) t(v)
  WHERE jsonb_typeof(t.v->1) = 'array' AND t.v->>0 = ${ps}.thrower::text)`);
