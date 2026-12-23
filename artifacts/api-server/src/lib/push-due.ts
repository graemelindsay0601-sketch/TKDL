/**
 * When the next queued push is due, kept in memory so the 5-minute push job doesn't have to ask the
 * database (which kept Neon awake: lib/quiet-db.ts). Set when a push is queued or rescheduled, and
 * re-read from the outbox after every flush.
 */
let nextDue: number | null = null;

export function notePushDue(at: number): void { if (nextDue == null || at < nextDue) nextDue = at; }
export function setPushDue(at: number | null): void { nextDue = at; }
export function isPushDue(now = Date.now()): boolean { return nextDue != null && nextDue <= now; }
export function pushDueAt(): number | null { return nextDue; }

/** After this many tries a queued push is left alone (about 10 hours of retries). */
export const MAX_PUSH_ATTEMPTS = 12;
