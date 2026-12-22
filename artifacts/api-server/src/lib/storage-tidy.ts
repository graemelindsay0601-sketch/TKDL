/**
 * Database space (Graeme, 22 Dec 2026). Neon's free plan allows 1 GB per project; past that, any save
 * that would add data fails. Admin shows how full it is, and clutter is tidied once a day. Only clutter:
 * league results, stats, Shadow darts and history are never touched.
 */
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";

export const FREE_PLAN_BYTES = 1024 ** 3;

/** What the tidy removes, each as a count query and a delete. */
const RULES = [
  { key: "notifications", label: "Read notifications older than 90 days",
    count: sql`SELECT count(*)::int n FROM notifications WHERE read AND created_at < now() - interval '90 days'`,
    del: sql`DELETE FROM notifications WHERE read AND created_at < now() - interval '90 days'` },
  { key: "online_done", label: "Finished or abandoned online matches older than 60 days (league results stay)",
    count: sql`SELECT count(*)::int n FROM online_matches WHERE status IN ('finished', 'abandoned') AND updated_at < now() - interval '60 days'`,
    del: sql`DELETE FROM online_matches WHERE status IN ('finished', 'abandoned') AND updated_at < now() - interval '60 days'` },
  { key: "online_waiting", label: "Online invites nobody joined, older than a week",
    count: sql`SELECT count(*)::int n FROM online_matches WHERE status = 'waiting' AND updated_at < now() - interval '7 days'`,
    del: sql`DELETE FROM online_matches WHERE status = 'waiting' AND updated_at < now() - interval '7 days'` },
];

async function tableExists(name: string) {
  return !!((await db.execute(sql`SELECT to_regclass(${`public.${name}`}) r`)).rows[0] as { r: string | null }).r;
}
const tableOf = (key: string) => (key.startsWith("online") ? "online_matches" : key);

export async function storageReport() {
  const size = Number(((await db.execute(sql`SELECT pg_database_size(current_database())::bigint b`)).rows[0] as { b: string }).b);
  const tables = (await db.execute(sql`SELECT relname AS name, pg_total_relation_size(relid)::bigint AS bytes, n_live_tup::bigint AS rows
    FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 10`)).rows as { name: string; bytes: string; rows: string }[];
  const tidy = [];
  for (const r of RULES) {
    if (!(await tableExists(tableOf(r.key)))) continue;
    tidy.push({ key: r.key, label: r.label, rows: Number(((await db.execute(r.count)).rows[0] as { n: number }).n) });
  }
  return { bytes: size, limit: FREE_PLAN_BYTES, tables: tables.map(t => ({ name: t.name, bytes: Number(t.bytes), rows: Number(t.rows) })), tidy };
}

export async function runTidy(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const r of RULES) {
    if (!(await tableExists(tableOf(r.key)))) continue;
    const res = await db.execute(r.del);
    out[r.key] = Number((res as { rowCount?: number }).rowCount ?? 0);
  }
  return out;
}
