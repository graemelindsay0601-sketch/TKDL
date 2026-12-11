// One-off (Graeme, Dec 2026): aim recording on for everyone, so aimed darts build up in Practice
// before the Cricket and X01 Shadows use them. Runs once (migration ledger); the admin switch can
// still turn it off again.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";

export async function switchOnAimRecording(): Promise<void> {
  await db.execute(sql`INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
    VALUES ('aim_recording', true, true, 'Aim recording - Practice per-dart entry records what each dart was aimed at')
    ON CONFLICT (feature_name) DO UPDATE SET enabled = true, updated_at = NOW()`);
}
