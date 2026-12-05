// Match of the week: loads last week's singles matches (Monday to Sunday, UK time) and picks one.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { pickMatchOfTheWeek, type MotwLeg, type MotwPick } from "./match-of-the-week";

type Shown = Omit<MotwPick, "legs">;
export type MotwView = { weekStart: string; weekEnd: string; pick: Shown | null; runnersUp: Shown[] };
const shown = ({ legs: _legs, ...rest }: MotwPick): Shown => rest;

const SINGLES = sql`m.game_type NOT LIKE 'team_%' AND m.game_type <> 'multi_killer'`;

let cache: { key: string; at: number; view: MotwView } | null = null;

export async function matchOfTheWeek(): Promise<MotwView> {
  const w = (await db.execute(sql`
    SELECT ((date_trunc('week', NOW() AT TIME ZONE 'Europe/London') - interval '7 days') AT TIME ZONE 'Europe/London') AS s,
           (date_trunc('week', NOW() AT TIME ZONE 'Europe/London') AT TIME ZONE 'Europe/London') AS e`)).rows[0] as { s: string | Date; e: string | Date };
  const start = new Date(w.s).toISOString(), end = new Date(w.e).toISOString();
  if (cache && cache.key === start && Date.now() - cache.at < 10 * 60_000) return cache.view;
  const rows = (await db.execute(sql`
    SELECT m.id, m.played_at, m.winner_id, m.winner_name, m.loser_id, m.loser_name, m.elo_change, m.was_upset_win,
           COALESCE(m.winner_180s, 0) w180, COALESCE(m.loser_180s, 0) l180, ml.legs
    FROM matches m LEFT JOIN match_legs ml ON ml.match_id = m.id
    WHERE ${SINGLES} AND m.played_at >= ${start} AND m.played_at < ${end}`).catch(() =>
    db.execute(sql`
    SELECT m.id, m.played_at, m.winner_id, m.winner_name, m.loser_id, m.loser_name, m.elo_change, m.was_upset_win,
           COALESCE(m.winner_180s, 0) w180, COALESCE(m.loser_180s, 0) l180, NULL::jsonb legs
    FROM matches m WHERE ${SINGLES} AND m.played_at >= ${start} AND m.played_at < ${end}`))).rows as any[];
  const picked = pickMatchOfTheWeek(rows.map(r => ({
    matchId: Number(r.id), at: new Date(r.played_at).toISOString(),
    winnerId: Number(r.winner_id), winnerName: r.winner_name, loserId: Number(r.loser_id), loserName: r.loser_name,
    eloChange: Number(r.elo_change) || 0, upset: r.was_upset_win === true, w180: Number(r.w180), l180: Number(r.l180),
    legs: Array.isArray(r.legs) ? (r.legs as MotwLeg[]) : null,
  })));
  const view: MotwView = { weekStart: start, weekEnd: end, pick: picked ? shown(picked.pick) : null, runnersUp: (picked?.runnersUp ?? []).map(shown) };
  cache = { key: start, at: Date.now(), view };
  return view;
}
