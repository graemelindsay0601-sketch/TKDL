// One-off (Graeme, Dec 2026, "go for all"): the finished player-facing Shadow features on for
// everyone. Runs once (migration ledger); each can still be turned off from the admin switches.
// The experimental Shadow work (Testing Grounds, live X01 Shadow) is deliberately not in this list.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";

export const SHADOW_RELEASE = ["shadow_ghost_run", "shadow_rehearsal", "shadow_bounty", "shadow_monthly_report", "shadow_doubles", "shadow_predictions", "shadow_mirror_season"] as const;

export async function switchOnShadowFeatures(): Promise<void> {
  for (const name of SHADOW_RELEASE) {
    await db.execute(sql`INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
      VALUES (${name}, true, true, ${"Shadow feature (released Dec 2026)"})
      ON CONFLICT (feature_name) DO UPDATE SET enabled = true, updated_at = NOW()`);
  }
}
