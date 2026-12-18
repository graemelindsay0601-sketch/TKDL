// Loads the hidden skill ranking (rules in lib/skill-rank.ts). Server-side only: there is deliberately
// no route that returns these numbers. Cached for 10 minutes.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { allPlayerCards } from "./player-card-db";
import { skillRanks, type SkillResult } from "./skill-rank";

let cache: { at: number; map: Map<number, number> } | null = null;
export const clearSkillCache = () => { cache = null; };

/** playerId → hidden skill score (0–100, 50 = average). Players with no games sit at 50. */
export async function hiddenSkill(): Promise<Map<number, number>> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.map;
  const players = (await db.execute(sql`SELECT id FROM players`)).rows as { id: number }[];
  const results = (await db.execute(sql`
    SELECT winner_id, loser_id, EXTRACT(EPOCH FROM (now() - played_at)) / 86400 AS days
    FROM matches WHERE played_at > now() - interval '365 days'`)).rows as { winner_id: number; loser_id: number; days: number }[];
  let showdown: typeof results = [];
  try {
    showdown = (await db.execute(sql`
      SELECT winner_id, loser_id, EXTRACT(EPOCH FROM (now() - played_at)) / 86400 AS days
      FROM showdown_games WHERE played_at > now() - interval '365 days'`)).rows as typeof results;
  } catch { /* table not made yet */ }
  const cardOverall = new Map<number, number | null>();
  try {
    for (const c of await allPlayerCards()) {
      const o = Object.values(c.cards).map(x => x?.overall).filter((x): x is number => typeof x === "number");
      cardOverall.set(c.playerId, o.length ? o.reduce((a, b) => a + b, 0) / o.length : null);
    }
  } catch { /* cards are a bonus; results alone still work */ }
  const toResult = (r: { winner_id: number; loser_id: number; days: number }): SkillResult =>
    ({ winnerId: Number(r.winner_id), loserId: Number(r.loser_id), daysAgo: Number(r.days) });
  const rows = skillRanks({ playerIds: players.map(p => Number(p.id)), results: [...results, ...showdown].map(toResult), cardOverall });
  const map = new Map(rows.map(r => [r.playerId, r.score]));
  cache = { at: Date.now(), map };
  return map;
}
