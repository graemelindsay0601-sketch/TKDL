// Legs of league X01 matches: sent by the scorer from now on, or rebuilt from the saved darts of
// older live-scored matches (rules in leg-rebuild.ts). Kept in their own table, joined where needed,
// so nothing that already reads `matches` changes shape.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { logger } from "./logger";
import { rebuildLegs, x01Start, type LegsDetail, type LogDart, type MatchFormat } from "./leg-rebuild";
export { validFormat, type MatchFormat } from "./leg-rebuild";

let ready: Promise<unknown> | null = null;
export const ensureMatchLegs = () => (ready ??= db.execute(sql`CREATE TABLE IF NOT EXISTS match_legs (
  match_id INTEGER PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
  winner_leg_darts JSONB NOT NULL,
  loser_leg_darts JSONB NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('scorer', 'rebuilt')),
  format JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`).catch(e => { ready = null; throw e; }));

export async function saveMatchLegs(matchId: number, d: LegsDetail, format: MatchFormat | null = null): Promise<void> {
  await ensureMatchLegs();
  await db.execute(sql`INSERT INTO match_legs (match_id, winner_leg_darts, loser_leg_darts, source, format)
    VALUES (${matchId}, ${JSON.stringify(d.winner.legDarts)}::jsonb, ${JSON.stringify(d.loser.legDarts)}::jsonb, ${d.source}, ${format ? JSON.stringify(format) : null}::jsonb)
    ON CONFLICT (match_id) DO NOTHING`);
}

/** Work out one match's legs from its saved darts, if it's an X01 game they can be rebuilt for. */
export async function rebuildMatchLegs(matchId: number): Promise<LegsDetail | null> {
  const r = (await db.execute(sql`SELECT m.game_type, l.winner_darts, l.loser_darts FROM matches m
    JOIN match_dart_logs l ON l.match_id = m.id WHERE m.id = ${matchId}`)).rows[0] as any;
  const start = r ? x01Start(String(r.game_type)) : null;
  if (!r || !start) return null;
  const d = rebuildLegs(r.winner_darts as LogDart[], r.loser_darts as LogDart[], start);
  if (d) await saveMatchLegs(matchId, d);
  return d;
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

/** Legs for one match, from the winner's and loser's side, or null if unknown. */
export async function matchLegs(matchId: number): Promise<{ winner: number[]; loser: number[]; source: string; format: MatchFormat | null } | null> {
  await ensureMatchLegs();
  const r = (await db.execute(sql`SELECT winner_leg_darts, loser_leg_darts, source, format FROM match_legs WHERE match_id = ${matchId}`)).rows[0] as any;
  return r ? { winner: r.winner_leg_darts as number[], loser: r.loser_leg_darts as number[], source: String(r.source), format: (r.format as MatchFormat | null) ?? null } : null;
}
