// The full story of league X01 matches (format, legs, sets, visits): sent by the scorer from now on,
// or rebuilt from the saved darts of older live-scored matches (rules in leg-rebuild.ts). Kept in its
// own table, joined where needed, so nothing that already reads `matches` changes shape.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { logger } from "./logger";
import { rebuildLegs, wonLegDarts, x01Start, type LogDart, type MatchLog } from "./leg-rebuild";

let ready: Promise<unknown> | null = null;
export const ensureMatchLegs = () => (ready ??= (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS match_legs (
    match_id INTEGER PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
    format JSONB,
    legs JSONB NOT NULL,
    winner_leg_darts JSONB NOT NULL,
    loser_leg_darts JSONB NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('scorer', 'rebuilt')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  // A table from an earlier build had no format or legs: add them, and drop rows without legs so
  // they're rebuilt with the full story.
  await db.execute(sql`ALTER TABLE match_legs ADD COLUMN IF NOT EXISTS format JSONB`);
  await db.execute(sql`ALTER TABLE match_legs ADD COLUMN IF NOT EXISTS legs JSONB`);
  await db.execute(sql`DELETE FROM match_legs WHERE legs IS NULL`);
})().catch(e => { ready = null; throw e; }));

export async function saveMatchLog(matchId: number, log: MatchLog): Promise<void> {
  await ensureMatchLegs();
  await db.execute(sql`INSERT INTO match_legs (match_id, format, legs, winner_leg_darts, loser_leg_darts, source)
    VALUES (${matchId}, ${log.format ? JSON.stringify(log.format) : null}::jsonb, ${JSON.stringify(log.legs)}::jsonb,
      ${JSON.stringify(wonLegDarts(log, "W"))}::jsonb, ${JSON.stringify(wonLegDarts(log, "L"))}::jsonb, ${log.source})
    ON CONFLICT (match_id) DO NOTHING`);
}

/** Work out one older match's legs from its saved darts, if it's an X01 game they can be rebuilt for. */
export async function rebuildMatchLegs(matchId: number): Promise<MatchLog | null> {
  const r = (await db.execute(sql`SELECT m.game_type, l.winner_darts, l.loser_darts FROM matches m
    JOIN match_dart_logs l ON l.match_id = m.id WHERE m.id = ${matchId}`)).rows[0] as any;
  const start = r ? x01Start(String(r.game_type)) : null;
  if (!r || !start) return null;
  const log = rebuildLegs(r.winner_darts as LogDart[], r.loser_darts as LogDart[], start);
  if (log) await saveMatchLog(matchId, log);
  return log;
}

/** Fill in legs for older live-scored X01 matches that don't have them yet. Safe to run every start-up. */
export async function backfillMatchLegs(): Promise<{ checked: number; rebuilt: number }> {
  await ensureMatchLegs();
  const ids = (await db.execute(sql`SELECT m.id FROM matches m JOIN match_dart_logs l ON l.match_id = m.id
    LEFT JOIN match_legs ml ON ml.match_id = m.id WHERE ml.match_id IS NULL ORDER BY m.id`).catch(() => ({ rows: [] }))).rows as any[];
  let rebuilt = 0;
  for (const { id } of ids) if (await rebuildMatchLegs(Number(id)).catch(() => null)) rebuilt++;
  logger.info({ checked: ids.length, rebuilt }, "Match legs backfill");
  return { checked: ids.length, rebuilt };
}

/** One match's full log, or null if unknown. */
export async function matchLog(matchId: number): Promise<MatchLog | null> {
  await ensureMatchLegs();
  const r = (await db.execute(sql`SELECT format, legs, source FROM match_legs WHERE match_id = ${matchId}`)).rows[0] as any;
  return r ? { format: r.format ?? null, legs: r.legs, source: r.source } : null;
}
