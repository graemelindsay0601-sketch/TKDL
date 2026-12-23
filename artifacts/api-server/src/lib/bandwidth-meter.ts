// Bandwidth meter: counts the bytes each kind of request sends back (after compression), so the
// admin can see what uses Render's outbound allowance (5 GB a month on the free plan). Totals are
// kept in memory and added to a daily table every 15 minutes (one small write per route).
import { whenActive } from "./quiet-db";
import { noteQuery, saveAwake } from "./db-awake";
import type { Request, Response, NextFunction } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { routeBucket } from "./bandwidth-buckets";

type Tally = { bytes: number; n: number; notModified: number };
let pending = new Map<string, Tally>();

// Database: Neon is outside Render. Each pool connection's socket counts what it has written (sent to
// Neon) and read (sent back by Neon: Neon's own free allowance is 5 GB a month of that); the growth since
// the last look is added here. Every query is also noted for the awake-time estimate (lib/db-awake.ts).
const DB_KEY = "[database] sent to Neon";
export const DB_READ_KEY = "[database] received from Neon";
type Sock = { bytesWritten: number; bytesRead: number; once(ev: "close", fn: () => void): unknown };
const sockets = new Map<Sock, { w: number; r: number }>();
const addKey = (key: string, bytes: number) => { if (bytes <= 0) return; const t = pending.get(key) ?? { bytes: 0, n: 0, notModified: 0 }; t.bytes += bytes; pending.set(key, t); };
function collectSock(s: Sock, seen: { w: number; r: number }) { addKey(DB_KEY, s.bytesWritten - seen.w); addKey(DB_READ_KEY, (s.bytesRead ?? 0) - seen.r); }
function collectDb() { for (const [s, seen] of sockets) { collectSock(s, seen); sockets.set(s, { w: s.bytesWritten, r: s.bytesRead ?? 0 }); } }
/** Call once with the pg Pool, before it opens connections. */
export function meterDatabase(pool: { on(ev: "connect", fn: (client: unknown) => void): unknown }) {
  pool.on("connect", client => {
    const c = client as { query?: (...a: unknown[]) => unknown; connection?: { stream?: Sock } };
    if (typeof c.query === "function" && !(c as { __awake?: boolean }).__awake) {
      const q = c.query.bind(c);
      c.query = (...a: unknown[]) => { noteQuery(); return q(...a); };
      (c as { __awake?: boolean }).__awake = true;
    }
    const s = c.connection?.stream;
    if (!s || typeof s.bytesWritten !== "number" || sockets.has(s)) return;
    sockets.set(s, { w: 0, r: 0 });
    s.once("close", () => { const seen = sockets.get(s); if (seen !== undefined) { collectSock(s, seen); sockets.delete(s); } });
  });
}

/** Register before compression(), so it sees the compressed bytes that actually leave the server. */
export function bandwidthMeter(req: Request, res: Response, next: NextFunction) {
  let bytes = 0;
  const write = res.write.bind(res) as (...a: unknown[]) => boolean;
  const end = res.end.bind(res) as (...a: unknown[]) => Response;
  const size = (chunk: unknown, enc?: unknown) => typeof chunk === "string" ? Buffer.byteLength(chunk, (typeof enc === "string" ? enc : "utf8") as BufferEncoding) : chunk instanceof Uint8Array ? chunk.length : 0;
  (res as any).write = (chunk: unknown, ...rest: unknown[]) => { bytes += size(chunk, rest[0]); return write(chunk, ...rest); };
  (res as any).end = (chunk?: unknown, ...rest: unknown[]) => { if (chunk && typeof chunk !== "function") bytes += size(chunk, rest[0]); return end(chunk, ...rest); };
  res.on("finish", () => {
    const key = routeBucket(req.originalUrl ?? req.url, req.method);
    const t = pending.get(key) ?? { bytes: 0, n: 0, notModified: 0 };
    t.bytes += bytes + 200; // + a rough allowance for the response headers
    t.n++;
    if (res.statusCode === 304) t.notModified++;
    pending.set(key, t);
  });
  next();
}

