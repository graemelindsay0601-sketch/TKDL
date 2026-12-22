/**
 * The league backup (format "tkdl-league-backup", version 3.0): every domain table, found from
 * pg_tables so new features are covered without anyone remembering to add them. Login secrets and
 * short-lived job tables are left out; accounts are kept as a directory (no password hashes), so a
 * restored copy sets fresh passwords. Used by Admin's Export button and the weekly automatic backup.
 */
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";

export const BACKUP_EXCLUDED = new Set([
  "sessions", "users", "push_subscriptions", "pending_push_notifications", "notification_batches",
  "card_clash_debug_logs", "app_schema_migrations", "app_bootstrap_versions",
  "season_reset_lock", "broadcast_admin_build_lock", "client_problems",
]);

export type Backup = {
  exportedAt: string; version: "3.0"; format: "tkdl-league-backup";
  excludedForSecurity: string[]; manifest: Record<string, number>; data: Record<string, unknown[]>;
};

export async function buildBackup(): Promise<Backup> {
  const tableResult = await db.execute(sql`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`);
  const tableNames = (tableResult.rows as { tablename: string }[])
    .map(row => String(row.tablename))
    .filter(name => /^[a-z][a-z0-9_]*$/.test(name) && !BACKUP_EXCLUDED.has(name));
  const data: Record<string, unknown[]> = {};
  // One table at a time keeps memory and database load low on the free plan.
  for (const tableName of tableNames) {
    const rows = await db.execute(sql.raw(`SELECT * FROM "${tableName}" ORDER BY 1`));
    data[tableName] = rows.rows as unknown[];
  }
  const accountDirectory = await db.execute(sql`SELECT id,username,player_id,is_admin,created_at,last_login_at FROM users ORDER BY id`);
  data.account_directory = accountDirectory.rows as unknown[];
  return {
    exportedAt: new Date().toISOString(), version: "3.0", format: "tkdl-league-backup",
    excludedForSecurity: [...BACKUP_EXCLUDED, "users.password_hash"],
    manifest: Object.fromEntries(Object.entries(data).map(([name, rows]) => [name, rows.length])),
    data,
  };
}

/** Automatic backup runs, newest first, for Admin. */
export async function ensureBackupRuns(): Promise<void> {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS backup_runs (id SERIAL PRIMARY KEY, kind TEXT NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT now(), tables INTEGER NOT NULL, rows INTEGER NOT NULL)`);
}
