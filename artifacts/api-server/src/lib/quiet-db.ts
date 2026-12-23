/**
 * Let the database sleep (Graeme, 23 Dec 2026). Neon's free plan allows 100 compute-hours a month and
 * pauses the database after 5 minutes with no queries; a paused database costs nothing. The server's
 * background jobs used to query it every minute or two all day, so while Render was awake (08:00 to
 * midnight, see keep-awake.ts) Neon never paused, and the allowance ran out before the month did.
 *
 * Now the hourly and every-few-minutes jobs run only while someone is actually using the app. While
 * people are about, the database is awake anyway, so the jobs ride along for free. A job that came due
 * while nobody was about runs as soon as the next person opens the app. Daily jobs (midnight season
 * reset and so on) still run on the clock: one wake a day is cheap.
 */
import type { Request, Response, NextFunction } from "express";

type Log = { info: (o: object, m: string) => void; error: (o: object, m: string) => void };
// The server's logger is passed in at start-up (index.ts), which keeps this file importable by the tests.
let logger: Log = { info: () => {}, error: (o, m) => console.error(m, o) };
export function setQuietLogger(l: Log): void { logger = l; }

/** How long after the last real request the app counts as "in use". */
export const ACTIVE_MS = 5 * 60_000;

let lastActivity = 0;
const skipped = new Map<string, () => unknown>();

export function isActive(now = Date.now()): boolean {
  return now - lastActivity < ACTIVE_MS;
}

/** Requests that don't mean a person is here: health checks, the wake-up page, the keep-awake ping, the weekly backup. */
export function isBackgroundRequest(path: string, userAgent: string | undefined): boolean {
  if (/keep-awake|github-actions|uptime|curl\//i.test(userAgent ?? "")) return true;
  return /^\/api\/(healthz|health|startup|backup\/auto)\b/.test(path);
}

/** A person is using the app: jobs may run, and any that were skipped catch up (spaced out a little). */
export function noteActivity(now = Date.now()): void {
  const wasQuiet = !isActive(now);
  lastActivity = now;
  if (!wasQuiet || !skipped.size) return;
  const jobs = [...skipped.entries()];
  skipped.clear();
  jobs.forEach(([name, fn], i) => {
    setTimeout(() => {
      try { void Promise.resolve(fn()).catch(err => logger.error({ err, job: name }, "Catch-up job failed")); }
      catch (err) { logger.error({ err, job: name }, "Catch-up job failed"); }
    }, 3_000 + i * 2_000).unref?.();
  });
  logger.info({ jobs: jobs.map(([n]) => n) }, "App in use again: running jobs that were skipped while it was quiet");
}

/** Express middleware: every API request from a person counts as use. */
export function activityMeter(req: Request, _res: Response, next: NextFunction): void {
  const path = req.originalUrl ?? req.url;
  if (path.startsWith("/api/") && !isBackgroundRequest(path, req.get("user-agent"))) noteActivity();
  next();
}

/**
 * Wrap a scheduled job so it only runs while the app is in use. When it comes due during a quiet
 * spell it's remembered (once, by name) and run when the next person arrives.
 */
export function whenActive(name: string, fn: () => unknown): () => void {
  return () => {
    if (isActive()) { void Promise.resolve(fn()).catch(err => logger.error({ err, job: name }, "Scheduled job failed")); return; }
    skipped.set(name, fn);
  };
}

/** For tests. */
export function resetQuietState(): void { lastActivity = 0; skipped.clear(); }
export function skippedJobs(): string[] { return [...skipped.keys()]; }
