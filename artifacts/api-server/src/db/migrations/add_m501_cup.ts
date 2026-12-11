// Master 501 Cup (behind m501_cup): the twists a run was played with and the Cup points a win earned.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";

export async function addM501Cup(): Promise<void> {
  await db.execute(sql`ALTER TABLE master501_runs ADD COLUMN IF NOT EXISTS modifiers JSONB NOT NULL DEFAULT '[]'::jsonb, ADD COLUMN IF NOT EXISTS points INTEGER`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS master501_runs_points_idx ON master501_runs (completed_at) WHERE points IS NOT NULL`);
}
