// Start-up seeds that re-save fixed definitions (achievements, cosmetics, tours, interview
// questions) skip the work when the definitions haven't changed since the last successful run.
// Every start used to re-send them all to the database; Neon is outside Render, so that traffic
// counts as Render outbound bandwidth (the free plan includes 5 GB a month).
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";

import { seedFingerprint } from "./seed-fingerprint";
export { seedFingerprint };

/**
 * Runs `seed` only when `data` differs from what was last seeded under `key`, then records the
 * new fingerprint, unless `seed` returns false (part of it failed, so the next start tries again).
 * If the record can't be read or written, the seed simply runs as before.
 */
export async function seedIfChanged(key: string, data: unknown, seed: () => Promise<void | boolean>): Promise<"skipped" | "seeded"> {
  const hash = seedFingerprint(data);
  try {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS boot_seed_fingerprints (key TEXT PRIMARY KEY, hash TEXT NOT NULL, seeded_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    const row = (await db.execute(sql`SELECT hash FROM boot_seed_fingerprints WHERE key = ${key}`)).rows[0] as { hash?: string } | undefined;
    if (row?.hash === hash) return "skipped";
  } catch { /* fall through and seed */ }
  if ((await seed()) === false) return "seeded";
  await db.execute(sql`INSERT INTO boot_seed_fingerprints (key, hash) VALUES (${key}, ${hash})
    ON CONFLICT (key) DO UPDATE SET hash = EXCLUDED.hash, seeded_at = NOW()`).catch(() => {});
  return "seeded";
}
