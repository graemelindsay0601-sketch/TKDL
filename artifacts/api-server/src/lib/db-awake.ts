/**
 * How long the server keeps the Neon database awake (Graeme, 23 Dec 2026). Neon's free plan allows
 * 100 compute-hours a month and pauses the database after 5 minutes with no queries; at the smallest
 * size (0.25 CU) that's about 400 awake hours. A spell counts from the first query after a 5-minute
 * gap until 5 minutes after the last query, the same way Neon decides to pause.
 *
 * An estimate from this server's own records: Neon's console is the final word. Totals are saved
 * while the database is already awake (with the bandwidth tally), so the measuring never wakes it.
 */
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";

export const SUSPEND_MS = 5 * 60_000;
const BOOT = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
type Day = { ms: number; wakes: number };
const closed = new Map<string, Day>();
let start = 0, last = 0;

const londonDay = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(t));
const add = (day: string, ms: number, wakes: number) => { const d = closed.get(day) ?? { ms: 0, wakes: 0 }; d.ms += ms; d.wakes += wakes; closed.set(day, d); };

/** Every query the server sends to the database. */
export function noteQuery(now = Date.now()): void {
  if (!last || now - last > SUSPEND_MS) {
    if (last) add(londonDay(start), last + SUSPEND_MS - start, 0);
    start = now;
    add(londonDay(now), 0, 1);
  }
  last = now;
}

/** Awake time per day so far, the current spell counted to 5 minutes after its last query. */
export function awakeSnapshot(): Map<string, Day> {
  const out = new Map([...closed].map(([k, v]) => [k, { ...v }]));
  if (last) { const k = londonDay(start), d = out.get(k) ?? { ms: 0, wakes: 0 }; d.ms += last + SUSPEND_MS - start; out.set(k, d); }
  return out;
}

const ensure = () => db.execute(sql`CREATE TABLE IF NOT EXISTS db_awake_daily (day DATE NOT NULL, boot TEXT NOT NULL, ms BIGINT NOT NULL DEFAULT 0,
  wakes INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, boot))`);

/** Saves this server run's totals (one row per day per run). Only call while the database is awake. */
export async function saveAwake(): Promise<void> {
  const snap = awakeSnapshot();
  if (!snap.size) return;
  await ensure();
  for (const [day, d] of snap) {
    await db.execute(sql`INSERT INTO db_awake_daily (day, boot, ms, wakes) VALUES (${day}::date, ${BOOT}, ${Math.round(d.ms)}, ${d.wakes})
      ON CONFLICT (day, boot) DO UPDATE SET ms = GREATEST(db_awake_daily.ms, EXCLUDED.ms), wakes = GREATEST(db_awake_daily.wakes, EXCLUDED.wakes)`);
  }
  // Older days are saved for good; keep only today's running spell in memory.
  const today = londonDay(Date.now());
  for (const k of [...closed.keys()]) if (k < today && k !== londonDay(start)) closed.delete(k);
}

/** Awake hours per day for the last `days` days, all server runs added up. */
export async function awakeReport(days: number) {
  await saveAwake();
  await ensure();
  const r = await db.execute(sql`SELECT day::text AS day, SUM(ms)::bigint ms, SUM(wakes)::int wakes FROM db_awake_daily
    WHERE day > (NOW() AT TIME ZONE 'Europe/London')::date - ${days}::int GROUP BY day ORDER BY day`);
  const m = await db.execute(sql`SELECT COALESCE(SUM(ms),0)::bigint ms, COALESCE(SUM(wakes),0)::int wakes, MIN(day)::text first_day FROM db_awake_daily
    WHERE date_trunc('month', day) = date_trunc('month', (NOW() AT TIME ZONE 'Europe/London')::date)`);
  const mo = m.rows[0] as { ms: string; wakes: number; first_day: string | null };
  return {
    days: (r.rows as { day: string; ms: string; wakes: number }[]).map(x => ({ day: x.day, hours: Number(x.ms) / 3_600_000, wakes: Number(x.wakes) })),
    month: { hours: Number(mo.ms) / 3_600_000, wakes: Number(mo.wakes), since: mo.first_day },
  };
}
