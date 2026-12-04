/**
 * TKDL LIVE — when to make a new show, based on when matches are actually played.
 *
 * TKDL matches happen whenever people are on a break, not on fixed match nights, so a show at a
 * fixed clock time either lands hours after the results or arrives with nothing new in it. In
 * "activity" mode a new edition is due once there are results nobody has seen on LIVE yet and:
 *   - things have gone quiet: no match has finished for `quietMinutes` (the break is over), or
 *   - matches keep coming: `maxWaitMinutes` have passed since the first unaired result, so a busy
 *     spell still gets covered while it's happening.
 * No new results means no new show: the last one stays on air.
 *
 * Pure: the caller supplies the finish times of matches played since the last published edition.
 */
export type ActivityScheduleConfig = { quietMinutes: number; maxWaitMinutes: number };
export type ActivityDecision =
  | { due: false; reason: "NO_NEW_RESULTS" | "STILL_PLAYING"; unaired: number; dueAt: Date | null }
  | { due: true; reason: "QUIET" | "MAX_WAIT"; unaired: number; slotKey: string; slotDate: string; firstAt: Date; lastAt: Date };

const MIN = 60_000;

/** "2026-12-04" in the league's timezone. */
function localDate(d: Date, timezone: string): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => p.find(x => x.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function decideActivityEdition(now: Date, unairedPlayedAt: readonly Date[], config: ActivityScheduleConfig, timezone = "Europe/London"): ActivityDecision {
  // A result timestamped in the future (clock skew) counts as "now", never as a reason to wait forever.
  const times = unairedPlayedAt.map(d => Math.min(d.getTime(), now.getTime())).filter(Number.isFinite).sort((a, b) => a - b);
  if (times.length === 0) return { due: false, reason: "NO_NEW_RESULTS", unaired: 0, dueAt: null };
  const first = times[0], last = times[times.length - 1];
  const quietAt = last + config.quietMinutes * MIN;
  const capAt = first + config.maxWaitMinutes * MIN;
  const t = now.getTime();
  if (t < quietAt && t < capAt) return { due: false, reason: "STILL_PLAYING", unaired: times.length, dueAt: new Date(Math.min(quietAt, capAt)) };
  const reason = t >= quietAt ? "QUIET" : "MAX_WAIT";
  const lastAt = new Date(last);
  // Keyed on the newest result it covers: if this attempt is skipped (too little changed), the next
  // result makes a new key, so the build is retried with everything since the last published show.
  const slotDate = localDate(lastAt, timezone);
  return { due: true, reason, unaired: times.length, slotKey: `${slotDate}:activity:${lastAt.toISOString().slice(0, 19)}Z`, slotDate, firstAt: new Date(first), lastAt };
}
