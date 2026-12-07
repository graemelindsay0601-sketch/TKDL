import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

export class LiveMatchVersionConflict extends Error {
  readonly currentVersion: number;

  constructor(currentVersion: number) {
    super("Live match state changed; reload the latest snapshot before retrying");
    this.name = "LiveMatchVersionConflict";
    this.currentVersion = currentVersion;
  }
}

export type AppendLiveMatchEventInput = {
  fixtureId: string;
  expectedVersion: number;
  eventKey: string;
  eventType: "visit" | "score" | "leg_finished" | "match_finished" | "correction";
  payload: Record<string, unknown>;
  snapshot: Record<string, unknown>;
};

/** Atomically append an event and advance its durable read model. */
export async function appendLiveMatchEvent(input: AppendLiveMatchEventInput): Promise<{ version: number; replayed: boolean }> {
  if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0) throw new Error("expectedVersion must be a non-negative safe integer");
  if (!/^[a-zA-Z0-9:_-]{8,120}$/.test(input.eventKey)) throw new Error("Invalid event key");
  if (!input.payload || Array.isArray(input.payload) || typeof input.payload !== "object") throw new Error("Event payload must be an object");
  if (!input.snapshot || Array.isArray(input.snapshot) || typeof input.snapshot !== "object") throw new Error("Snapshot must be an object");

  return db.transaction(async tx => {
    const fixtureResult = await tx.execute(sql`SELECT id, status FROM tournament_fixtures WHERE id=${input.fixtureId} FOR UPDATE`);
    const fixture = fixtureResult.rows[0] as { id: string; status: string } | undefined;
    if (!fixture) throw new Error("Tournament fixture not found");

    // Check the idempotency key before lifecycle validation. A client may
    // retry after the original request committed and the fixture subsequently
    // finished; that retry must return the original version without writing.
    const replay = await tx.execute(sql`SELECT version FROM live_match_events WHERE fixture_id=${input.fixtureId} AND event_key=${input.eventKey} LIMIT 1`);
    if (replay.rows[0]) return { version: Number((replay.rows[0] as { version: number }).version), replayed: true };

    if (fixture.status !== "in_progress") throw new Error("Live events can only be appended to an in-progress fixture");

    const currentResult = await tx.execute(sql`SELECT version FROM live_match_snapshots WHERE fixture_id=${input.fixtureId} FOR UPDATE`);
    const currentVersion = currentResult.rows[0] ? Number((currentResult.rows[0] as { version: number }).version) : 0;
    if (currentVersion !== input.expectedVersion) throw new LiveMatchVersionConflict(currentVersion);

    const nextVersion = currentVersion + 1;
    await tx.execute(sql`
      INSERT INTO live_match_events(fixture_id, version, event_key, event_type, payload)
      VALUES (${input.fixtureId}, ${nextVersion}, ${input.eventKey}, ${input.eventType}, ${JSON.stringify(input.payload)}::jsonb)
    `);
    await tx.execute(sql`
      INSERT INTO live_match_snapshots(fixture_id, version, state, updated_at)
      VALUES (${input.fixtureId}, ${nextVersion}, ${JSON.stringify(input.snapshot)}::jsonb, NOW())
      ON CONFLICT (fixture_id) DO UPDATE SET version=EXCLUDED.version, state=EXCLUDED.state, updated_at=NOW()
    `);
    return { version: nextVersion, replayed: false };
  });
}
