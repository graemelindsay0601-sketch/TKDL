// Bandwidth meter: counts the bytes each kind of request sends back (after compression), so the
// admin can see what uses Render's outbound allowance (5 GB a month on the free plan). Totals are
// kept in memory and added to a daily table every 15 minutes (one small write per route).
import type { Request, Response, NextFunction } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { routeBucket } from "./bandwidth-buckets";

type Tally = { bytes: number; n: number; notModified: number };
let pending = new Map<string, Tally>();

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

/** Saved every 15 minutes (a restart loses at most that). No signal handlers: adding one would stop SIGTERM exiting the process. */
export function startBandwidthFlush() {
  const timer = setInterval(() => void flushBandwidth(), 15 * 60_000);
  timer.unref();
}

/** Totals per route for the last `days` days (London time), biggest first. */
export async function bandwidthReport(days: number) {
  await flushBandwidth();
  const r = await db.execute(sql`SELECT route, SUM(bytes)::bigint bytes, SUM(requests)::int requests, SUM(not_modified)::int not_modified
    FROM bandwidth_daily WHERE day > (NOW() AT TIME ZONE 'Europe/London')::date - ${days}::int GROUP BY route ORDER BY 2 DESC`).catch(() => ({ rows: [] }));
  const byDay = await db.execute(sql`SELECT day::text day, SUM(bytes)::bigint bytes, SUM(requests)::int requests FROM bandwidth_daily
    WHERE day > (NOW() AT TIME ZONE 'Europe/London')::date - ${days}::int GROUP BY day ORDER BY day`).catch(() => ({ rows: [] }));
  return {
    routes: (r.rows as any[]).map(x => ({ route: x.route, bytes: Number(x.bytes), requests: Number(x.requests), notModified: Number(x.not_modified) })),
    days: (byDay.rows as any[]).map(x => ({ day: x.day, bytes: Number(x.bytes), requests: Number(x.requests) })),
  };
}