export async function flushBandwidth(): Promise<void> {
  collectDb();
  if (!pending.size) return;
  const batch = pending; pending = new Map();
  const rows = [...batch].map(([route, t]) => ({ route, bytes: t.bytes, n: t.n, nm: t.notModified }));
  try {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS bandwidth_daily (day DATE NOT NULL, route TEXT NOT NULL, bytes BIGINT NOT NULL DEFAULT 0,
      requests INTEGER NOT NULL DEFAULT 0, not_modified INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, route))`);
    await db.execute(sql`INSERT INTO bandwidth_daily (day, route, bytes, requests, not_modified)
      SELECT (NOW() AT TIME ZONE 'Europe/London')::date, r.route, r.bytes, r.n, r.nm FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r(route text, bytes bigint, n int, nm int)
      ON CONFLICT (day, route) DO UPDATE SET bytes = bandwidth_daily.bytes + EXCLUDED.bytes, requests = bandwidth_daily.requests + EXCLUDED.requests,
        not_modified = bandwidth_daily.not_modified + EXCLUDED.not_modified`);
  } catch {
    // Put it back for the next try.
    for (const [k, t] of batch) { const p = pending.get(k) ?? { bytes: 0, n: 0, notModified: 0 }; p.bytes += t.bytes; p.n += t.n; p.notModified += t.notModified; pending.set(k, p); }
  }
}

/**
 * Saved every 15 minutes while the app is in use (a restart loses at most that). Health-check pings
 * alone don't trigger a save, so they can't wake the database (lib/quiet-db.ts). No signal handlers:
 * adding one would stop SIGTERM exiting the process.
 */
export function startBandwidthFlush() {
  const timer = setInterval(whenActive("bandwidth-flush", async () => { await flushBandwidth(); await saveAwake().catch(() => {}); }), 15 * 60_000);
  timer.unref();
}

/** Totals per route for the last `days` days (London time), biggest first. */
export async function bandwidthReport(days: number) {
  await flushBandwidth();
  const r = await db.execute(sql`SELECT route, SUM(bytes)::bigint bytes, SUM(requests)::int requests, SUM(not_modified)::int not_modified
    FROM bandwidth_daily WHERE day > (NOW() AT TIME ZONE 'Europe/London')::date - ${days}::int GROUP BY route ORDER BY 2 DESC`).catch(() => ({ rows: [] }));
  const byDay = await db.execute(sql`SELECT day::text AS day, SUM(bytes)::bigint bytes, SUM(requests)::int requests FROM bandwidth_daily
    WHERE day > (NOW() AT TIME ZONE 'Europe/London')::date - ${days}::int GROUP BY day ORDER BY day`).catch(() => ({ rows: [] }));
  const month = await db.execute(sql`SELECT COALESCE(SUM(bytes), 0)::bigint bytes, MIN(day)::text first_day,
      (NOW() AT TIME ZONE 'Europe/London')::date - GREATEST(MIN(day), date_trunc('month', NOW() AT TIME ZONE 'Europe/London')::date) + 1 AS days_counted,
      EXTRACT(DAY FROM (date_trunc('month', NOW() AT TIME ZONE 'Europe/London') + interval '1 month - 1 day'))::int AS days_in_month,
      EXTRACT(DAY FROM (NOW() AT TIME ZONE 'Europe/London'))::int AS today
    FROM bandwidth_daily WHERE day >= date_trunc('month', NOW() AT TIME ZONE 'Europe/London')::date`).catch(() => ({ rows: [] }));
  const m = (month.rows[0] ?? {}) as any;
  const counted = Math.max(1, Number(m.days_counted) || 1), daysInMonth = Number(m.days_in_month) || 30, today = Number(m.today) || 1;
  const monthBytes = Number(m.bytes) || 0;
  return {
    month: { bytes: monthBytes, firstDay: m.first_day ?? null, daysCounted: counted,
      // Average per counted day, times the days left, plus what's been counted.
      projectedBytes: Math.round(monthBytes + (monthBytes / counted) * Math.max(0, daysInMonth - today)), allowanceBytes: 5 * 1024 ** 3 },
    routes: (r.rows as any[]).map(x => ({ route: x.route, bytes: Number(x.bytes), requests: Number(x.requests), notModified: Number(x.not_modified) })),
    days: (byDay.rows as any[]).map(x => ({ day: x.day, bytes: Number(x.bytes), requests: Number(x.requests) })),
  };
}
