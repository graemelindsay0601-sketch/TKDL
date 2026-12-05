// Path to live, stage 3: the per-player live switch. Off by default; switched on only by an admin, only
// when the promotion readiness report passes at that moment (stored with the approval); switched off
// instantly. A master switch (feature flag shadow_x01_live) has to be on as well, so one click stops
// every experimental Shadow. Any failure falls back to the player's existing Shadow.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { logger } from "../lib/logger";
import { isFeatureAvailable, FEATURES } from "../services/feature-flags-service";
import { loadX01ActivitySnapshots } from "./x01-player-profile-store.ts";
import { loadConfirmedPracticeEvidence } from "./practice-x01-evidence-profile.ts";
import { buildX01PlayerProfile } from "./x01-player-profile.ts";
import { adaptX01ProfileForShadowReplay } from "./x01-shadow-replay-adapter.ts";
import { promotionReadiness } from "./promotion-readiness-db.ts";
import { liveProfile } from "./live-switch.ts";
import type { ShadowDarts } from "../shared/darts-rules/shadow.ts";

type Evidence = "live" | "combined";
let ready: Promise<void> | null = null;
const ensure = () => (ready ??= (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_x01_live_players (
    player_id INTEGER PRIMARY KEY, evidence TEXT NOT NULL CHECK (evidence IN ('live', 'combined')),
    approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), readiness JSONB NOT NULL)`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_x01_live_log (
    id SERIAL PRIMARY KEY, player_id INTEGER, action TEXT NOT NULL CHECK (action IN ('ON', 'OFF', 'ALL_OFF', 'REFUSED', 'FALLBACK')),
    evidence TEXT, detail TEXT, at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
})().catch(e => { ready = null; throw e; }));

const rows = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rows as any[];
const log = (playerId: number | null, action: string, evidence: string | null, detail: string | null) =>
  db.execute(sql`INSERT INTO shadow_x01_live_log (player_id, action, evidence, detail) VALUES (${playerId}, ${action}, ${evidence}, ${detail})`);

// Who's switched on, refreshed every 30s and straight away after a change on this server.
let switches: { at: number; map: Map<number, Evidence> } | null = null;
// The experimental scoring per player, rebuilt at most every 10 minutes.
const experimental = new Map<number, { at: number; profile: ShadowDarts | null }>();
const forget = () => { switches = null; experimental.clear(); };

async function switchedOn(): Promise<Map<number, Evidence>> {
  if (switches && Date.now() - switches.at < 30_000) return switches.map;
  await ensure();
  const map = new Map((await rows(sql`SELECT player_id, evidence FROM shadow_x01_live_players`)).map(r => [Number(r.player_id), r.evidence as Evidence]));
  switches = { at: Date.now(), map };
  return map;
}

async function experimentalScoring(playerId: number, evidence: Evidence): Promise<ShadowDarts | null> {
  const hit = experimental.get(playerId);
  if (hit && Date.now() - hit.at < 600_000) return hit.profile;
  const live = await loadX01ActivitySnapshots(db, playerId);
  const snapshots = evidence === "combined" ? [...live, ...(await loadConfirmedPracticeEvidence(db, playerId)).snapshots] : live;
  const adapted = adaptX01ProfileForShadowReplay(buildX01PlayerProfile(snapshots, playerId));
  const profile = adapted.status === "READY" ? adapted.profile : null;
  if (!profile) void log(playerId, "FALLBACK", evidence, `Experimental evidence no longer ready (${adapted.status === "NOT_READY" ? adapted.reason : "unknown"}); using the existing Shadow.`).catch(() => {});
  experimental.set(playerId, { at: Date.now(), profile });
  return profile;
}

/**
 * The gateway every live Shadow goes through: the player's existing profile, or, if they're switched on
 * (and the master switch is on), that profile with experimental scoring. Never throws.
 */
export async function shadowForPlay<T extends ShadowDarts & { scoringDist?: { seg: number; mult: number; n: number }[] }>(playerId: number, legacy: T): Promise<T | (T & { liveModel: string })> {
  try {
    if (!(await isFeatureAvailable(FEATURES.SHADOW_X01_LIVE, false))) return legacy;
    const evidence = (await switchedOn()).get(playerId);
    if (!evidence) return legacy;
    const scoring = await experimentalScoring(playerId, evidence);
    return scoring ? liveProfile(legacy, scoring) : legacy;
  } catch (err) {
    logger.warn({ err, playerId }, "Live Shadow switch failed; using the existing Shadow");
    return legacy;
  }
}

/** Switch a player on: only if the readiness report passes now. The report is kept with the approval. */
export async function switchOn(playerId: number, evidence: Evidence): Promise<{ ok: true } | { error: string; failing: string[] }> {
  await ensure();
  const r = await promotionReadiness(db, playerId, evidence);
  if (r.overall !== "READY_FOR_REVIEW") {
    const failing = r.gates.filter(g => g.status === "FAIL" || g.status === "NOT_RUN").map(g => g.label);
    await log(playerId, "REFUSED", evidence, failing.join("; "));
    return { error: "Not ready: the readiness report doesn't pass", failing };
  }
  const snapshot = { corpusVersion: r.corpusVersion, gates: r.gates.map(g => ({ key: g.key, status: g.status, detail: g.detail })), corpus: r.corpus, profile: r.profile };
  await db.execute(sql`INSERT INTO shadow_x01_live_players (player_id, evidence, readiness) VALUES (${playerId}, ${evidence}, ${JSON.stringify(snapshot)}::jsonb)
    ON CONFLICT (player_id) DO UPDATE SET evidence = EXCLUDED.evidence, readiness = EXCLUDED.readiness, approved_at = NOW()`);
  await log(playerId, "ON", evidence, `${r.profile.dartCount} darts, ${r.profile.activityCount} games, corpus ${r.corpusVersion}`);
  forget();
  return { ok: true };
}

export async function switchOff(playerId: number): Promise<void> {
  await ensure();
  const gone = await db.execute(sql`DELETE FROM shadow_x01_live_players WHERE player_id = ${playerId} RETURNING evidence`);
  if (gone.rows.length) await log(playerId, "OFF", String((gone.rows[0] as any).evidence), null);
  forget();
}

export async function switchAllOff(): Promise<number> {
  await ensure();
  const gone = await db.execute(sql`DELETE FROM shadow_x01_live_players RETURNING player_id`);
  await log(null, "ALL_OFF", null, `${gone.rows.length} player${gone.rows.length === 1 ? "" : "s"}`);
  forget();
  return gone.rows.length;
}

export async function liveSwitchView() {
  await ensure();
  const master = await isFeatureAvailable(FEATURES.SHADOW_X01_LIVE, false);
  const players = (await rows(sql`SELECT s.player_id, p.name, s.evidence, s.approved_at, s.readiness->'profile' AS profile
    FROM shadow_x01_live_players s JOIN players p ON p.id = s.player_id ORDER BY s.approved_at DESC`)).map(r => ({
      playerId: Number(r.player_id), name: String(r.name), evidence: r.evidence as Evidence, approvedAt: new Date(r.approved_at).toISOString(), profile: r.profile }));
  const history = (await rows(sql`SELECT l.*, p.name FROM shadow_x01_live_log l LEFT JOIN players p ON p.id = l.player_id ORDER BY l.id DESC LIMIT 15`)).map(r => ({
    id: Number(r.id), playerId: r.player_id == null ? null : Number(r.player_id), name: r.name ?? null, action: String(r.action), evidence: r.evidence ?? null, detail: r.detail ?? null, at: new Date(r.at).toISOString() }));
  return { master, players, history };
}
