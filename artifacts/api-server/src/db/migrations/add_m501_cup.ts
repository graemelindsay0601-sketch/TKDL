// Master 501 Cup (behind m501_cup): the twists a run was played with and the Cup points a win earned.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { M501_CUP_UNLOCK as U } from "../../lib/m501-cup";

export async function addM501Cup(): Promise<void> {
  await db.execute(sql`ALTER TABLE master501_runs ADD COLUMN IF NOT EXISTS modifiers JSONB NOT NULL DEFAULT '[]'::jsonb, ADD COLUMN IF NOT EXISTS points INTEGER`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS master501_runs_points_idx ON master501_runs (completed_at) WHERE points IS NOT NULL`);
  // One row per finished week: who topped it.
  await db.execute(sql`CREATE TABLE IF NOT EXISTS m501_cup (
    week TEXT PRIMARY KEY, champion_id INTEGER, points INTEGER, settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  // Earned-only tag: never sold in the Store.
  await db.execute(sql`INSERT INTO cosmetic_definitions (id, category, name, rarity, price, color, enabled, purchasable, sort_order)
    VALUES (${U.id}, ${U.category}, ${U.name}, ${U.rarity}, 0, ${U.color}, true, false, ${U.sortOrder})
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, rarity = EXCLUDED.rarity, color = EXCLUDED.color, purchasable = false`);
}
