import { sql } from "drizzle-orm";
import { validateSnapshot } from "./observation-validation.ts";
import type { ActivitySnapshot, ShadowExecutor } from "./observation-types.ts";
import { buildX01PlayerProfile, type X01PlayerProfile } from "./x01-player-profile.ts";

/**
 * Read the current canonical projection only. Historical revision snapshots are
 * deliberately not read: they are audit deltas, not additional training samples.
 * The owner filter is applied in SQL and eligibility is re-evaluated by the
 * profile projection after rebuilding each validated active snapshot.
 */
export async function loadX01PlayerProfile(
  db: ShadowExecutor,
  playerId: number,
  generatedAt = new Date(),
): Promise<X01PlayerProfile> {
  if (!Number.isSafeInteger(playerId) || playerId <= 0) throw new Error("Invalid player ID");
  if (!Number.isFinite(generatedAt.getTime())) throw new Error("Invalid generation timestamp");
  return buildX01PlayerProfile(await loadX01ActivitySnapshots(db, playerId), playerId, generatedAt);
}

/** The validated canonical snapshots behind loadX01PlayerProfile (same query, same checks). */
export async function loadX01ActivitySnapshots(db: ShadowExecutor, playerId: number): Promise<ActivitySnapshot[]> {
  if (!Number.isSafeInteger(playerId) || playerId <= 0) throw new Error("Invalid player ID");

  const result = await db.execute(sql`SELECT a.id AS activity_id, a.owner_player_id,
      a.source_namespace, a.source_id, a.source_revision, a.metadata, o.evidence
    FROM shadow_activities a
    LEFT JOIN shadow_observations o
      ON o.activity_id = a.id AND o.source_revision = a.source_revision
    WHERE a.owner_player_id = ${playerId} AND a.source_revision >= 0
    ORDER BY a.source_namespace, a.source_id, o.source_ordinal`);

  const grouped = new Map<string, {
    metadata: unknown;
    ownerPlayerId: unknown;
    namespace: unknown;
    sourceId: unknown;
    sourceRevision: unknown;
    observations: unknown[];
  }>();
  for (const row of result.rows) {
    const id = String(row.activity_id);
    let entry = grouped.get(id);
    if (!entry) {
      entry = {
        metadata: row.metadata,
        ownerPlayerId: row.owner_player_id,
        namespace: row.source_namespace,
        sourceId: row.source_id,
        sourceRevision: row.source_revision,
        observations: [],
      };
      grouped.set(id, entry);
    }
    if (row.evidence !== null && row.evidence !== undefined) entry.observations.push(row.evidence);
  }

  const snapshots: ActivitySnapshot[] = [];
  for (const entry of grouped.values()) {
    const metadata = typeof entry.metadata === "string" ? JSON.parse(entry.metadata) : entry.metadata;
    const observations = entry.observations.map(value => typeof value === "string" ? JSON.parse(value) : value);
    const snapshot = validateSnapshot({ ...(metadata as Record<string, unknown>), observations });
    if (Number(entry.ownerPlayerId) !== playerId ||
        snapshot.ownerPlayerId !== playerId ||
        snapshot.namespace !== String(entry.namespace) ||
        snapshot.sourceId !== String(entry.sourceId) ||
        snapshot.sourceRevision !== Number(entry.sourceRevision)) {
      throw new Error("Canonical activity metadata disagrees with its indexed identity");
    }
    snapshots.push(snapshot);
  }
  return snapshots;
}
