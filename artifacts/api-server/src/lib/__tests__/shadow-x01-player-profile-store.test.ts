import { test } from "node:test";
import assert from "node:assert/strict";
import { loadX01PlayerProfile } from "../../shadow/x01-player-profile-store.ts";
import type { ShadowExecutor } from "../../shadow/observation-types.ts";
import type { SQL } from "drizzle-orm";

const metadata = {
  schemaVersion: 1, namespace: "CAREER_LIVE", sourceId: "save/session",
  sourceRevision: 2, ownerPlayerId: 7,
  participants: [
    { key: "player:7", playerId: 7, slot: 0, provenance: "HUMAN" },
    { key: "npc:shadow", playerId: null, slot: 1, provenance: "NPC" },
  ],
  aliases: [], gameFamily: "X01", gameVariant: "CAREER_LIVE",
  rulesVersion: "TKDL_X01_LIVE_V1", config: {}, status: "COMPLETED",
  occurredAt: null, completedAt: null, verification: "SERVER_VALIDATED_SELF_REPORTED",
};
const evidence = (participantKey: string, ordinal: number, segment: number, multiplier: number) => ({
  participantKey, ordinal, unit: "DART",
  physicalHit: { segment, multiplier, value: segment === 0 ? 0 : segment * multiplier },
  effectiveValue: null, intendedTarget: null, setIndex: 0, legIndex: 0,
  roundIndex: null, visitNumber: 1, dartNumber: ordinal + 1, phase: "SCORED",
  preState: {}, postState: {}, occurredAt: null, quality: 4,
});

function executor(rows: Record<string, unknown>[]): ShadowExecutor {
  return { execute: async (_query: SQL) => ({ rows }) };
}

test("loader rebuilds one active snapshot and the profile excludes NPC darts", async () => {
  const profile = await loadX01PlayerProfile(executor([
    { activity_id: "activity-1", owner_player_id: 7, source_namespace: "CAREER_LIVE", source_id: "save/session", source_revision: 2, metadata, evidence: evidence("player:7", 0, 20, 3) },
    { activity_id: "activity-1", owner_player_id: 7, source_namespace: "CAREER_LIVE", source_id: "save/session", source_revision: 2, metadata, evidence: evidence("npc:shadow", 1, 25, 2) },
  ]), 7, new Date("2026-12-02T10:00:00.000Z"));
  assert.equal(profile.evidence.activityCount, 1);
  assert.equal(profile.evidence.dartCount, 1);
  assert.deepEqual(profile.scoring.distribution, [{ segment: 20, multiplier: 3, count: 1 }]);
  assert.equal(profile.evidence.sourceWatermark[0].revision, 2);
});

test("loader returns an honest empty profile when the owner has no active evidence", async () => {
  const profile = await loadX01PlayerProfile(executor([]), 7, new Date("2026-12-02T10:00:00.000Z"));
  assert.equal(profile.evidence.activityCount, 0);
  assert.equal(profile.evidence.dartCount, 0);
  assert.equal(profile.scoring.missRate.status, "UNKNOWN");
});

test("loader rejects invalid player IDs before querying", async () => {
  let queried = false;
  const db: ShadowExecutor = { execute: async () => { queried = true; return { rows: [] }; } };
  await assert.rejects(loadX01PlayerProfile(db, 0), /Invalid player ID/);
  assert.equal(queried, false);
});
