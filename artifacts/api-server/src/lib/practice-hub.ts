/**
 * The profile's Practice tab in one request: headline numbers, form, rivals, games and the latest sessions,
 * all from this player's side whichever side they were picked on (practice-seats.ts).
 */
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { practiceSeats, thrownDarts } from "./practice-seats";
import { practiceModeName } from "./practice-mode-name";

type Row = Record<string, any>;
const PAGE = 15;
const n = (x: unknown) => Number(x ?? 0);
const orNull = (x: unknown) => (x == null ? null : Number(x));

export type HubQuery = { before: number | null; game: string | null; opponent: number | null };

async function sessions(playerId: number, q: HubQuery) {
  // Tour and Master 501 games live on their own pages; a sets match with 60 darts is still one game here.
  const rows = (await db.execute(sql`
    SELECT s.id, s.seat, s.game_type_key, s.game_type_name, gt.name AS gt_name, gt.engine, s.winner_idx, s.detail, s.created_at, s.p1_darts, s.p1_score, s.p1_180s, s.p1_checkout_hits, s.p1_checkout_attempts,
      s.player2_id AS opp_id, o.name AS opp_name, s.session_data->>'opponentName' AS bot, s.session_data->>'shadowPlayerId' AS shadow,
      s.session_data->'group' AS grp, s.session_data->>'winnerId' AS winner_id, s.session_data->'gameStats' AS gs, ${thrownDarts("s")} AS thrown,
      CASE WHEN s.seat = 1 THEN raw.p2_darts ELSE raw.p1_darts END AS od, CASE WHEN s.seat = 1 THEN raw.p2_score ELSE raw.p1_score END AS os
    FROM ${practiceSeats} s JOIN practice_sessions raw ON raw.id = s.id LEFT JOIN players o ON o.id = s.player2_id LEFT JOIN game_types gt ON gt.key = s.game_type_key
    WHERE s.player1_id = ${playerId} AND COALESCE(s.session_data->>'mode', '') NOT IN ('tour', 'master501') AND s.game_type_key <> 'master501'
      ${q.before ? sql`AND s.id < ${q.before}` : sql``} ${q.game ? sql`AND s.game_type_key = ${q.game}` : sql``} ${q.opponent ? sql`AND s.player2_id = ${q.opponent}` : sql``}
    ORDER BY s.id DESC LIMIT ${PAGE + 1}`)).rows as Row[];
  const avg = (d: unknown, s: unknown) => (n(d) > 0 && s != null ? Math.round((n(s) / n(d)) * 30) / 10 : null);
  const list = rows.slice(0, PAGE).map(r => {
    const mine = Array.isArray(r.gs) ? r.gs[r.seat === 2 ? 1 : 0] : null, theirs = Array.isArray(r.gs) ? r.gs[r.seat === 2 ? 0 : 1] : null;
    const mpr = (g: Row | null) => (g?.game === "cricket" && n(g.darts) ? Math.round((n(g.marks) / n(g.darts)) * 300) / 100 : null);
    const group = Array.isArray(r.grp) ? (r.grp as { id: number; name: string }[]) : null;
    return { id: n(r.id), gameKey: r.game_type_key, game: practiceModeName(r.game_type_key, r.gt_name ?? r.game_type_name), x01: r.engine === "X01",
      won: r.winner_idx == null || (!r.opp_id && !r.bot && !r.shadow && !group) ? null : n(r.winner_idx) === 0,
      detail: r.detail ?? null, at: r.created_at, opponentId: orNull(r.opp_id), opponent: r.opp_name ?? r.bot ?? null,
      group: group ? group.map(g => g.name) : null, groupWinner: group?.find(g => Number(g.id) === Number(r.winner_id))?.name ?? null,
      avg: avg(r.p1_darts, r.p1_score), oppAvg: avg(r.od, r.os), mpr: mpr(mine), oppMpr: mpr(theirs), darts: orNull(r.p1_darts) ?? orNull(mine?.darts) ?? orNull(r.thrown), s180: n(r.p1_180s),
      coHits: n(r.p1_checkout_hits), coAttempts: n(r.p1_checkout_attempts) };
  });
  return { sessions: list, more: rows.length > PAGE };
}

