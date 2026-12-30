/**
 * The date for a game that reached the server late (lib/save-outbox.ts on the phone). Only when it is
 * believable: more than two minutes ago (otherwise it is simply now) and within the last fourteen days.
 */
const DAY = 24 * 3600_000;
export function playedAtOf(ms: number | undefined, now = Date.now()): Date | null {
  if (ms === undefined || !Number.isFinite(ms)) return null;
  const ago = now - ms;
  return ago > 120_000 && ago <= 14 * DAY ? new Date(ms) : null;
}