export async function practiceHub(playerId: number, q: HubQuery) {
  const page = await sessions(playerId, q);
  if (q.before || q.game || q.opponent) return page;
  const base = sql`FROM ${practiceSeats} s LEFT JOIN game_types gt ON gt.key = s.game_type_key WHERE s.player1_id = ${playerId} AND COALESCE(s.session_data->>'mode', '') NOT IN ('tour', 'master501') AND s.game_type_key <> 'master501'`;
  const x01 = sql`gt.engine = 'X01' AND s.p1_darts > 0 AND s.p1_score IS NOT NULL`;
  const [totals, form, games, rivals] = await Promise.all([
    db.execute(sql`SELECT COUNT(*)::int sessions, COUNT(*) FILTER (WHERE s.player2_id IS NOT NULL)::int played, COUNT(*) FILTER (WHERE s.player2_id IS NOT NULL AND s.winner_idx = 0)::int won,
        COALESCE(SUM(COALESCE(s.p1_darts, ${thrownDarts("s")})), 0)::int darts, COALESCE(SUM(s.p1_180s), 0)::int s180, COALESCE(SUM(s.p1_checkout_hits), 0)::int co_hits, COALESCE(SUM(s.p1_checkout_attempts), 0)::int co_att,
        ROUND(SUM(s.p1_score) FILTER (WHERE ${x01}) * 3.0 / NULLIF(SUM(s.p1_darts) FILTER (WHERE ${x01}), 0), 1) avg,
        MAX(ROUND(s.p1_score * 3.0 / NULLIF(s.p1_darts, 0), 1)) FILTER (WHERE ${x01} AND s.p1_darts >= 9) best,
        COUNT(DISTINCT (s.created_at AT TIME ZONE 'Europe/London')::date)::int days ${base}`),
    db.execute(sql`SELECT * FROM (SELECT s.id, s.created_at, ROUND(s.p1_score * 3.0 / s.p1_darts, 1) avg ${base} AND ${x01} AND s.p1_darts >= 9 ORDER BY s.id DESC LIMIT 20) t ORDER BY id`),
    db.execute(sql`SELECT s.game_type_key, MAX(gt.name) gt_name, MAX(s.game_type_name) saved, COUNT(*)::int sessions, COUNT(*) FILTER (WHERE s.player2_id IS NOT NULL AND s.winner_idx = 0)::int won,
        COUNT(*) FILTER (WHERE s.player2_id IS NOT NULL)::int played ${base} GROUP BY 1 ORDER BY sessions DESC, 1 LIMIT 12`),
    db.execute(sql`SELECT s.player2_id id, MAX(p.name) name, COUNT(*)::int played, COUNT(*) FILTER (WHERE s.winner_idx = 0)::int won
        FROM ${practiceSeats} s JOIN players p ON p.id = s.player2_id WHERE s.player1_id = ${playerId} GROUP BY 1 ORDER BY played DESC, name LIMIT 6`),
  ]);
  const t = totals.rows[0] as Row;
  return { ...page,
    totals: { sessions: n(t.sessions), days: n(t.days), played: n(t.played), won: n(t.won), darts: n(t.darts), s180: n(t.s180), coHits: n(t.co_hits), coAttempts: n(t.co_att), avg: orNull(t.avg), best: orNull(t.best) },
    form: (form.rows as Row[]).map(r => ({ id: n(r.id), at: r.created_at, avg: n(r.avg) })),
    games: (games.rows as Row[]).map(r => ({ key: r.game_type_key, name: practiceModeName(r.game_type_key, r.gt_name ?? r.saved), sessions: n(r.sessions), played: n(r.played), won: n(r.won) })),
    rivals: (rivals.rows as Row[]).map(r => ({ id: n(r.id), name: r.name, played: n(r.played), won: n(r.won) })) };
}
