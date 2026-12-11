import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { CareerExecutor } from "../database.ts";
import { CareerError } from "../service.ts";
import { loadNpcs, persistNpcs, persistNpcForm } from "../world/repository.ts";
import { teamNightCommitments } from "../club/team-service.ts";
import { scopedRandom, stableUuid, normal } from "../world/random.ts";
import { simulateMatchesInTransaction, type Root, type World } from "../world/service.ts";
import type { Npc } from "../world/types.ts";
import { CALENDAR_GENERATION_VERSION, CURRENT_EVENT_DATABASE_VERSION, WEEKS_PER_SEASON, DAYS_PER_WEEK, type EventStatus } from "./config.ts";
import { generateSeason, canonicalJson, definitionHash, type EventInstanceDraft, type InstanceSnapshot } from "./generation.ts";
import { catalogueFor } from "./catalogue.ts";
import { snapshotPatch } from "./snapshot-patch.ts";
import { bestOfForRound, a2MatchFormat, assessCapability, CAPABILITY_ENGINE_VERSION } from "./formats.ts";
import { evaluateRule, type ParticipantFacts, type Rule, type RuleOutcome } from "./eligibility.ts";
import { npcFacts, type CalendarProviders } from "./providers.ts";
import { geographyWeight, weightedSample, tierWeight, fillTarget } from "./selection.ts";
import { generateKnockoutDraw, finishingPosition, stageName } from "./draw.ts";
import { ageOnCalendarYearEnd, careerAge, careerDate, npcAgeAtYearEnd, type CareerIdentity } from "../identity/age.ts";
import { makeGroupRows, progressGroups, tournamentDay, loadBulls, resolvedGroups, playingDays } from "./group-engine.ts";
import { isGroupMatch, isGroupedStructure, layoutFor, groupTable } from "./groups.ts";
import { substitutesFor } from "./substitutes.ts";
import { simulatedNineDarters } from "../records/model.ts";
import { anzLegsWonAgainstThrow, anzTournamentAverage } from "./anz-stats.ts";
import { MIDWEEK_FIELD_FILL, MIDWEEK_KEYS } from "../content/season-v15.ts";
import { MIDWEEK_WORLD_EVENT_DATABASE } from "../content/season-v16.ts";
import { PATHWAYS_EVENT_DATABASE, CHALLENGER_QUALIFIER_KEY, PRO_CIRCUIT_RULE } from "../content/season-v17.ts";
import { V19_ADDED_EVENT_KEYS } from "../content/season-v19.ts";
import { V20_RENAMED_EVENT_KEYS } from "../content/season-v20.ts";
import { V21_CALENDAR_REFRESH_KEYS } from "../content/season-v21.ts";
import { V22_CALENDAR_REFRESH_KEYS } from "../content/season-v22.ts";
import { V23_CALENDAR_REFRESH_KEYS } from "../content/season-v23.ts";
import { V24_CALENDAR_REFRESH_KEYS } from "../content/season-v24.ts";
import { V25_CALENDAR_REFRESH_KEYS } from "../content/season-v25.ts";
import { V26_CALENDAR_REFRESH_KEYS } from "../content/season-v27.ts";
import { V28_CALENDAR_REFRESH_KEYS } from "../content/season-v28.ts";
import { V29_CALENDAR_REFRESH_KEYS } from "../content/season-v29.ts";
import { V30_CALENDAR_REFRESH_KEYS } from "../content/season-v30.ts";
import { V31_CALENDAR_REFRESH_KEYS } from "../content/season-v31.ts";
import { V32_WDF_RANKED_EVENT_KEYS } from "../content/season-v32.ts";
import { V35_WDF_RANKED_EVENT_KEYS } from "../content/season-v35.ts";
import { V36_WDF_AGE_EVENT_KEYS } from "../content/season-v36.ts";
import { V37_U23_WDF_FIXTURE_KEYS } from "../content/season-v37.ts";
import { V38_ADDED_EVENT_KEYS } from "../content/season-v38.ts";
import { V39_ADDED_EVENT_KEYS } from "../content/season-v39.ts";
import { updateWorldRecords } from "../records/service.ts";
import { nationTeams, localTeams, insertPairs, loadPairs, dartsNation, selectionRank, nationalFallbackRank, type PairRow, type PairCandidate } from "./pairs.ts";
import { packedRows } from "../packed-rows.ts";

export const HUMAN = "HUMAN";
/** A6.5: identity columns joined onto the locked root by lockRoot (null when the save has no profile row). */
export function rootIdentity(root: object): CareerIdentity | null {
  const r = root as { identity_dob?: unknown; identity_start?: unknown };
  return typeof r.identity_start === "string" ? { dateOfBirth: typeof r.identity_dob === "string" ? r.identity_dob : null, careerStartDate: r.identity_start } : null;
}
export type RootRow = Root & { status: string; current_week: number; has_tour_card: boolean; settings_snapshot: Record<string, unknown>; event_database_version: number };

export type InstanceRow = {
  career_save_id: string; id: string; season: number; instance_key: string; ordinal: number; event_database_version: number; definition_key: string;
  name: string; family: string; circuit: string; classification: string; ranking_category: string | null; presentation_tier: string; featured: boolean;
  calendar_priority: number; venue_key: string; city: string; country: string; region: string; zone: string; locality_key: string | null;
  start_week: number; end_week: number; start_day: number; end_day: number; registration_opens_week: number; registration_closes_week: number;
  field_size: number; minimum_entrants: number; executable: boolean; series_key: string | null; series_day: number | null;
  status: EventStatus; status_reason: string | null; entrant_count: number; champion_participant_key: string | null; champion_npc_id: string | null;
  snapshot: InstanceSnapshot; field_locked_at: unknown; drawn_at: unknown; completed_at: unknown;
};
export type MatchRow = {
  id: string; event_id: string; stage_key: string; round: number; slot: number; best_of: number; scheduled_day: number;
  a_key: string | null; b_key: string | null; a_npc_id: string | null; b_npc_id: string | null; status: string; winner_key: string | null;
  legs_a: number | null; legs_b: number | null; first_throw: number | null; first_throw_method: string; first_throw_detail: unknown;
  result_source: string | null; simulated_match_key: string | null; summary: unknown;
};

// ------------------------------------------------------------------ capability refresh (A6.5)
/**
 * When the executable-format set grows (CAPABILITY_ENGINE_VERSION), events of an
 * existing save that have not yet closed registration are re-assessed from their
 * own immutable format snapshot. Closed/cancelled/played events keep their history.
 * Cheap: only non-executable, still-open X01 instances are candidates.
 */
export async function refreshCapabilities(tx: CareerExecutor, saveId: string) {
  const rows = (await tx.execute(sql`SELECT id, snapshot,event_database_version FROM career_event_instances WHERE career_save_id = ${saveId} AND NOT executable
    AND status IN ('SCHEDULED','REGISTRATION_OPEN') AND snapshot->'format'->>'gameType' = 'X01'`)).rows as { id: string; snapshot: InstanceSnapshot; event_database_version: number }[];
  const flips = rows.map(r => ({ id: r.id, capability: assessCapability(r.snapshot.format, r.event_database_version >= 4) })).filter(r => r.capability.executable);
  if (flips.length) await tx.execute(sql`UPDATE career_event_instances i SET executable = TRUE,
      snapshot = i.snapshot || jsonb_build_object('capability', f.capability, 'capabilityEngineVersion', ${CAPABILITY_ENGINE_VERSION}::int)
    FROM jsonb_to_recordset(${packedRows(flips)}) AS f(id uuid, capability jsonb)
    WHERE i.career_save_id = ${saveId} AND i.id = f.id AND NOT i.executable`);
  // Unplayed unsupported content is informational from now, not a surprise
  // cancellation at its start date. Completed/cancelled historical rows stay put.
  await tx.execute(sql`UPDATE career_event_instances SET status='CANCELLED', status_reason='INTENTIONALLY_BENCHED'
    WHERE career_save_id=${saveId} AND NOT executable AND status IN ('SCHEDULED','REGISTRATION_OPEN')`);
  return flips.length;
}

// ------------------------------------------------------------------ lifecycle
const TRANSITIONS: Record<EventStatus, EventStatus[]> = {
  SCHEDULED: ["REGISTRATION_OPEN", "CANCELLED"],
  REGISTRATION_OPEN: ["REGISTRATION_CLOSED", "CANCELLED"],
  REGISTRATION_CLOSED: ["DRAW_PENDING", "CANCELLED"],
  DRAW_PENDING: ["DRAWN", "CANCELLED"],
  DRAWN: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: [], CANCELLED: [],
};
export const canTransition = (from: EventStatus, to: EventStatus) => TRANSITIONS[from].includes(to);
export function assertTransition(from: EventStatus, to: EventStatus) {
  if (!canTransition(from, to)) throw new CareerError(409, `Invalid Career event transition ${from} -> ${to}`);
}
async function transition(tx: CareerExecutor, event: InstanceRow, to: EventStatus, extra: { reason?: string | null; set?: ReturnType<typeof sql> } = {}) {
  assertTransition(event.status, to);
  const result = await tx.execute(sql`UPDATE career_event_instances SET status = ${to}, status_reason = ${extra.reason ?? null}
    ${extra.set ? sql`, ${extra.set}` : sql``}
    WHERE career_save_id = ${event.career_save_id} AND id = ${event.id} AND status = ${event.status} RETURNING id`);
  if (result.rows.length !== 1) throw new CareerError(409, "Career event changed concurrently");
  event.status = to;
  event.status_reason = extra.reason ?? null;
}

/** REGISTRATION_OPEN -> REGISTRATION_CLOSED for many events in one statement (the history trigger checks each row). */
async function closeRegistrations(tx: CareerExecutor, events: InstanceRow[]) {
  const open = events.filter(e => e.status === "REGISTRATION_OPEN");
  if (!open.length) return;
  assertTransition("REGISTRATION_OPEN", "REGISTRATION_CLOSED");
  const updated = await tx.execute(sql`UPDATE career_event_instances SET status = 'REGISTRATION_CLOSED', status_reason = NULL
    WHERE career_save_id = ${open[0].career_save_id} AND status = 'REGISTRATION_OPEN' AND id IN (${sql.join(open.map(e => sql`${e.id}::uuid`), sql`, `)}) RETURNING id`);
  if (updated.rows.length !== open.length) throw new CareerError(409, "Career event changed concurrently");
  for (const e of open) { e.status = "REGISTRATION_CLOSED"; e.status_reason = null; }
}

// ------------------------------------------------------------------ seasons
export const calendarHash = (drafts: readonly EventInstanceDraft[]) => createHash("sha256").update(canonicalJson(drafts.map(d => [d.id, d.instanceKey, d.startDay, d.endDay, d.snapshot.resolvedFrom.definitionHash]))).digest("hex");

/** Create the season calendar once. Re-entry returns the stored season untouched. */
/** ANALYZE the busy Career tables (cheap: a sample; allowed inside a transaction, unlike VACUUM). */
export async function refreshCareerStatistics(tx: CareerExecutor) {
  for (const table of ["career_event_instances", "career_tournament_matches", "career_event_entries", "career_participant_bookings"])
    if ((await tx.execute(sql`SELECT to_regclass(${table}) IS NOT NULL AS ok`)).rows[0]?.ok === true) await tx.execute(sql.raw(`ANALYZE ${table}`));
}

export async function ensureSeason(tx: CareerExecutor, root: RootRow, season: number) {
  const existing = (await tx.execute(sql`SELECT * FROM career_seasons WHERE career_save_id = ${root.id} AND season = ${season}`)).rows[0];
  if (existing) return { season: existing, created: false };
  const version = Number(root.event_database_version);
  const drafts = generateSeason(root.world_seed, version, season);
  await tx.execute(sql`INSERT INTO career_seasons (career_save_id, season, event_database_version, calendar_generation_version, status, instance_count, calendar_hash)
    VALUES (${root.id}, ${season}, ${version}, ${CALENDAR_GENERATION_VERSION}, 'ACTIVE', ${drafts.length}, ${calendarHash(drafts)})`);
  await insertDrafts(tx, root, season, drafts);
  // Older editions get the midweek circuit (v16: every home area) added to every new season (the season's own hash stays its edition's).
  if (version < MIDWEEK_WORLD_EVENT_DATABASE) await addMidweek(tx, root, season, 1);
  if (version < PATHWAYS_EVENT_DATABASE) await addPathwayEvents(tx, root, season, 1);
  // A new season adds thousands of rows at once. Refresh the planner's statistics now: with none for this save yet it
  // can pick plans that run for minutes (a cohort query took 11+ minutes on a fresh save before this).
  await refreshCareerStatistics(tx);
  const created = (await tx.execute(sql`SELECT * FROM career_seasons WHERE career_save_id = ${root.id} AND season = ${season}`)).rows[0];
  return { season: created, created: true };
}

/**
 * The midweek pub circuit (Monday League, Wednesday Flier; v15 UK and Ireland, v16 every home area) for a Career on an older
 * edition: added once per season, only in weeks still ahead and only in areas that do not have it yet, so nothing already
 * played or entered changes. Idempotent (marker row + instance key).
 */
export async function ensureMidweekCircuit(tx: CareerExecutor, root: RootRow) {
  if (Number(root.event_database_version) >= MIDWEEK_WORLD_EVENT_DATABASE) return;
  const season = Number(root.current_season);
  if (!(await tx.execute(sql`SELECT 1 FROM career_seasons WHERE career_save_id = ${root.id} AND season = ${season}`)).rows.length) return;
  await addMidweek(tx, root, season, Number(root.current_week) + 1);
  await openRegistrations(tx, root.id, season, Number(root.current_week));
}
/**
 * v17 Challenger Tour Qualifiers for a Career on an older edition: added once per season, only in weeks still ahead
 * (and never in season 1, whose Challenger Tour is open to everyone). Idempotent (marker row + instance key).
 */
export async function ensurePathwayEvents(tx: CareerExecutor, root: RootRow) {
  if (Number(root.event_database_version) >= PATHWAYS_EVENT_DATABASE) return;
  const season = Number(root.current_season);
  if (!(await tx.execute(sql`SELECT 1 FROM career_seasons WHERE career_save_id = ${root.id} AND season = ${season}`)).rows.length) return;
  await addPathwayEvents(tx, root, season, Number(root.current_week) + 1);
  await openRegistrations(tx, root.id, season, Number(root.current_week));
}

/**
 * Move active saves to the current event catalogue without touching completed,
 * entered, or already-started events. Future unentered SPECIAL fixtures are
 * replaced with the playable v18 local 501 open; unsupported regional league
 * fixtures are replaced with the v18 league format. All other historical
 * snapshots remain pinned as they were played or entered.
 */
export async function ensureCurrentEventCatalogue(tx: CareerExecutor, root: RootRow) {
  const version = Number(root.event_database_version);
  if (version >= CURRENT_EVENT_DATABASE_VERSION) return;

  const season = Number(root.current_season);
  const hasSeason = (await tx.execute(sql`SELECT 1 FROM career_seasons
    WHERE career_save_id = ${root.id} AND season = ${season}`)).rows.length > 0;
  if (hasSeason) {
      const claimed = (await tx.execute(sql`INSERT INTO career_calendar_addons (career_save_id, season, addon)
      VALUES (${root.id}, ${season}, ${`career-events-v${CURRENT_EVENT_DATABASE_VERSION}`})
      ON CONFLICT DO NOTHING RETURNING season`)).rows.length > 0;
    if (claimed) {
      const refreshedKeys = [...V19_ADDED_EVENT_KEYS, ...V20_RENAMED_EVENT_KEYS, ...V21_CALENDAR_REFRESH_KEYS, ...V22_CALENDAR_REFRESH_KEYS, ...V23_CALENDAR_REFRESH_KEYS, ...V24_CALENDAR_REFRESH_KEYS, ...V25_CALENDAR_REFRESH_KEYS, ...V26_CALENDAR_REFRESH_KEYS, ...V28_CALENDAR_REFRESH_KEYS, ...V29_CALENDAR_REFRESH_KEYS, ...V30_CALENDAR_REFRESH_KEYS, ...V31_CALENDAR_REFRESH_KEYS, ...V32_WDF_RANKED_EVENT_KEYS, ...V35_WDF_RANKED_EVENT_KEYS, ...V36_WDF_AGE_EVENT_KEYS, ...V37_U23_WDF_FIXTURE_KEYS, ...V38_ADDED_EVENT_KEYS, ...V39_ADDED_EVENT_KEYS];
      await tx.execute(sql`DELETE FROM career_event_instances i
        WHERE i.career_save_id = ${root.id} AND i.season = ${season}
          AND i.start_week > ${Number(root.current_week)}
          AND i.status IN ('SCHEDULED','REGISTRATION_OPEN')
          AND (i.circuit IN ('SPECIAL','VAULT') OR i.definition_key IN ('regional-champions-league','pro-super-series','pro-super-series-finals')
            OR i.definition_key IN (${sql.join(refreshedKeys.map(key => sql`${key}`), sql`, `)}))
          AND NOT EXISTS (SELECT 1 FROM career_event_entries e
            WHERE e.career_save_id = i.career_save_id AND e.event_id = i.id)
          AND i.status IN ('SCHEDULED','REGISTRATION_OPEN')`);

      const replacements = generateSeason(root.world_seed, CURRENT_EVENT_DATABASE_VERSION, season,
        d => d.circuit === "VAULT" || d.key === "sudden-death-night" || d.key === "regional-champions-league" ||
          refreshedKeys.some(key => key === d.key))
        .filter(d => d.startWeek > Number(root.current_week));
      const present = new Set((await tx.execute(sql`SELECT instance_key FROM career_event_instances
        WHERE career_save_id = ${root.id} AND season = ${season}`)).rows.map((r: any) => String(r.instance_key)));
      await insertDrafts(tx, root, season, replacements.filter(d => !present.has(d.instanceKey)));
      // New events whose entry window has already begun open now (not at the next week's advance).
      await openRegistrations(tx, root.id, season, Number(root.current_week));

      const rows = (await tx.execute(sql`SELECT id, instance_key, start_day, snapshot
        FROM career_event_instances WHERE career_save_id = ${root.id} AND season = ${season}
        ORDER BY ordinal`)).rows as { id: string; instance_key: string; start_day: number; snapshot: InstanceSnapshot }[];
      const hash = createHash("sha256").update(canonicalJson(rows.map(r => [
        r.id, r.instance_key, Number(r.start_day), r.snapshot.resolvedFrom.definitionHash,
      ]))).digest("hex");
      await tx.execute(sql`UPDATE career_seasons SET instance_count = ${rows.length}, calendar_hash = ${hash}
        WHERE career_save_id = ${root.id} AND season = ${season}`);
    }
  }

  await tx.execute(sql`UPDATE career_saves SET event_database_version = ${CURRENT_EVENT_DATABASE_VERSION}
    WHERE id = ${root.id} AND event_database_version = ${version}`);
  root.event_database_version = CURRENT_EVENT_DATABASE_VERSION;
}
async function addPathwayEvents(tx: CareerExecutor, root: RootRow, season: number, fromWeek: number) {
  const claimed = (await tx.execute(sql`INSERT INTO career_calendar_addons (career_save_id, season, addon) VALUES (${root.id}, ${season}, 'pathways-v17')
    ON CONFLICT DO NOTHING RETURNING season`)).rows.length;
  if (!claimed) return;
  const drafts = generateSeason(root.world_seed, PATHWAYS_EVENT_DATABASE, season, d => d.key === CHALLENGER_QUALIFIER_KEY).filter(d => d.startWeek >= fromWeek);
  await insertDrafts(tx, root, season, drafts);
  // Pro Circuit events still ahead let this season's Q-School associates in (nothing played or entered changes).
  await tx.execute(sql`UPDATE career_event_instances SET snapshot = jsonb_set(snapshot, '{eligibility}', ${JSON.stringify(PRO_CIRCUIT_RULE)}::jsonb)
    WHERE career_save_id = ${root.id} AND season = ${season} AND definition_key = 'pro-circuit-championship' AND start_week >= ${fromWeek}
      AND status IN ('SCHEDULED','REGISTRATION_OPEN') AND snapshot->'eligibility' = ${JSON.stringify({ type: "TOUR_CARD" })}::jsonb`);
}
async function addMidweek(tx: CareerExecutor, root: RootRow, season: number, fromWeek: number) {
  const claimed = (await tx.execute(sql`INSERT INTO career_calendar_addons (career_save_id, season, addon) VALUES (${root.id}, ${season}, 'midweek-v16')
    ON CONFLICT DO NOTHING RETURNING season`)).rows.length;
  if (!claimed) return;
  const keys = new Set<string>(MIDWEEK_KEYS);
  const covered = new Set((await tx.execute(sql`SELECT DISTINCT locality_key FROM career_event_instances WHERE career_save_id = ${root.id} AND season = ${season}
    AND definition_key IN (${sql.join(MIDWEEK_KEYS.map(k => sql`${k}`), sql`, `)})`)).rows.map(r => String(r.locality_key)));
  const drafts = generateSeason(root.world_seed, MIDWEEK_WORLD_EVENT_DATABASE, season, d => keys.has(d.key))
    .filter(d => d.startWeek >= fromWeek && !covered.has(String(d.localityKey)));
  await insertDrafts(tx, root, season, drafts);
}

/**
 * Every instance must name a stored definition (foreign key). Startup syncs the shipped catalogues, but if that step
 * failed on a deployment the newest edition can be missing rows; add any shipped definition these drafts need
 * (insert-only, never rewrites a stored one) so creating a Career or a season never depends on startup having succeeded.
 */
async function ensureDraftDefinitions(tx: CareerExecutor, drafts: readonly EventInstanceDraft[]): Promise<Map<string, string>> {
  const wanted = new Map<string, { version: number; key: string }>();
  for (const d of drafts) wanted.set(`${d.eventDatabaseVersion}:${d.definitionKey}`, { version: d.eventDatabaseVersion, key: d.definitionKey });
  const hashes = new Map<string, string>(); // "version:key" -> the stored definition's hash
  if (!wanted.size) return hashes;
  const pairs = [...wanted.values()];
  const stored = (await tx.execute(sql`SELECT event_database_version, definition_key, definition_hash FROM career_event_definitions
    WHERE (event_database_version, definition_key) IN (${sql.join(pairs.map(p => sql`(${p.version}::int, ${p.key}::text)`), sql`, `)})`)).rows;
  for (const r of stored) hashes.set(`${Number(r.event_database_version)}:${String(r.definition_key)}`, String(r.definition_hash));
  const present = new Set(hashes.keys());
  const missing = pairs.flatMap(p => {
    if (present.has(`${p.version}:${p.key}`)) return [];
    const definition = catalogueFor(p.version).find(d => d.key === p.key);
    return definition ? [{ version: p.version, definition_key: definition.key, definition_hash: definitionHash(definition), circuit: definition.circuit,
      classification: definition.classification, definition }] : [];
  });
  if (!missing.length) return hashes;
  await tx.execute(sql`INSERT INTO career_event_definitions (event_database_version, definition_key, definition_hash, circuit, classification, definition)
    SELECT d.version, d.definition_key, d.definition_hash, d.circuit, d.classification, d.definition
    FROM jsonb_to_recordset(${packedRows(missing)}) AS d(version integer, definition_key text, definition_hash text, circuit text, classification text, definition jsonb)
    ON CONFLICT (event_database_version, definition_key) DO NOTHING`);
  for (const m of missing) if (!hashes.has(`${m.version}:${m.definition_key}`)) hashes.set(`${m.version}:${m.definition_key}`, m.definition_hash);
  return hashes;
}

export async function insertDrafts(tx: CareerExecutor, root: RootRow, season: number, drafts: readonly EventInstanceDraft[]) {
  const storedHash = await ensureDraftDefinitions(tx, drafts);
  // Send each snapshot as a patch on its stored definition when the stored definition is exactly the
  // shipped one (same hash); Postgres rebuilds the identical snapshot. About two thirds less to send.
  const defFor = new Map<string, { def: unknown; hash: string } | null>();
  const patchFor = (d: EventInstanceDraft) => {
    const k = `${d.eventDatabaseVersion}:${d.definitionKey}`;
    if (!defFor.has(k)) { const def = catalogueFor(d.eventDatabaseVersion).find(x => x.key === d.definitionKey); defFor.set(k, def ? { def, hash: definitionHash(def) } : null); }
    const ref = defFor.get(k);
    if (!ref || storedHash.get(k) !== ref.hash) return null;
    return snapshotPatch(ref.def, d.snapshot);
  };
  const rows = drafts.map(d => ({ id: d.id, season, instance_key: d.instanceKey, ordinal: d.ordinal, event_database_version: d.eventDatabaseVersion, definition_key: d.definitionKey,
    name: d.name, family: d.family, circuit: d.circuit, classification: d.classification, ranking_category: d.rankingCategory, presentation_tier: d.presentationTier,
    featured: d.featured, calendar_priority: d.calendarPriority, venue_key: d.venueKey, city: d.city, country: d.country, region: d.region, zone: d.zone,
    locality_key: d.localityKey, start_week: d.startWeek, end_week: d.endWeek, start_day: d.startDay, end_day: d.endDay,
    registration_opens_week: d.registrationOpensWeek, registration_closes_week: d.registrationClosesWeek, field_size: d.fieldSize,
    minimum_entrants: d.minimumEntrants, executable: d.executable, series_key: d.seriesKey, series_day: d.seriesDay,
    ...((p => (p ? { patch: p, def_hash: storedHash.get(`${d.eventDatabaseVersion}:${d.definitionKey}`) } : { snapshot: d.snapshot }))(patchFor(d))) }));
  for (let i = 0; i < rows.length; i += 150) {
    await tx.execute(sql`INSERT INTO career_event_instances (career_save_id, id, season, instance_key, ordinal, event_database_version, definition_key, name, family,
        circuit, classification, ranking_category, presentation_tier, featured, calendar_priority, venue_key, city, country, region, zone, locality_key,
        start_week, end_week, start_day, end_day, registration_opens_week, registration_closes_week, field_size, minimum_entrants, executable,
        series_key, series_day, status, status_reason, snapshot)
      SELECT ${root.id}::uuid, r.id, r.season, r.instance_key, r.ordinal, r.event_database_version, r.definition_key, r.name, r.family,
        r.circuit, r.classification, r.ranking_category, r.presentation_tier, r.featured, r.calendar_priority, r.venue_key, r.city, r.country, r.region, r.zone, r.locality_key,
        r.start_week, r.end_week, r.start_day, r.end_day, r.registration_opens_week, r.registration_closes_week, r.field_size, r.minimum_entrants, r.executable,
        r.series_key, r.series_day, CASE WHEN r.executable THEN 'SCHEDULED' ELSE 'CANCELLED' END,
        CASE WHEN r.executable THEN NULL ELSE 'INTENTIONALLY_BENCHED' END,
        CASE WHEN r.patch IS NULL THEN r.snapshot ELSE
          ((d.definition - ARRAY(SELECT jsonb_array_elements_text(r.patch->'del'))) || (r.patch->'set')
            || COALESCE((SELECT jsonb_object_agg(n.key, ((d.definition->n.key) - ARRAY(SELECT jsonb_array_elements_text(n.value->'del'))) || (n.value->'set'))
                         FROM jsonb_each(r.patch->'sub') n), '{}'::jsonb)) END
      FROM jsonb_to_recordset(${packedRows(rows.slice(i, i + 150))}) AS r(id uuid, season integer, instance_key text, ordinal integer,
        event_database_version integer, definition_key text, name text, family text, circuit text, classification text, ranking_category text,
        presentation_tier text, featured boolean, calendar_priority integer, venue_key text, city text, country text, region text, zone text, locality_key text,
        start_week integer, end_week integer, start_day integer, end_day integer, registration_opens_week integer, registration_closes_week integer,
        field_size integer, minimum_entrants integer, executable boolean, series_key text, series_day integer, snapshot jsonb, patch jsonb, def_hash text)
      LEFT JOIN career_event_definitions d ON r.patch IS NOT NULL AND d.event_database_version = r.event_database_version
        AND d.definition_key = r.definition_key AND d.definition_hash = r.def_hash
      ON CONFLICT DO NOTHING`);
  }
  // Local check (CAREER_SNAPSHOT_SELFCHECK=1): every stored snapshot must equal the one generated.
  if (process.env.CAREER_SNAPSHOT_SELFCHECK === "1") {
    for (let i = 0; i < drafts.length; i += 150) {
      const part = drafts.slice(i, i + 150).map(d => ({ id: d.id, snapshot: d.snapshot }));
      const bad = (await tx.execute(sql`SELECT count(*)::int n FROM career_event_instances e JOIN jsonb_to_recordset(${JSON.stringify(part)}::jsonb) AS f(id uuid, snapshot jsonb)
        ON e.id = f.id WHERE e.career_save_id = ${root.id}::uuid AND e.snapshot IS DISTINCT FROM f.snapshot`)).rows[0] as { n: number };
      if (Number(bad.n) > 0) throw new Error(`Career snapshot self-check failed: ${bad.n} instance snapshots differ`);
    }
    console.log(`[career] snapshot self-check passed for ${drafts.length} instances`);
  }
}

/** Open registration for every SCHEDULED instance whose window has begun. */
export async function openRegistrations(tx: CareerExecutor, saveId: string, season: number, week: number) {
  await tx.execute(sql`UPDATE career_event_instances SET status = 'REGISTRATION_OPEN'
    WHERE career_save_id = ${saveId} AND season = ${season} AND status = 'SCHEDULED' AND registration_opens_week <= ${week}`);
}

export async function loadInstances(tx: CareerExecutor, saveId: string, where: ReturnType<typeof sql>): Promise<InstanceRow[]> {
  return (await tx.execute(sql`SELECT * FROM career_event_instances WHERE career_save_id = ${saveId} AND ${where}`)).rows as InstanceRow[];
}

// ------------------------------------------------------------------ eligibility facts
type FactsContext = {
  season: number;
  careerStartDate: string;
  entitlements: Map<string, Set<string>>;   // participant -> target keys (ACTIVE, this season)
  results: { SAME: Map<string, Map<string, number>>; PREVIOUS: Map<string, Map<string, number>> }; // participant -> definition -> best position
  champions: Map<string, Set<string>>;      // previous-season "definition:ordinal" -> champion participant keys
};
// Per transaction: a save's start date doesn't change inside one, and field locks ask for it once per event.
const startDates = new WeakMap<object, Map<string, string>>();
async function careerStartDateForSave(tx: CareerExecutor, saveId: string): Promise<string> {
  const known = startDates.get(tx as object)?.get(saveId);
  if (known) return known;
  const value = await readCareerStartDate(tx, saveId);
  if (!startDates.has(tx as object)) startDates.set(tx as object, new Map());
  startDates.get(tx as object)!.set(saveId, value);
  return value;
}
async function readCareerStartDate(tx: CareerExecutor, saveId: string): Promise<string> {
  const row = (await tx.execute(sql`SELECT COALESCE(to_char(p.career_start_date, 'YYYY-MM-DD'),
      to_char(date_trunc('year', s.created_at)::date, 'YYYY-MM-DD')) AS start_date
    FROM career_saves s LEFT JOIN career_profiles p ON p.career_save_id = s.id WHERE s.id = ${saveId}`)).rows[0];
  if (!row?.start_date) throw new Error(`Career start date missing for save ${saveId}`);
  return String(row.start_date);
}
function collectResultKeys(rule: Rule, out: Set<string>) {
  if ("all" in rule) rule.all.forEach(r => collectResultKeys(r, out));
  else if ("any" in rule) rule.any.forEach(r => collectResultKeys(r, out));
  else if ("not" in rule) collectResultKeys(rule.not, out);
  else if (rule.type === "EVENT_RESULT") out.add(rule.definitionKey);
}
export async function loadFactsContext(tx: CareerExecutor, saveId: string, season: number, rules: readonly Rule[], participants?: readonly string[]): Promise<FactsContext> {
  const careerStartDate = await careerStartDateForSave(tx, saveId);
  const filter = participants ? sql`AND recipient_key IN (${sql.join(participants.map(p => sql`${p}`), sql`, `)})` : sql``;
  const entitlements = new Map<string, Set<string>>();
  if (!participants || participants.length) {
    for (const row of (await tx.execute(sql`SELECT recipient_key, target_key FROM career_qualification_entitlements
      WHERE career_save_id = ${saveId} AND target_season = ${season} AND status = 'ACTIVE' ${filter}`)).rows) {
      const key = String(row.recipient_key);
      if (!entitlements.has(key)) entitlements.set(key, new Set());
      entitlements.get(key)!.add(String(row.target_key));
    }
  }
  const definitions = new Set<string>();
  rules.forEach(rule => collectResultKeys(rule, definitions));
  const results = await loadResultFacts(tx, saveId, season, definitions);
  return { season, careerStartDate, entitlements, results, champions: await previousChampions(tx, saveId, season) };
}
/** Best finishing position per participant/definition this season and last (only for EVENT_RESULT rules in play). */
async function loadResultFacts(tx: CareerExecutor, saveId: string, season: number, definitions: ReadonlySet<string>): Promise<FactsContext["results"]> {
  const results = { SAME: new Map<string, Map<string, number>>(), PREVIOUS: new Map<string, Map<string, number>>() };
  if (definitions.size) {
    for (const row of (await tx.execute(sql`SELECT participant_key, definition_key, season, MIN(finishing_position) AS best FROM career_event_results
      WHERE career_save_id = ${saveId} AND season IN (${season}, ${season - 1}) AND definition_key IN (${sql.join([...definitions].map(d => sql`${d}`), sql`, `)})
      GROUP BY participant_key, definition_key, season`)).rows) {
      const bucket = Number(row.season) === season ? results.SAME : results.PREVIOUS;
      const key = String(row.participant_key);
      if (!bucket.has(key)) bucket.set(key, new Map());
      bucket.get(key)!.set(String(row.definition_key), Number(row.best));
    }
  }
  return results;
}
/** Last season's champions: closed history, so loaded once per transaction (every field lock reads it). */
const championsByTx = new WeakMap<CareerExecutor, Map<string, Map<string, Set<string>>>>();
async function previousChampions(tx: CareerExecutor, saveId: string, season: number) {
  const memo = championsByTx.get(tx) ?? new Map<string, Map<string, Set<string>>>();
  championsByTx.set(tx, memo);
  const cached = memo.get(`${saveId}:${season}`);
  if (cached) return cached;
  const champions = new Map<string, Set<string>>();
  for (const row of (await tx.execute(sql`SELECT definition_key, ordinal, champion_participant_key FROM career_event_instances
    WHERE career_save_id = ${saveId} AND season = ${season - 1} AND status = 'COMPLETED'`)).rows) {
    const key = `${row.definition_key}:${row.ordinal}`;
    if (!champions.has(key)) champions.set(key, new Set());
    champions.get(key)!.add(String(row.champion_participant_key));
  }
  memo.set(`${saveId}:${season}`, champions);
  return champions;
}

export function factsFor(participant: { key: string; kind: "HUMAN" | "NPC"; country: string; zone: string; locality: string | null; professionalStatus: "AMATEUR" | "PROFESSIONAL"; tourCard: boolean | null; rankings: Record<string, number>;
  age?: number | null; identity?: CareerIdentity | null; womenEligible?: boolean },
  ctx: FactsContext, event: InstanceRow, invited = false): ParticipantFacts {
  // A6.5: the human's age is taken on THIS event's start date (Career-world time).
  const age = participant.identity !== undefined ? careerAge(participant.identity, event.season, event.start_day) : participant.age;
  const eventDate = careerDate(participant.identity?.careerStartDate ?? ctx.careerStartDate, event.season, event.start_day);
  const ageOnYearEnd = participant.identity?.dateOfBirth
    ? ageOnCalendarYearEnd(participant.identity.dateOfBirth, eventDate)
    : participant.kind === "NPC" ? npcAgeAtYearEnd(age, eventDate, participant.key) : null;
  return { ...participant, age, ageOnYearEnd, zone: participant.zone as ParticipantFacts["zone"],
    entitlementTargets: ctx.entitlements.get(participant.key) ?? new Set(), invited: invited || humanInvited(participant, event),
    results: { SAME: ctx.results.SAME.get(participant.key) ?? new Map(), PREVIOUS: ctx.results.PREVIOUS.get(participant.key) ?? new Map() },
    defendingChampion: ctx.champions.get(`${event.definition_key}:${event.ordinal}`)?.has(participant.key) ?? false };
}
/**
 * v6: NPC invitations are sampled during field assembly, which the human never passes through.
 * The human is invited on the published World Ranking instead: inside the event's invitation
 * count. Deterministic and explainable; v1–v5 saves keep "never invited".
 */
export function humanInvited(participant: { kind: "HUMAN" | "NPC"; rankings: Record<string, number> }, event: InstanceRow): boolean {
  const policy = event.snapshot.invitationPolicy;
  const rank = participant.rankings["pro-world"];
  return participant.kind === "HUMAN" && Number(event.event_database_version) >= 6 && !!policy && rank !== undefined && rank <= policy.count;
}
const buildNpcParticipant = (npc: Npc, providers: CalendarProviders) => ({ key: npc.id, kind: "NPC" as const, ...npcFacts(npc), age: npc.age, womenEligible: npc.worldKey.startsWith("women:"),
  professionalStatus: providers.sportingStatus.npcProfessionalStatus?.(npc) ?? npc.professionalStatus, tourCard: providers.sportingStatus.npcTourCard(npc), rankings: providers.sportingStatus.rankings(npc.id) });
/**
 * An NPC's facts don't depend on the event, and every field lock of a week used to rebuild them for every NPC (about
 * 2,000 NPCs x ~90 events a week). Cached per NPC object (NPCs are reloaded each week) and per providers binding.
 */
const participantCache = new WeakMap<Npc, { providers: CalendarProviders; value: ReturnType<typeof buildNpcParticipant> }>();
export const npcParticipant = (npc: Npc, providers: CalendarProviders) => {
  const hit = participantCache.get(npc);
  if (hit && hit.providers === providers) return hit.value;
  const value = buildNpcParticipant(npc, providers);
  participantCache.set(npc, { providers, value });
  return value;
};
export const humanParticipant = (root: RootRow, providers: CalendarProviders) => {
  const profile = providers.sportingStatus.human(root);
  return { key: HUMAN, kind: "HUMAN" as const, country: profile.country, zone: profile.zone, locality: profile.locality,
    professionalStatus: profile.professionalStatus, tourCard: profile.tourCard, rankings: providers.sportingStatus.rankings(HUMAN), identity: rootIdentity(root),
    womenEligible: root.settings_snapshot?.competitionCategory === "WOMEN" };
};
export const evaluate = (event: InstanceRow, facts: ParticipantFacts): RuleOutcome => evaluateRule(event.snapshot.eligibility, facts);

// ------------------------------------------------------------------ bookings / conflicts
export async function bookedParticipants(tx: CareerExecutor, saveId: string, season: number, fromDay: number, toDay: number): Promise<Set<string>> {
  return new Set((await tx.execute(sql`SELECT DISTINCT participant_key FROM career_participant_bookings
    WHERE career_save_id = ${saveId} AND season = ${season} AND day BETWEEN ${fromDay} AND ${toDay}`)).rows.map(row => String(row.participant_key)));
}
/** Participants booked on any of the given days (a league's nights). */
export async function bookedOnDays(tx: CareerExecutor, saveId: string, season: number, days: readonly number[]): Promise<Set<string>> {
  if (!days.length) return new Set();
  return new Set((await tx.execute(sql`SELECT DISTINCT participant_key FROM career_participant_bookings
    WHERE career_save_id = ${saveId} AND season = ${season} AND day IN (${sql.join(days.map(d => sql`${d}`), sql`, `)})`)).rows.map(row => String(row.participant_key)));
}
export async function insertBookings(tx: CareerExecutor, saveId: string, season: number, event: InstanceRow, participants: readonly string[]) {
  if (!participants.length) return;
  await tx.execute(bookingsInsert(saveId, season, event, participants));
}
/** The bookings INSERT, also composed into lockField's entries write (one round trip). */
function bookingsInsert(saveId: string, season: number, event: InstanceRow, participants: readonly string[]) {
  // A league books only its weekly nights, so its players keep their other events in between.
  const rows = participants.flatMap(key => playingDays(event).map(day => ({ participant_key: key, day })));
  // Primary key (save, season, participant, day) makes a double booking impossible even if code regresses.
  return sql`INSERT INTO career_participant_bookings (career_save_id, season, participant_key, day, event_id)
    SELECT ${saveId}::uuid, ${season}, b.participant_key, b.day, ${event.id}::uuid FROM jsonb_to_recordset(${packedRows(rows)}) AS b(participant_key text, day integer)`;
}
// Per transaction and season: which events sit in an exclusive group (snapshots never change), so each lock reads
// entries by id instead of scanning every event's snapshot JSON.
const exclusiveEvents = new WeakMap<object, Map<string, { id: string; key: string; variant: string }[]>>();
async function exclusiveConflicts(tx: CareerExecutor, saveId: string, event: InstanceRow): Promise<Set<string>> {
  const group = event.snapshot.exclusiveGroup;
  if (!group) return new Set();
  const cacheKey = `${saveId}:${event.season}`;
  let grouped = exclusiveEvents.get(tx as object)?.get(cacheKey);
  if (!grouped) {
    grouped = (await tx.execute(sql`SELECT id, snapshot->'exclusiveGroup'->>'key' AS key, snapshot->'exclusiveGroup'->>'variant' AS variant
      FROM career_event_instances WHERE career_save_id = ${saveId} AND season = ${event.season} AND snapshot ? 'exclusiveGroup'
        AND snapshot->'exclusiveGroup'->>'key' IS NOT NULL`)).rows.map(r => ({ id: String(r.id), key: String(r.key), variant: String(r.variant) }));
    if (!exclusiveEvents.has(tx as object)) exclusiveEvents.set(tx as object, new Map());
    exclusiveEvents.get(tx as object)!.set(cacheKey, grouped);
  }
  const others = grouped.filter(g => g.key === group.key && g.variant !== group.variant && g.variant !== "null").map(g => g.id);
  if (!others.length) return new Set();
  await flushLocks(tx, activePreload.get(tx as object));
  return new Set((await tx.execute(sql`SELECT DISTINCT participant_key FROM career_event_entries
    WHERE career_save_id = ${saveId} AND status <> 'WITHDRAWN'
      AND event_id IN (${sql.join(others.map(id => sql`${id}::uuid`), sql`, `)})`)).rows.map(row => String(row.participant_key)));
}
export { exclusiveConflicts };

/**
 * Players contracted to a multi-day series (a Premier League's nights, a Q-School stage): everyone in the series'
 * day-1 field is committed to its later days, so other events on those days cannot take them, as in real life.
 */
// Per transaction and season: every later series day's dates (the schedule doesn't move), so events that overlap none skip the query.
const seriesLaterDays = new WeakMap<object, Map<string, { key: string; start: number; end: number }[]>>();
async function seriesCommitments(tx: CareerExecutor, saveId: string, event: InstanceRow): Promise<string[]> {
  const cacheKey = `${saveId}:${event.season}`;
  let days = seriesLaterDays.get(tx as object)?.get(cacheKey);
  if (!days) {
    days = (await tx.execute(sql`SELECT series_key, start_day, end_day FROM career_event_instances
      WHERE career_save_id = ${saveId} AND season = ${event.season} AND series_key IS NOT NULL AND series_day > 1`)).rows
      .map(r => ({ key: String(r.series_key), start: Number(r.start_day), end: Number(r.end_day) }));
    if (!seriesLaterDays.has(tx as object)) seriesLaterDays.set(tx as object, new Map());
    seriesLaterDays.get(tx as object)!.set(cacheKey, days);
  }
  if (!days.some(d => d.key !== event.series_key && d.start <= Number(event.end_day) && d.end >= Number(event.start_day))) return [];
  // Series with a later day overlapping this event (few rows), then their day-1 fields.
  const series = (await tx.execute(sql`SELECT DISTINCT series_key FROM career_event_instances
    WHERE career_save_id = ${saveId} AND season = ${event.season} AND series_key IS NOT NULL AND series_day > 1
      AND series_key IS DISTINCT FROM ${event.series_key}::text AND status NOT IN ('COMPLETED','CANCELLED')
      AND start_day <= ${event.end_day}::int AND end_day >= ${event.start_day}::int`)).rows.map(row => String(row.series_key));
  if (!series.length) return [];
  // Day-1 fields only change when a first day locks (lockField forgets these then), so the same series set is read once.
  const fieldsKey = `${saveId}:${event.season}:${[...series].sort().join("|")}`;
  const fields = seriesFields.get(tx as object)?.get(fieldsKey);
  if (fields) return fields;
  const read = await readSeriesFields(tx, saveId, event, series);
  if (!seriesFields.has(tx as object)) seriesFields.set(tx as object, new Map());
  seriesFields.get(tx as object)!.set(fieldsKey, read);
  return read;
}
const seriesFields = new WeakMap<object, Map<string, string[]>>();
/** The preload whose field-lock writes are being held back in this transaction (see flushLocks). */
const activePreload = new WeakMap<object, LockPreload>();
async function readSeriesFields(tx: CareerExecutor, saveId: string, event: InstanceRow, series: string[]): Promise<string[]> {
  await flushLocks(tx, activePreload.get(tx as object));
  return (await tx.execute(sql`SELECT DISTINCT e.participant_key FROM career_event_instances d1 JOIN career_event_entries e
      ON e.career_save_id = d1.career_save_id AND e.event_id = d1.id
    WHERE d1.career_save_id = ${saveId} AND d1.season = ${event.season} AND d1.series_day = 1
      AND d1.series_key IN (${sql.join(series.map(k => sql`${k}`), sql`, `)}) AND e.status = 'CONFIRMED' AND e.participant_kind = 'NPC'`)).rows.map(row => String(row.participant_key));
}

// ------------------------------------------------------------------ week preload (batched field locks)
/**
 * What every field lock of one week reads, loaded once and kept current in memory as each event locks
 * (bookings added/removed, entitlements consumed). lockField reads it instead of querying per event;
 * results are identical to the per-event queries because nothing else writes these rows mid-week.
 */
export type LockPreload = {
  season: number;
  bookings: Map<number, Map<string, string>>;        // day -> participant -> event
  entries: Map<string, Record<string, unknown>[]>;   // event -> non-withdrawn entries
  entitlements: { id: string; recipient_key: string; recipient_kind: string; target_key: string; consumption: string; active: boolean }[]; // ACTIVE at load, query order
  results: FactsContext["results"];
  /** Field-lock writes held back and sent together (flushLocks): one round trip each instead of one per event. */
  pending?: { entries: { event: InstanceRow; week: number; additions: NewEntry[] }[]; locked: { event: InstanceRow; entrants: number }[] };
};

/** Write the held-back entries, bookings and DRAW_PENDING moves in two statements. Safe to call any time; a no-op when empty. */
export async function flushLocks(tx: CareerExecutor, pre: LockPreload | undefined) {
  const p = pre?.pending;
  if (!p || (!p.entries.length && !p.locked.length)) return;
  const entries = p.entries.splice(0), locked = p.locked.splice(0);
  if (entries.length) {
    const saveId = entries[0].event.career_save_id;
    const rows = entries.flatMap(x => x.additions.map(a => ({ ...a, event_id: x.event.id, season: x.event.season, week: x.week })));
    const bookings = entries.flatMap(x => x.additions.flatMap(a => playingDays(x.event).map(day => ({ participant_key: a.participant_key, day, event_id: x.event.id, season: x.event.season }))));
    await tx.execute(sql`WITH entries AS (INSERT INTO career_event_entries (career_save_id, event_id, participant_key, participant_kind, npc_id, source, entitlement_id, status, entered_season, entered_week, entered_tier)
      SELECT ${saveId}::uuid, a.event_id, a.participant_key, a.participant_kind, a.npc_id, a.source, a.entitlement_id, 'CONFIRMED', a.season, a.week, a.tier
      FROM jsonb_to_recordset(${packedRows(rows)}) AS a(event_id uuid, season integer, week integer, participant_key text, participant_kind text, npc_id uuid, source text, entitlement_id uuid, tier text) RETURNING 1)
      INSERT INTO career_participant_bookings (career_save_id, season, participant_key, day, event_id)
      SELECT ${saveId}::uuid, b.season, b.participant_key, b.day, b.event_id FROM jsonb_to_recordset(${packedRows(bookings)}) AS b(participant_key text, day integer, event_id uuid, season integer)`);
  }
  if (locked.length) {
    const saveId = locked[0].event.career_save_id;
    const moved = await tx.execute(sql`UPDATE career_event_instances i SET status = 'DRAW_PENDING', status_reason = NULL, entrant_count = v.entrants, field_locked_at = NOW()
      FROM jsonb_to_recordset(${packedRows(locked.map(l => ({ id: l.event.id, entrants: l.entrants })))}) AS v(id uuid, entrants integer)
      WHERE i.career_save_id = ${saveId} AND i.id = v.id AND i.status = 'REGISTRATION_CLOSED' RETURNING i.id`);
    if (moved.rows.length !== locked.length) throw new CareerError(409, "Career event changed concurrently");
  }
}
export async function preloadLocks(tx: CareerExecutor, saveId: string, season: number, events: readonly InstanceRow[]): Promise<LockPreload> {
  const days = new Set<number>();
  for (const e of events) {
    if (e.snapshot.format.structure === "LEAGUE") playingDays(e).forEach(d => days.add(d));
    else for (let d = e.start_day; d <= e.end_day; d++) days.add(d);
  }
  const bookings = new Map<number, Map<string, string>>();
  if (days.size) for (const r of (await tx.execute(sql`SELECT day, participant_key, event_id FROM career_participant_bookings
      WHERE career_save_id = ${saveId} AND season = ${season} AND day IN (${sql.join([...days].map(d => sql`${d}`), sql`, `)})`)).rows) {
    const day = Number(r.day);
    if (!bookings.has(day)) bookings.set(day, new Map());
    bookings.get(day)!.set(String(r.participant_key), String(r.event_id));
  }
  const entries = new Map<string, Record<string, unknown>[]>(events.map(e => [e.id, []]));
  if (events.length) for (const r of (await tx.execute(sql`SELECT * FROM career_event_entries WHERE career_save_id = ${saveId} AND status <> 'WITHDRAWN'
      AND event_id IN (${sql.join(events.map(e => sql`${e.id}::uuid`), sql`, `)})`)).rows) entries.get(String(r.event_id))?.push(r);
  const entitlements = (await tx.execute(sql`SELECT id, recipient_key, recipient_kind, target_key, consumption FROM career_qualification_entitlements
      WHERE career_save_id = ${saveId} AND target_season = ${season} AND status = 'ACTIVE' ORDER BY created_at, source_position NULLS LAST, id`)).rows
    .map(r => ({ id: String(r.id), recipient_key: String(r.recipient_key), recipient_kind: String(r.recipient_kind), target_key: String(r.target_key), consumption: String(r.consumption), active: true }));
  const definitions = new Set<string>();
  events.forEach(e => collectResultKeys(e.snapshot.eligibility, definitions));
  return { season, bookings, entries, entitlements, results: await loadResultFacts(tx, saveId, season, definitions) };
}
function bookedFrom(pre: LockPreload, days: readonly number[]) {
  const out = new Set<string>();
  for (const d of days) for (const key of pre.bookings.get(d)?.keys() ?? []) out.add(key);
  return out;
}
function rememberBookings(pre: LockPreload, event: InstanceRow, participants: readonly string[]) {
  for (const key of participants) for (const d of playingDays(event)) {
    if (!pre.bookings.has(d)) pre.bookings.set(d, new Map());
    pre.bookings.get(d)!.set(key, event.id);
  }
}
/** The same facts loadFactsContext returns, from the preload (ACTIVE entitlements as they stand now). */
async function factsFromPreload(tx: CareerExecutor, saveId: string, pre: LockPreload): Promise<FactsContext> {
  const entitlements = new Map<string, Set<string>>();
  for (const e of pre.entitlements) if (e.active) {
    if (!entitlements.has(e.recipient_key)) entitlements.set(e.recipient_key, new Set());
    entitlements.get(e.recipient_key)!.add(e.target_key);
  }
  return { season: pre.season, careerStartDate: await careerStartDateForSave(tx, saveId), entitlements, results: pre.results,
    champions: await previousChampions(tx, saveId, pre.season) };
}
export function forgetBookings(pre: LockPreload | undefined, eventId: string) {
  if (pre) for (const day of pre.bookings.values()) for (const [key, id] of day) if (id === eventId) day.delete(key);
}

// ------------------------------------------------------------------ field assembly
/** tier: the NPC's tier when entered (it can change during a season; nothing else records it at the time). */
type NewEntry = { participant_key: string; participant_kind: "HUMAN" | "NPC"; npc_id: string | null; source: string; entitlement_id: string | null; tier?: string | null };

/**
 * Lock the field: human entries, series carry-over, entitlement intake,
 * reserved qualifying places where general filler is disabled, invitations,
 * then deterministic weighted open selection. Writes entries,
 * bookings and consumed entitlements once; the instance then leaves
 * REGISTRATION_CLOSED so this can never run twice for the same event.
 */
export async function lockField(tx: CareerExecutor, root: RootRow, event: InstanceRow, npcs: readonly Npc[], providers: CalendarProviders, week: number, pre?: LockPreload,
  committed?: ReadonlyMap<number, ReadonlySet<string>>): Promise<{ locked: boolean; entrants: number }> {
  try { return await lockFieldOnce(tx, root, event, npcs, providers, week, pre, committed); }
  // A series' first day sets who is committed to its later days: forget the remembered commitments once one locks.
  finally { if (event.series_key && Number(event.series_day) === 1) seriesFields.delete(tx as object); }
}
async function lockFieldOnce(tx: CareerExecutor, root: RootRow, event: InstanceRow, npcs: readonly Npc[], providers: CalendarProviders, week: number, pre?: LockPreload,
  committed?: ReadonlyMap<number, ReadonlySet<string>>): Promise<{ locked: boolean; entrants: number }> {
  const saveId = root.id, snapshot = event.snapshot;
  if (pre && pre.season !== event.season) throw new Error("Lock preload is for another season");
  const eventDays = event.snapshot.format.structure === "LEAGUE" ? playingDays(event) : Array.from({ length: event.end_day - event.start_day + 1 }, (_, i) => event.start_day + i);
  const booked = pre ? bookedFrom(pre, eventDays) : event.snapshot.format.structure === "LEAGUE" ? await bookedOnDays(tx, saveId, event.season, eventDays)
    : await bookedParticipants(tx, saveId, event.season, event.start_day, event.end_day);
  const excluded = await exclusiveConflicts(tx, saveId, event);
  for (const key of await seriesCommitments(tx, saveId, event)) excluded.add(key);
  // Club regulars are committed to their league nights (see teamNightCommitments), including future nights a
  // league-format event would book.
  if (committed?.size) for (const day of eventDays) for (const key of committed.get(day) ?? []) excluded.add(key);
  const existing = pre ? pre.entries.get(event.id) ?? [] : (await tx.execute(sql`SELECT * FROM career_event_entries WHERE career_save_id = ${saveId} AND event_id = ${event.id} AND status <> 'WITHDRAWN'`)).rows;
  const taken = new Set(existing.map(row => String(row.participant_key)));
  const capacity = event.field_size;
  const additions: NewEntry[] = [];
  const consumed: string[] = [];
  const ctx = pre ? await factsFromPreload(tx, saveId, pre) : await loadFactsContext(tx, saveId, event.season, [snapshot.eligibility]);
  const free = (npc: Npc) => !taken.has(npc.id) && !booked.has(npc.id) && !excluded.has(npc.id);
  const add = (npc: Npc, source: string, entitlementId: string | null = null) => {
    taken.add(npc.id); additions.push({ participant_key: npc.id, participant_kind: "NPC", npc_id: npc.id, source, entitlement_id: entitlementId, tier: npc.tier });
  };
  // Several steps below ask about the same NPC; each answer is computed once per lock.
  const eligibleMemo = new Map<string, boolean>();
  const eligible = (npc: Npc, invited = false) => {
    const key = invited ? `i:${npc.id}` : npc.id;
    let answer = eligibleMemo.get(key);
    if (answer === undefined) eligibleMemo.set(key, answer = evaluate(event, factsFor(npcParticipant(npc, providers), ctx, event, invited)).eligible);
    return answer;
  };
  const byId = new Map(npcs.map(npc => [npc.id, npc]));
  const tierOf = (npc: Npc) => providers.sportingStatus.selectionTier?.(npc) ?? npc.tier;

  if (snapshot.fieldPolicy === "SERIES_FIRST_DAY" && event.series_key) {
    await flushLocks(tx, pre);
    const first = (await tx.execute(sql`SELECT e.participant_key, e.participant_kind FROM career_event_entries e JOIN career_event_instances i
        ON i.career_save_id = e.career_save_id AND i.id = e.event_id
      WHERE e.career_save_id = ${saveId} AND i.season = ${event.season} AND i.series_key = ${event.series_key} AND i.series_day = 1 AND e.status = 'CONFIRMED'
      ORDER BY e.participant_key`)).rows;
    for (const row of first) {
      const npc = byId.get(String(row.participant_key));
      if (npc && free(npc) && taken.size < capacity) add(npc, "SERIES");
    }
  }
  if (snapshot.entitlementIntake.length) {
    const intake = new Set(snapshot.entitlementIntake);
    const rows = pre ? pre.entitlements.filter(e => e.active && e.recipient_kind === "NPC" && intake.has(e.target_key))
      : (await tx.execute(sql`SELECT id, recipient_key, consumption FROM career_qualification_entitlements
      WHERE career_save_id = ${saveId} AND target_season = ${event.season} AND status = 'ACTIVE' AND recipient_kind = 'NPC'
        AND target_key IN (${sql.join(snapshot.entitlementIntake.map(k => sql`${k}`), sql`, `)})
      ORDER BY created_at, source_position NULLS LAST, id`)).rows;
    for (const row of rows) {
      const npc = byId.get(String(row.recipient_key));
      if (!npc || !free(npc) || taken.size >= capacity || !eligible(npc)) continue;
      add(npc, "ENTITLEMENT", String(row.id));
      if (row.consumption === "SINGLE_USE") consumed.push(String(row.id));
    }
  }
  // Q-School Final Stage: First Stage qualifiers come first, then exempt places (eligible non-card holders in the
  // pathway, strongest first) fill the field, as the real Final Stage does. The human still has to qualify.
  const qSchoolFinal = snapshot.qSchool?.stage === "FINAL";
  if (qSchoolFinal && snapshot.fieldPolicy !== "SELECTION" && taken.size < capacity) {
    const intake = snapshot.entitlementIntake;
    const exempt = (npc: Npc) => { const facts = factsFor(npcParticipant(npc, providers), ctx, event);
      return evaluate(event, { ...facts, entitlementTargets: new Set([...facts.entitlementTargets, ...intake]) }).eligible; };
    const pool = npcs.filter(npc => npc.status === "ACTIVE" && free(npc) && exempt(npc));
    const exemptRng = scopedRandom(root.world_seed, CALENDAR_GENERATION_VERSION, "q-school-exempt", event.season, event.instance_key);
    for (const npc of weightedSample(pool, npc => 0.05 + tierWeight(snapshot.npcTierWeights, npc, tierOf), capacity - taken.size, exemptRng)) add(npc, "SELECTION");
  }
  const rng = scopedRandom(root.world_seed, CALENDAR_GENERATION_VERSION, "field", event.season, event.instance_key);
  // Later days of a series copy day 1. Anyone from day 1 who cannot play is replaced for that day only from the
  // eligible pool; for an invitation series that is a one-night "contender", favouring players local to the venue
  // (as the 2019 Premier League replaced an absent player).
  if (snapshot.fieldPolicy === "SERIES_FIRST_DAY" && !qSchoolFinal && taken.size < capacity) {
    const pool = npcs.filter(npc => npc.status === "ACTIVE" && free(npc) && eligible(npc, true));
    const geo = { country: event.country, zone: event.zone, localityKey: event.locality_key };
    const seriesRng = scopedRandom(root.world_seed, CALENDAR_GENERATION_VERSION, "series-top-up", event.season, event.instance_key);
    for (const npc of weightedSample(pool, npc => Math.max(0.01, tierWeight(snapshot.npcTierWeights, npc, tierOf) * geographyWeight(snapshot.geography, geo, npc)),
      capacity - taken.size, seriesRng)) add(npc, "SELECTION");
  }
  if (snapshot.invitationPolicy && snapshot.fieldPolicy === "SELECTION") {
    const policy = snapshot.invitationPolicy;
    // No-general-filler selection events still have genuine qualifying places
    // outside their invitation quota (e.g. Palace's 32 + 96). A zero filler
    // target must not discard them, nor may invitations consume the qualifying
    // pool first. Preserve eligibility, quotas and weights; intake qualifiers
    // before sampling invitations. Scarce-field attendance policies are unchanged.
    if (snapshot.npcFill[0] === 0 && snapshot.npcFill[1] === 0) {
      const need = Math.max(0, capacity - policy.count - taken.size);
      const pool = npcs.filter(npc => free(npc) && eligible(npc));
      const geo = { country: event.country, zone: event.zone, localityKey: event.locality_key };
      for (const npc of weightedSample(pool, npc => tierWeight(snapshot.npcTierWeights, npc, tierOf) * geographyWeight(snapshot.geography, geo, npc), need, rng))
        add(npc, "SELECTION");
    }
    const need = Math.min(capacity - taken.size, policy.count - additions.filter(a => a.source === "INVITATION").length);
    const pool = npcs.filter(npc => free(npc) && eligible(npc, true));
    for (const npc of weightedSample(pool, npc => tierWeight(policy.tierWeights, npc, tierOf), need, rng)) add(npc, "INVITATION");
  }
  // v13 pairs: World Cup national selection replaces open selection (each country's top two on the World Ranking).
  const pairs = snapshot.format.sideSize === 2;
  let teams: PairRow[] = [];
  if (pairs && snapshot.format.pairing === "NATION") {
    const rank = (key: string) => selectionRank(providers.sportingStatus.rankings(key));
    const worldCup = snapshot.format.structure === "WORLD_CUP";
    const candidates: PairCandidate[] = [];
    for (const npc of npcs) {
      if (npc.status !== "ACTIVE" || !free(npc)) continue;
      const candidateRank = rank(npc.id) ?? (worldCup ? nationalFallbackRank(npc.tier) : undefined);
      if (candidateRank !== undefined) candidates.push({ key: npc.id, npcId: npc.id,
        country: dartsNation(npc.nationality, npcFacts(npc).locality), rank: candidateRank });
    }
    const human = humanParticipant(root, providers);
    if (root.status === "ACTIVE" && rank(HUMAN) !== undefined && !booked.has(HUMAN) && !excluded.has(HUMAN) && !taken.has(HUMAN))
      candidates.push({ key: HUMAN, npcId: null, country: dartsNation(human.country, human.locality), rank: rank(HUMAN)! });
    const selected = nationTeams(candidates, Math.floor((capacity - taken.size) / 2));
    for (const p of selected.players) {
      if (p.key === HUMAN) { taken.add(HUMAN); additions.push({ participant_key: HUMAN, participant_kind: "HUMAN", npc_id: null, source: "INVITATION", entitlement_id: null }); }
      else add(byId.get(p.key)!, "INVITATION");
    }
    teams = selected.teams;
  } else if (snapshot.fieldPolicy === "SELECTION") {
    const fill = (MIDWEEK_KEYS as readonly string[]).includes(event.definition_key) ? MIDWEEK_FIELD_FILL : snapshot.npcFill;
    // Fields aim for capacity: an event's turnout range only ever drew the random stream (kept so draws stay
    // reproducible). Every save, new or existing, gets full fields whenever enough eligible players exist.
    fillTarget(capacity, fill, rng);
    const target = capacity;
    const pool = npcs.filter(npc => free(npc) && eligible(npc));
    const geo = { country: event.country, zone: event.zone, localityKey: event.locality_key };
    for (const npc of weightedSample(pool, npc => tierWeight(snapshot.npcTierWeights, npc, tierOf) * geographyWeight(snapshot.geography, geo, npc), target - taken.size, rng)) add(npc, "SELECTION");
  }
  // v14+: a short local, county or regional selection field is topped up to capacity with guests from further
  // afield (nearest first, same level and status rules, only their home location relaxed).
  if (!pairs && guestTopUpApplies(event) && taken.size < capacity) {
    const guest = (npc: Npc) => guestEligible(event, factsFor(npcParticipant(npc, providers), ctx, event));
    const geo = { country: event.country, zone: event.zone, localityKey: event.locality_key };
    const pool = npcs.filter(npc => free(npc) && guest(npc));
    const topUp = scopedRandom(root.world_seed, CALENDAR_GENERATION_VERSION, "field-top-up", event.season, event.instance_key);
    for (const npc of weightedSample(pool, npc => tierWeight(snapshot.npcTierWeights, npc, tierOf) * Math.max(0.01, geographyWeight(snapshot.geography, geo, npc)),
      capacity - taken.size, topUp)) add(npc, "SELECTION");
  }
  // Still short (everyone eligible is playing elsewhere that day)? Substitute players from the event's own area
  // make up any open selection field to capacity. They join the world as ordinary players and are reused later.
  if (substitutesApply(event)) {
    let want = capacity;
    if (pairs && want % 2) want = Math.min(capacity - capacity % 2, want + 1);
    if (taken.size < want) {
      const subs = substitutesFor(root.world_seed, root.world_generation_version, event, want - taken.size, npcs, snapshot.npcTierWeights)
        .filter(npc => eligible(npc));
      if (subs.length) {
        await persistNpcs(tx, saveId, subs);
        for (const npc of subs) { (npcs as Npc[]).push(npc); byId.set(npc.id, npc); add(npc, "SELECTION"); }
      }
    }
  }
  // Still short of a qualified field? Real tours call up the reserve list rather than run a short draw:
  // - a Tour Card event tops up from the Challenger Series ranking (as Players Championships take Challenge Tour
  //   players when fewer than 128 card holders enter), then the strongest non-card players;
  // - a ranking-qualified event takes the next players down the qualifying ranking (PDC rule 3.7: a withdrawn
  //   qualifier is replaced by the next non-qualified player on the Order of Merit).
  if (!pairs && taken.size < capacity && snapshot.fieldPolicy === "SELECTION" && !snapshot.invitationPolicy) {
    for (const npc of reserveList(event, npcs.filter(npc => npc.status === "ACTIVE" && free(npc)), npc => factsFor(npcParticipant(npc, providers), ctx, event), tierOf,
      capacity - taken.size)) add(npc, "SELECTION");
  }
  if (pairs && snapshot.format.pairing === "LOCAL") {
    const order = [...existing.map(row => String(row.participant_key)), ...additions.map(a => a.participant_key)];
    const human = humanParticipant(root, providers);
    const local = localTeams(order.map(key => ({ key, npc: key === HUMAN ? null : byId.get(key) ?? null })), { country: human.country, locality: human.locality });
    teams = local.teams;
    // The odd player out is not entered (an existing human entry is always paired when any NPC was selected).
    for (const key of local.unpaired) {
      const at = additions.findIndex(a => a.participant_key === key);
      if (at >= 0) { taken.delete(key); additions.splice(at, 1); }
    }
  }
  const entrants = taken.size;
  if (entrants < runsWith(event) || entrants < 2 || (pairs && (teams.length < 2 || teams.length * 2 !== entrants))) {
    // Unfillable: cancel honestly; the human keeps no booking for a cancelled event.
    await tx.execute(sql`DELETE FROM career_participant_bookings WHERE career_save_id = ${saveId} AND event_id = ${event.id}`);
    forgetBookings(pre, event.id);
    await tx.execute(sql`UPDATE career_event_entries SET status = 'WITHDRAWN', withdrawn_at = NOW() WHERE career_save_id = ${saveId} AND event_id = ${event.id} AND status <> 'WITHDRAWN'`);
    await transition(tx, event, "CANCELLED", { reason: "INSUFFICIENT_ENTRANTS" });
    await providers.finance?.onEventCancelled(tx, root, event, "INSUFFICIENT_ENTRANTS");
    return { locked: false, entrants };
  }
  if (additions.length && pre?.pending) {
    // Held back and written with the rest of this week's locks (flushLocks); the preload already reflects them.
    pre.pending.entries.push({ event, week, additions: [...additions] });
    rememberBookings(pre, event, additions.map(a => a.participant_key));
  } else if (additions.length) {
    // Entries and their bookings in one statement (independent rows; both inserts always run).
    await tx.execute(sql`WITH entries AS (INSERT INTO career_event_entries (career_save_id, event_id, participant_key, participant_kind, npc_id, source, entitlement_id, status, entered_season, entered_week, entered_tier)
      SELECT ${saveId}::uuid, ${event.id}::uuid, a.participant_key, a.participant_kind, a.npc_id, a.source, a.entitlement_id, 'CONFIRMED', ${event.season}, ${week}, a.tier
      FROM jsonb_to_recordset(${packedRows(additions)}) AS a(participant_key text, participant_kind text, npc_id uuid, source text, entitlement_id uuid, tier text) RETURNING 1)
      ${bookingsInsert(saveId, event.season, event, additions.map(a => a.participant_key))}`);
    if (pre) rememberBookings(pre, event, additions.map(a => a.participant_key));
  }
  if (existing.some(row => row.status === "ENTERED"))
    await tx.execute(sql`UPDATE career_event_entries SET status = 'CONFIRMED' WHERE career_save_id = ${saveId} AND event_id = ${event.id} AND status = 'ENTERED'`);
  if (consumed.length) {
    await tx.execute(sql`UPDATE career_qualification_entitlements SET status = 'CONSUMED', consumed_by_event_id = ${event.id}, resolved_at = NOW()
      WHERE career_save_id = ${saveId} AND status = 'ACTIVE' AND id IN (${sql.join(consumed.map(id => sql`${id}::uuid`), sql`, `)})`);
    if (pre) for (const e of pre.entitlements) if (consumed.includes(e.id)) e.active = false;
  }
  await insertPairs(tx, saveId, event.id, teams);
  if (pre?.pending) {
    assertTransition(event.status, "DRAW_PENDING");
    pre.pending.locked.push({ event, entrants });
    event.status = "DRAW_PENDING"; event.status_reason = null;
  } else await transition(tx, event, "DRAW_PENDING", { set: sql`entrant_count = ${entrants}, field_locked_at = NOW()` });
  event.entrant_count = entrants;
  return { locked: true, entrants };
}

/**
 * Fewest entrants an event runs with. From event database v14 a knockout plays whoever turns up, as real events
 * do: the draw shrinks to fit and the gaps are byes (two players make a final; pairs need two teams). Group and
 * league formats keep their authored minimum (their tables need a full field).
 */
export const runsWith = (event: Pick<InstanceRow, "event_database_version" | "minimum_entrants" | "snapshot">) =>
  event.event_database_version >= GUEST_TOP_UP_FROM && !isGroupedStructure(event.snapshot.format.structure)
    ? Math.min(event.minimum_entrants, event.snapshot.format.sideSize === 2 ? 4 : 2) : event.minimum_entrants;

const TIER_STRENGTH: Record<string, number> = { ELITE: 4, PROFESSIONAL: 3, AMATEUR: 2, GRASSROOTS: 1 };
function rulesOf(rule: Rule): Rule[] {
  if ("all" in rule) return rule.all.flatMap(rulesOf);
  if ("any" in rule) return rule.any.flatMap(rulesOf);
  if ("not" in rule) return [];
  return [rule];
}
function relaxRankings(rule: Rule): Rule {
  if ("all" in rule) return { all: rule.all.map(relaxRankings) } as Rule;
  if ("any" in rule) return { any: rule.any.map(relaxRankings) } as Rule;
  if ("type" in rule && rule.type === "RANKING") return { ...rule, maxPosition: Number.MAX_SAFE_INTEGER };
  return rule;
}
/** The reserve list for a short qualified field, best first (see lockField). Pure; exported for tests. */
export function reserveList(event: InstanceRow, pool: readonly Npc[], facts: (npc: Npc) => ParticipantFacts, tierOf: (npc: Npc) => string, count: number): Npc[] {
  if (count <= 0) return [];
  const rules = rulesOf(event.snapshot.eligibility);
  const strength = (npc: Npc) => TIER_STRENGTH[tierOf(npc)] ?? 0;
  const byStrength = (a: Npc, b: Npc) => strength(b) - strength(a) || (a.id < b.id ? -1 : 1);
  if (rules.some(r => "type" in r && r.type === "TOUR_CARD")) {
    const candidates = pool.map(npc => ({ npc, f: facts(npc) })).filter(({ f }) => f.tourCard !== true);
    const ranked = candidates.filter(c => c.f.rankings.challenger !== undefined).sort((a, b) => a.f.rankings.challenger - b.f.rankings.challenger);
    const rest = candidates.filter(c => c.f.rankings.challenger === undefined).map(c => c.npc).sort(byStrength);
    return [...ranked.map(c => c.npc), ...rest].slice(0, count);
  }
  const ranking = rules.find((r): r is Extract<Rule, { type: "RANKING" }> => "type" in r && r.type === "RANKING");
  if (!ranking) return [];
  const relaxed = relaxRankings(event.snapshot.eligibility);
  return pool.map(npc => ({ npc, f: facts(npc) }))
    .filter(({ f }) => f.rankings[ranking.list] !== undefined && evaluateRule(relaxed, f).eligible)
    .sort((a, b) => a.f.rankings[ranking.list] - b.f.rankings[ranking.list] || (a.npc.id < b.npc.id ? -1 : 1))
    .slice(0, count).map(c => c.npc);
}

/** Substitutes make up any open selection field (not invitation or national-team fields) to capacity, on every save. */
export const substitutesApply = (event: InstanceRow) => event.snapshot.fieldPolicy === "SELECTION" && !event.snapshot.invitationPolicy
  && event.snapshot.format.pairing !== "NATION";

/** Event database version from which short fields are topped up with guests rather than cancelled. */
export const GUEST_TOP_UP_FROM = 14;
const GUEST_TOP_UP_CIRCUITS = new Set(["GRASSROOTS", "SPECIAL", "COUNTY", "REGIONAL"]);
export const guestTopUpApplies = (event: InstanceRow) => event.snapshot.fieldPolicy === "SELECTION" && !event.snapshot.invitationPolicy
  && event.event_database_version >= GUEST_TOP_UP_FROM && GUEST_TOP_UP_CIRCUITS.has(event.circuit);
/** A guest meets every rule of the event except where they live (level, status, age and category still apply). */
export const guestEligible = (event: InstanceRow, facts: ParticipantFacts) =>
  evaluate(event, { ...facts, country: event.country, zone: event.zone as ParticipantFacts["zone"], locality: event.locality_key }).eligible;

// ------------------------------------------------------------------ draw
export const matchKeyFor = (event: InstanceRow, stage: string, round: number, slot: number) => `a3:${event.id}:${stage}:r${round}:m${slot}`;
const roundDay = (event: InstanceRow, round: number, rounds: number) => event.start_day + Math.floor((round - 1) * (event.end_day - event.start_day + 1) / rounds);

/**
 * Official draws for a week's locked events: generated once from each locked field, persisted with every
 * bracket slot. One read for every field, then one write each for matches, seeds and the two status steps
 * (DRAWN, IN_PROGRESS) across all events, instead of five round trips per event. Draws are independent.
 */
/** One event's official draw (the batched path with a single event). */
export async function makeDraw(tx: CareerExecutor, root: RootRow, event: InstanceRow, providers: CalendarProviders) {
  await makeDraws(tx, root, [event], providers);
}
export async function makeDraws(tx: CareerExecutor, root: RootRow, events: readonly InstanceRow[], providers: CalendarProviders) {
  if (!events.length) return;
  for (const event of events) if (event.status !== "DRAW_PENDING") throw new CareerError(409, "Draw requires a locked field");
  const ids = sql.join(events.map(e => sql`${e.id}::uuid`), sql`, `);
  // Existing-draw guard and the confirmed field of every event in one round trip.
  const fields = new Map((await tx.execute(sql`SELECT i.id, EXISTS (SELECT 1 FROM career_tournament_matches m WHERE m.career_save_id = i.career_save_id AND m.event_id = i.id) AS already,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('participant_key', e.participant_key, 'npc_id', e.npc_id) ORDER BY e.participant_key)
        FROM career_event_entries e WHERE e.career_save_id = i.career_save_id AND e.event_id = i.id AND e.status = 'CONFIRMED'), '[]'::jsonb) AS entries
    FROM career_event_instances i WHERE i.career_save_id = ${root.id} AND i.id IN (${ids})`)).rows.map(r => [String(r.id), r]));
  const pairEvents = events.filter(e => e.snapshot.format.sideSize === 2).map(e => e.id);
  const pairs = await loadPairs(tx, root.id, pairEvents);
  const matchRows: Record<string, unknown>[] = [], seedRows: Record<string, unknown>[] = [], drawn: { id: string; draw: unknown }[] = [];
  for (const event of events) {
    const field = fields.get(event.id);
    if (!field || field.already === true) throw new CareerError(409, "Official draw already exists");
    const allEntries = field.entries as { participant_key: string; npc_id: string | null }[];
    // Pairs: the bracket holds each team's captain.
    const captains = event.snapshot.format.sideSize === 2 ? new Set([...pairs.values()].filter(p => p.event_id === event.id).map(p => p.captain_key)) : null;
    const entries = captains ? allEntries.filter(row => captains.has(String(row.participant_key))) : allEntries;
    const keys = entries.map(row => String(row.participant_key));
    const npcOf = new Map(entries.map(row => [String(row.participant_key), row.npc_id ? String(row.npc_id) : null]));
    const policy = event.snapshot.seedingPolicy;
    const anzRanked = event.definition_key === "anz-premier-night-5" || event.definition_key === "anz-premier-finals";
    const worldCup = event.snapshot.format.structure === "WORLD_CUP";
    let worldCupGroupEntrants: string[] | null = null;
    const seeded = anzRanked
      ? (await anzLeagueStandings(tx, root.id, event.season, event.definition_key === "anz-premier-night-5" ? 4 : 5))
        .map(row => row.participant_key).filter(key => keys.includes(key))
      : policy.list ? providers.seeding.order(policy.list, keys) : [];
    const draw = worldCup ? (() => {
      const nationalPairs = [...pairs.values()].filter(team => team.event_id === event.id);
      const rank = (key: string) => providers.sportingStatus.rankings(key)["pro-world"] ?? 1_000_000;
      nationalPairs.sort((a, b) => rank(a.captain_key) + rank(a.partner_key) - rank(b.captain_key) - rank(b.partner_key)
        || String(a.nation).localeCompare(String(b.nation)));
      if (nationalPairs.length !== 40 || new Set(nationalPairs.map(team => team.nation)).size !== 40)
        throw new CareerError(409, "World Cup draw requires forty distinct national pairs");
      const topFour = nationalPairs.slice(0, 4).map(team => team.captain_key);
      const groupSeeds = nationalPairs.slice(4, 16);
      const unseeded = nationalPairs.slice(16).map(team => team.captain_key);
      const rng = scopedRandom(root.world_seed, CALENDAR_GENERATION_VERSION, "world-cup-group-draw", event.season, event.instance_key);
      for (let i = unseeded.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [unseeded[i], unseeded[j]] = [unseeded[j], unseeded[i]];
      }
      worldCupGroupEntrants = groupSeeds.flatMap((team, i) => [team.captain_key, unseeded[i * 2], unseeded[i * 2 + 1]]);
      return { size: 40, rounds: 4, byes: 4, seededKeys: topFour,
        positions: nationalPairs.map((team, i) => ({ position: i + 1, participantKey: team.captain_key, seed: i < 16 ? i + 1 : null })) };
    })() : generateKnockoutDraw(keys, seeded, policy.seeds, scopedRandom(root.world_seed, CALENDAR_GENERATION_VERSION, "draw", event.season, event.instance_key));
    const groups = isGroupedStructure(event.snapshot.format.structure), layout = layoutFor(event.snapshot.format.structure);
    const stage = groups ? "knockout" : event.snapshot.format.stages[0].key;
    const rows: Record<string, unknown>[] = groups ? makeGroupRows(root, event, worldCupGroupEntrants ?? draw.positions.map(p => p.participantKey), layout) : [];
    const rounds = groups ? layout.knockoutRounds : draw.rounds;
    for (let round = 1; round <= rounds; round++) {
      const slots = (groups ? 2 ** layout.knockoutRounds : draw.size) / 2 ** round;
      for (let slot = 1; slot <= slots; slot++) {
        const a = worldCup && round === 1 && slot <= 4 ? draw.seededKeys[slot - 1]
          : !groups && round === 1 ? draw.positions[(slot - 1) * 2].participantKey : null;
        const b = !groups && round === 1 ? draw.positions[(slot - 1) * 2 + 1].participantKey : null;
        const bye = !groups && round === 1 && (!a || !b);
        const scheduledDay = worldCup ? event.start_day + (round === 1 ? 2 : 3)
          : groups ? (layout.kind === "LEAGUE" ? event.end_day : tournamentDay(event, round + 3, 6))
          : roundDay(event, round, draw.rounds);
        rows.push({ id: stableUuid(root.world_seed, CALENDAR_GENERATION_VERSION, "tournament-match", event.id, stage, round, slot), stage_key: stage, round, slot,
          best_of: groups ? event.snapshot.format.stages[1].bestOfByRound[round - 1] : bestOfForRound(event.snapshot.format, round, draw.rounds),
          // League play-offs (semi-finals and final) are on the last night.
          scheduled_day: scheduledDay,
          a_key: a, b_key: b, a_npc_id: a ? npcOf.get(a) : null, b_npc_id: b ? npcOf.get(b) : null,
          status: bye ? "BYE" : "PENDING", winner_key: bye ? (a ?? b) : null, result_source: bye ? "BYE" : null,
          first_throw_method: event.snapshot.format.firstThrowMethod });
      }
    }
    for (const row of rows) matchRows.push({ ...row, event_id: event.id });
    for (const p of draw.positions) if (p.participantKey && p.seed) seedRows.push({ event_id: event.id, participant_key: p.participantKey, seed: p.seed });
    drawn.push({ id: event.id, draw: { draw: { size: draw.size, rounds: draw.rounds, byes: draw.byes, seedingProvider: providers.seeding.id, seeded: draw.seededKeys.length } } });
  }
  await tx.execute(sql`INSERT INTO career_tournament_matches (career_save_id, id, event_id, stage_key, round, slot, best_of, scheduled_day, a_key, b_key, a_npc_id, b_npc_id,
      status, winner_key, result_source, first_throw_method, completed_at)
    SELECT ${root.id}::uuid, m.id, m.event_id, m.stage_key, m.round, m.slot, m.best_of, m.scheduled_day, m.a_key, m.b_key, m.a_npc_id, m.b_npc_id,
      m.status, m.winner_key, m.result_source, m.first_throw_method, CASE WHEN m.status = 'BYE' THEN NOW() END
    FROM jsonb_to_recordset(${packedRows(matchRows)}) AS m(id uuid, event_id uuid, stage_key text, round integer, slot integer, best_of integer, scheduled_day integer,
      a_key text, b_key text, a_npc_id uuid, b_npc_id uuid, status text, winner_key text, result_source text, first_throw_method text)`);
  if (seedRows.length) {
    await tx.execute(sql`UPDATE career_event_entries e SET draw_seed = s.seed FROM jsonb_to_recordset(${packedRows(seedRows)}) AS s(event_id uuid, participant_key text, seed integer)
      WHERE e.career_save_id = ${root.id} AND e.event_id = s.event_id AND e.participant_key = s.participant_key`);
  }
  // DRAW_PENDING -> DRAWN -> IN_PROGRESS for every event: two writes, each row checked by the history trigger.
  assertTransition("DRAW_PENDING", "DRAWN"); assertTransition("DRAWN", "IN_PROGRESS");
  const toDrawn = await tx.execute(sql`UPDATE career_event_instances i SET status = 'DRAWN', status_reason = NULL, drawn_at = NOW(), snapshot = i.snapshot || d.draw
    FROM jsonb_to_recordset(${packedRows(drawn)}) AS d(id uuid, draw jsonb)
    WHERE i.career_save_id = ${root.id} AND i.id = d.id AND i.status = 'DRAW_PENDING' RETURNING i.id`);
  if (toDrawn.rows.length !== events.length) throw new CareerError(409, "Career event changed concurrently");
  const toLive = await tx.execute(sql`UPDATE career_event_instances SET status = 'IN_PROGRESS', status_reason = NULL
    WHERE career_save_id = ${root.id} AND status = 'DRAWN' AND id IN (${ids}) RETURNING id`);
  if (toLive.rows.length !== events.length) throw new CareerError(409, "Career event changed concurrently");
  for (const event of events) { event.status = "IN_PROGRESS"; event.status_reason = null; }
}

// ------------------------------------------------------------------ bull-up (first throw)
/**
 * Deterministic simulated bull-up for NPC-vs-NPC: each player throws at the bull,
 * nearest begins. Distance spread narrows with finishing/consistency. Not a coin flip;
 * the throws are persisted. Human matches leave first throw to live play.
 */
export function simulateBullUp(a: Npc, b: Npc, seed: string, matchKey: string) {
  const rng = scopedRandom(seed, CALENDAR_GENERATION_VERSION, "bull-up", matchKey);
  const spread = (npc: Npc) => 4 + (100 - (npc.ability.finishing + npc.ability.consistency) / 2) * 0.35;
  const throws: [number, number][] = [];
  for (let attempt = 0; attempt < 10; attempt++) {
    const da = Math.round(Math.abs(normal(rng)) * spread(a) * 10) / 10, db = Math.round(Math.abs(normal(rng)) * spread(b) * 10) / 10;
    throws.push([da, db]);
    if (da !== db) return { firstThrow: (da < db ? 0 : 1) as 0 | 1, throws, method: "SIMULATED_BULL_UP" };
  }
  return { firstThrow: 0 as const, throws, method: "SIMULATED_BULL_UP_DRAW_ORDER" };
}

// ------------------------------------------------------------------ progression
export async function loadMatches(tx: CareerExecutor, saveId: string, eventId: string): Promise<MatchRow[]> {
  return (await tx.execute(sql`SELECT * FROM career_tournament_matches WHERE career_save_id = ${saveId} AND event_id = ${eventId} ORDER BY stage_key, round, slot`)).rows as MatchRow[];
}
const FINAL = new Set(["COMPLETED", "BYE", "WALKOVER", "VOID"]);

/** Fill next-round slots from finished matches. Pure over rows; returns the updates. */
function propagate(matches: MatchRow[]) {
  const byPos = new Map(matches.filter(m => !isGroupMatch(m)).map(m => [`${m.stage_key}:${m.round}:${m.slot}`, m]));
  const updates: MatchRow[] = [];
  for (const m of matches) {
    if (isGroupMatch(m) || !FINAL.has(m.status) || !m.winner_key) continue;
    const next = byPos.get(`${m.stage_key}:${m.round + 1}:${Math.ceil(m.slot / 2)}`);
    if (!next || FINAL.has(next.status)) continue;
    const side = m.slot % 2 === 1 ? "a" : "b";
    if (next[`${side}_key`] === m.winner_key) continue;
    if (next[`${side}_key`]) throw new CareerError(409, "Bracket slot already holds a different player");
    next[`${side}_key`] = m.winner_key;
    next[`${side}_npc_id`] = m.winner_key === HUMAN ? null : m.winner_key;
    updates.push(next);
  }
  return updates;
}
async function resolveEmptyPaths(tx: CareerExecutor, saveId: string, matches: MatchRow[]) {
  let changed = false;
  for (const m of matches.filter(m => !isGroupMatch(m) && m.round > 1 && !FINAL.has(m.status))) {
    const feeders = matches.filter(f => f.stage_key === m.stage_key && f.round === m.round - 1
      && [m.slot * 2 - 1,m.slot * 2].includes(f.slot));
    if (feeders.length !== 2 || !feeders.every(f => FINAL.has(f.status)) || feeders.every(f => f.winner_key)) continue;
    const winner = feeders.find(f => f.winner_key)?.winner_key ?? null;
    await tx.execute(sql`UPDATE career_tournament_matches SET a_key=${feeders[0].winner_key},b_key=${feeders[1].winner_key},
      a_npc_id=${feeders[0].winner_key === HUMAN ? null : feeders[0].winner_key},
      b_npc_id=${feeders[1].winner_key === HUMAN ? null : feeders[1].winner_key},
      status=${winner ? "WALKOVER" : "VOID"},winner_key=${winner},result_source='WALKOVER',
      summary='{"reason":"WITHDRAWN_OPPONENT_PATH"}'::jsonb,completed_at=NOW()
      WHERE career_save_id=${saveId} AND id=${m.id} AND status IN ('PENDING','AWAITING_HUMAN')`);
    changed = true;
  }
  return changed;
}
async function saveSlotUpdates(tx: CareerExecutor, saveId: string, rows: MatchRow[]) {
  if (!rows.length) return;
  await tx.execute(sql`UPDATE career_tournament_matches t SET a_key = u.a_key, b_key = u.b_key, a_npc_id = u.a_npc_id, b_npc_id = u.b_npc_id, status = u.status
    FROM jsonb_to_recordset(${packedRows(rows.map(r => ({ id: r.id, a_key: r.a_key, b_key: r.b_key, a_npc_id: r.a_npc_id, b_npc_id: r.b_npc_id, status: r.status })))})
      AS u(id uuid, a_key text, b_key text, a_npc_id uuid, b_npc_id uuid, status text)
    WHERE t.career_save_id = ${saveId} AND t.id = u.id`);
}

/** Single-event convenience wrapper (human result / withdrawal paths). */
export async function progressEvent(tx: CareerExecutor, root: RootRow, world: World, event: InstanceRow, uptoDay: number, providers?: CalendarProviders) {
  const out = await progressEvents(tx, root, world, [event], uptoDay, providers);
  return { completed: event.status === "COMPLETED", awaitingHuman: out.awaitingHuman, simulated: out.simulated };
}

/**
 * Advance live tournaments as far as the calendar allows (rounds scheduled on or
 * before `uptoDay`). Works in waves across all supplied events: one bracket load,
 * one A2 simulation batch and one bulk update per wave. NPC-vs-NPC matches run
 * through A2 in a stable order (event start, key, round, slot). Human matches stop
 * at AWAITING_HUMAN; everything not depending on them continues.
 */
export async function progressEvents(tx: CareerExecutor, root: RootRow, world: World, events: InstanceRow[], uptoDay: number, providers?: CalendarProviders): Promise<{ completed: number; awaitingHuman: MatchRow[]; simulated: number }> {
  let live = events.filter(e => e.status === "IN_PROGRESS").sort((a, b) => a.start_day - b.start_day || (a.instance_key < b.instance_key ? -1 : 1));
  let simulated = 0, completed = 0;
  let awaiting: MatchRow[] = [];
  // NPCs are loaded once and their form carried from round to round in memory; written once at the end.
  const npcCache = new Map<string, Npc>(), touched = new Set<string>();
  for (let guard = 0; guard < 60 && live.length; guard++) {
    let structureChanged = false;
    const ids = live.map(e => sql`${e.id}::uuid`);
    const all = (await tx.execute(sql`SELECT * FROM career_tournament_matches WHERE career_save_id = ${root.id} AND event_id IN (${sql.join(ids, sql`, `)}) ORDER BY stage_key, round, slot`)).rows as MatchRow[];
    const withdrawnRows = (await tx.execute(sql`SELECT event_id, participant_key FROM career_event_entries WHERE career_save_id = ${root.id} AND event_id IN (${sql.join(ids, sql`, `)}) AND status = 'WITHDRAWN'`)).rows;
    const withdrawn = new Set(withdrawnRows.map(r => `${r.event_id}|${r.participant_key}`));
    const slotUpdates: MatchRow[] = [], walkovers: { id: string; winner_key: string | null; a_key: string; b_key: string; a_npc_id: string | null; b_npc_id: string | null }[] = [];
    const npcReady: { event: InstanceRow; match: MatchRow; rounds: number }[] = [];
    const finishedEvents: { event: InstanceRow; matches: MatchRow[]; rounds: number }[] = [];
    awaiting = [];
    for (const event of live) {
      const matches = all.filter(m => m.event_id === event.id);
      if (!matches.length) throw new CareerError(409, "Active tournament has no official draw");
      const officialSize = (event.snapshot as unknown as {draw?:{size:number}}).draw?.size;
      const expected = isGroupedStructure(event.snapshot.format.structure) ? layoutFor(event.snapshot.format.structure).fixtures : officialSize ? officialSize-1 : null;
      if (expected !== null && matches.length !== expected) throw new CareerError(409,"Official draw has missing or extra fixtures; it has not been regenerated");
      const knockout = matches.filter(m => !isGroupMatch(m));
      const rounds = Math.max(...knockout.map(m => m.round));
      const finals = knockout.filter(m => m.round === rounds);
      if (finals.length !== 1) throw new CareerError(409, "Official tournament final is missing or ambiguous");
      const final = finals[0];
      if (final.status === "VOID") {
        await transition(tx,event,"CANCELLED",{reason:"NO_REMAINING_PARTICIPANTS"});
        await tx.execute(sql`DELETE FROM career_participant_bookings WHERE career_save_id=${root.id} AND event_id=${event.id}`);
        structureChanged = true; continue;
      }
      if (FINAL.has(final.status) && final.winner_key) {
        if (matches.some(m=>!FINAL.has(m.status))) throw new CareerError(409,"Final result conflicts with unfinished tournament fixtures");
        finishedEvents.push({ event, matches, rounds }); continue;
      }
      if (isGroupedStructure(event.snapshot.format.structure)) {
        const out = await progressGroups(tx, root, event, matches, new Set(withdrawnRows.filter(r => r.event_id === event.id).map(r => String(r.participant_key))), layoutFor(event.snapshot.format.structure));
        if (out.changed) { structureChanged = true; continue; } // Reload persisted slots before simulating.
      }
      if (await resolveEmptyPaths(tx,root.id,matches)) { structureChanged = true; continue; }
      const updates = propagate(matches);
      const isOut = (key: string | null) => !!key && withdrawn.has(`${event.id}|${key}`);
      const humanPending = matches.filter(m => [m.a_key,m.b_key].includes(HUMAN) && !FINAL.has(m.status)
        && !withdrawn.has(`${event.id}|${HUMAN}`)).sort((a,b) => Number(!isGroupMatch(a))-Number(!isGroupMatch(b)) || a.round-b.round)[0];
      const ready = matches.filter(m => (m.status === "PENDING" || m.status === "AWAITING_HUMAN") && m.a_key && m.b_key && m.scheduled_day <= uptoDay
        && (!humanPending || (isGroupMatch(m) === isGroupMatch(humanPending) && m.round <= humanPending.round)));
      let changed = updates.length > 0;
      for (const m of ready) {
        if (isOut(m.a_key) || isOut(m.b_key)) {
          // Auditable post-lock withdrawal: concede once the opponent is known.
          walkovers.push({ id: m.id, winner_key: isOut(m.a_key) && isOut(m.b_key) ? null : isOut(m.a_key) ? m.b_key! : m.a_key!, a_key: m.a_key!, b_key: m.b_key!, a_npc_id: m.a_npc_id, b_npc_id: m.b_npc_id });
          changed = true;
        } else if (m.a_key === HUMAN || m.b_key === HUMAN) {
          if (m.status === "PENDING") { m.status = "AWAITING_HUMAN"; if (!updates.includes(m)) updates.push(m); changed = true; }
          awaiting.push(m);
        } else if (m.status === "PENDING") npcReady.push({ event, match: m, rounds });
      }
      const walkoverIds = new Set(walkovers.map(w => w.id));
      slotUpdates.push(...updates.filter(u => !walkoverIds.has(u.id)));
      if (!changed && !npcReady.some(r => r.event === event)) continue;
    }
    await completeEvents(tx, root, finishedEvents, providers); completed += finishedEvents.length;
    await saveSlotUpdates(tx, root.id, slotUpdates);
    if (walkovers.length) {
      await tx.execute(sql`UPDATE career_tournament_matches t SET status = CASE WHEN w.winner_key IS NULL THEN 'VOID' ELSE 'WALKOVER' END, winner_key = w.winner_key, result_source = 'WALKOVER', completed_at = NOW(),
          a_key = w.a_key, b_key = w.b_key, a_npc_id = w.a_npc_id, b_npc_id = w.b_npc_id
        FROM jsonb_to_recordset(${packedRows(walkovers)}) AS w(id uuid, winner_key text, a_key text, b_key text, a_npc_id uuid, b_npc_id uuid)
        WHERE t.career_save_id = ${root.id} AND t.id = w.id AND t.status IN ('PENDING','AWAITING_HUMAN')`);
    }
    const doneIds = new Set(finishedEvents.map(f => f.event.id));
    live = live.filter(e => !doneIds.has(e.id) && e.status === "IN_PROGRESS");
    if (!npcReady.length) {
      if (!slotUpdates.length && !walkovers.length && !finishedEvents.length && !structureChanged) break;
      continue;
    }
    const wanted = [...new Set(npcReady.flatMap(r => [r.match.a_key!, r.match.b_key!]))].filter(id => !npcCache.has(id));
    if (wanted.length) for (const n of await loadNpcs(tx, root.id, { ids: wanted })) npcCache.set(n.id, n);
    const npcs = npcCache;
    const pairEvents = [...new Set(npcReady.filter(r => r.event.snapshot.format.sideSize === 2).map(r => r.event.id))];
    const teams = await loadPairs(tx, root.id, pairEvents);
    const partnerOf = (eventId: string, captain: string) => {
      const team = teams.get(`${eventId}|${captain}`);
      if (!team) throw new CareerError(409, "Pairs match has no recorded team");
      return team.partner_npc_id;
    };
    const requests = npcReady.map(({ event, match: m, rounds }) => {
      const key = matchKeyFor(event, m.stage_key, m.round, m.slot);
      const bull = simulateBullUp(npcs.get(m.a_key!)!, npcs.get(m.b_key!)!, root.world_seed, key);
      m.first_throw = bull.firstThrow; m.first_throw_detail = { method: bull.method, throws: bull.throws };
      return { matchKey: key, playerAId: m.a_key!, playerBId: m.b_key!,
        context: { category: event.snapshot.format.matchContext, roundImportance: Math.round(m.round / (isGroupMatch(m) ? layoutFor(event.snapshot.format.structure).schedule.length : rounds) * 1000) / 1000, elimination: !isGroupMatch(m) },
        format: a2MatchFormat(event.snapshot.format, m.best_of, bull.firstThrow),
        ...(event.snapshot.format.sideSize === 2 ? { partners: [partnerOf(event.id, m.a_key!), partnerOf(event.id, m.b_key!)] as [string, string] } : {}) };
    });
    const results = await simulateMatchesInTransaction(tx, root, world, requests, { record: false, players: npcCache, touched });
    simulated += results.length;
    const done = npcReady.map(({ event, match: m }, i) => {
      const r = results[i];
      // legs_a/legs_b are always total legs; set play also records the set score in the summary.
      return { id: m.id, winner_key: r.winnerId, legs_a: r.stats[0].legsWon, legs_b: r.stats[1].legsWon, first_throw: m.first_throw,
        first_throw_detail: m.first_throw_detail, simulated_match_key: requests[i].matchKey,
        summary: { averages: [round2(r.stats[0].average), round2(r.stats[1].average)], checkoutPercentages: [round2(r.stats[0].checkoutPercentage), round2(r.stats[1].checkoutPercentage)],
          ...(event.definition_key.startsWith("anz-premier-night-") ? { anzCountback: {
            legsWonAgainstThrow: anzLegsWonAgainstThrow(r.legs), points: r.stats.map(s => s.points), darts: r.stats.map(s => s.darts),
            averages: r.stats.map(s => anzTournamentAverage(s.points, s.darts)),
            legLog: r.legs.map(l => ({ winner: l.winner, firstThrow: l.firstThrow, darts: l.darts, points: l.points, checkout: l.checkout, ...(l.set !== undefined ? { set: l.set } : {}) })),
          } } : {}),
          maximums: [r.stats[0].maximums, r.stats[1].maximums], highestCheckouts: [r.stats[0].highestCheckout, r.stats[1].highestCheckout], simulationVersion: r.simulationVersion,
          ...(r.stats[0].setsWon !== undefined ? { sets: [r.stats[0].setsWon, r.stats[1].setsWon] } : {}), ...nineDartersOf(r.legs, npcReady[i].event) } };
    });
    await tx.execute(sql`UPDATE career_tournament_matches t SET status = 'COMPLETED', winner_key = d.winner_key, legs_a = d.legs_a, legs_b = d.legs_b,
        first_throw = d.first_throw, first_throw_detail = d.first_throw_detail, result_source = 'A2_SIMULATION', simulated_match_key = d.simulated_match_key,
        summary = d.summary, completed_at = NOW()
      FROM jsonb_to_recordset(${packedRows(done)}) AS d(id uuid, winner_key text, legs_a integer, legs_b integer, first_throw integer,
        first_throw_detail jsonb, simulated_match_key text, summary jsonb)
      WHERE t.career_save_id = ${root.id} AND t.id = d.id AND t.status = 'PENDING'`);
  }
  // Every NPC that played this call has its form written once (an error rolls the whole transaction back).
  if (touched.size) await persistNpcForm(tx, root.id, [...touched].map(id => npcCache.get(id)!));
  return { completed, awaitingHuman: awaiting, simulated };
}
const round2 = (n: number) => Math.round(n * 100) / 100;
/** Recorded only when a nine-darter happened (summaries otherwise unchanged). */
const nineDartersOf = (legs: Parameters<typeof simulatedNineDarters>[0], event: InstanceRow) => {
  const nines = simulatedNineDarters(legs, event.snapshot.format);
  return nines[0] || nines[1] ? { nineDarters: nines } : {};
};

/**
 * Permanent facts for every event that finished in this pass: results for every confirmed entrant, champion,
 * entitlement outputs. Written together (one read of entries, one insert of results and of entitlements, one
 * status write), then A4 and A5 process the same immutable results in event order.
 */
async function completeEvents(tx: CareerExecutor, root: RootRow, finished: readonly { event: InstanceRow; matches: MatchRow[]; rounds: number }[], providers?: CalendarProviders) {
  if (!finished.length) return;
  const ids = finished.map(f => sql`${f.event.id}::uuid`);
  const entryRows = (await tx.execute(sql`SELECT event_id, participant_key, participant_kind, npc_id FROM career_event_entries WHERE career_save_id = ${root.id}
    AND event_id IN (${sql.join(ids, sql`, `)}) ORDER BY participant_key`)).rows;
  // Pairs: the captain's result names the partner (partners have no result row of their own; the pair is one entrant).
  const teams = await loadPairs(tx, root.id, finished.filter(f => f.event.snapshot.format.sideSize === 2).map(f => f.event.id));
  const done = finished.map(({ event, matches, rounds }) => {
    // Everyone placed in the official draw gets a permanent result, including post-lock withdrawals.
    const drawn = new Set(matches.flatMap(m => [m.a_key, m.b_key]).filter((k): k is string => !!k));
    const entries = entryRows.filter(e => String(e.event_id) === event.id && drawn.has(String(e.participant_key)));
    const { results, champion } = eventResults(root, event, matches, rounds, entries, teams);
    return { event, results, champion };
  });
  // Results are permanent: an event that already holds a champion (an interrupted week replayed, an old save's history)
  // keeps its results. Writing a second champion failed the whole transaction, so the player's match couldn't be saved.
  const settled = new Set((await tx.execute(sql`SELECT DISTINCT event_id FROM career_event_results WHERE career_save_id = ${root.id}
    AND is_champion AND event_id IN (${sql.join(ids, sql`, `)})`)).rows.map(r => String(r.event_id)));
  const fresh = done.filter(d => !settled.has(d.event.id));
  // A settled event carries its stored results onward (status, money, rankings), so every consumer sees the same facts.
  if (settled.size) {
    const stored = (await tx.execute(sql`SELECT event_id, participant_key, participant_kind, npc_id, finishing_position, stage_reached, is_champion, matches_played,
        wins, losses, legs_for, legs_against, metadata FROM career_event_results WHERE career_save_id = ${root.id}
        AND event_id IN (${sql.join([...settled].map(id => sql`${id}::uuid`), sql`, `)}) ORDER BY finishing_position, participant_key`)).rows;
    for (const d of done) if (settled.has(d.event.id)) {
      const rows = stored.filter(r => String(r.event_id) === d.event.id).map(({ event_id: _e, ...r }) => r);
      d.results = rows as unknown as typeof d.results;
      d.champion = String(rows.find(r => r.is_champion)!.participant_key) as typeof d.champion;
    }
  }
  if (fresh.length) await tx.execute(sql`INSERT INTO career_event_results (career_save_id, event_id, participant_key, participant_kind, npc_id, season, definition_key, finishing_position,
      stage_reached, is_champion, matches_played, wins, losses, legs_for, legs_against, metadata)
    SELECT ${root.id}::uuid, r.event_id, r.participant_key, r.participant_kind, r.npc_id, r.season, r.definition_key, r.finishing_position,
      r.stage_reached, r.is_champion, r.matches_played, r.wins, r.losses, r.legs_for, r.legs_against, r.metadata
    FROM jsonb_to_recordset(${packedRows(fresh.flatMap(d => d.results.map(r => ({ ...r, event_id: d.event.id, season: d.event.season, definition_key: d.event.definition_key }))))})
      AS r(event_id uuid, season integer, definition_key text, participant_key text, participant_kind text, npc_id uuid, finishing_position integer, stage_reached text,
      is_champion boolean, matches_played integer, wins integer, losses integer, legs_for integer, legs_against integer, metadata jsonb)
    ON CONFLICT (career_save_id, event_id, participant_key) DO NOTHING`);
  for (const season of new Set(fresh.map(d => d.event.season))) {
    const grants = fresh.filter(d => d.event.season === season).flatMap(({ event, results }) => eventGrants(root, event, results));
    if (grants.length) await insertEntitlements(tx, root.id, season, grants, "EVENT_RESULT");
  }
  for (const { event } of done.filter(d => d.event.definition_key === "anz-premier-night-5"))
    await awardAnzFinalists(tx, root, event);
  for (const { event } of done) assertTransition(event.status, "COMPLETED");
  const champions = done.map(d => ({ id: d.event.id, from: d.event.status, champion: d.champion, npc: d.champion === HUMAN ? null : d.champion }));
  const moved = await tx.execute(sql`UPDATE career_event_instances e SET status = 'COMPLETED', status_reason = NULL, champion_participant_key = c.champion,
      champion_npc_id = c.npc, completed_at = NOW()
    FROM jsonb_to_recordset(${packedRows(champions)}) AS c(id uuid, "from" text, champion text, npc uuid)
    WHERE e.career_save_id = ${root.id} AND e.id = c.id AND e.status = c."from" RETURNING e.id`);
  if (moved.rows.length !== done.length) throw new CareerError(409, "Career event changed concurrently");
  for (const d of done) { d.event.status = "COMPLETED"; d.event.status_reason = null; }
  // The records book (best match statistics and nine-darters) from these events' matches.
  await updateWorldRecords(tx, root.id, done.map(d => d.event));
  // A4: financial consequences of the immutable results (exactly-once via ledger operation keys), then A5 rankings / Q-School from the same facts.
  const batch = done.map(d => ({ event: d.event, results: d.results }));
  if (providers?.finance?.onEventsCompleted) await providers.finance.onEventsCompleted(tx, root, batch);
  else for (const d of batch) await providers?.finance?.onEventCompleted(tx, root, d.event, d.results);
  if (providers?.sporting?.onEventsCompleted) await providers.sporting.onEventsCompleted(tx, root, batch);
  else for (const d of batch) await providers?.sporting?.onEventCompleted(tx, root, d.event, d.results);
}

type AnzStanding = { participant_key: string; participant_kind: string; npc_id: string | null; points: number; nightsWon: number; wins: number; legDifference: number; legsFor: number;
  legsWonAgainstThrow: number | null; tournamentAverage: number | null };
type AnzResultRow = { participant_key: string; participant_kind: string; npc_id: string | null; finishing_position: number; wins: number; legs_for: number; legs_against: number; metadata: unknown };
export async function anzLeagueStandings(tx: CareerExecutor, saveId: string, season: number, throughNight: number): Promise<AnzStanding[]> {
  const keys = Array.from({ length: throughNight }, (_, i) => `anz-premier-night-${i + 1}`);
  const keyList = sql.join(keys.map(key => sql`${key}`), sql`, `);
  const rows = (await tx.execute(sql`SELECT participant_key, participant_kind, npc_id, finishing_position, wins, legs_for, legs_against, metadata
    FROM career_event_results WHERE career_save_id = ${saveId} AND season = ${season}
      AND definition_key IN (${keyList})`)).rows as AnzResultRow[];
  return calculateAnzStandings(rows);
}

export function calculateAnzStandings(rows: readonly AnzResultRow[]): (AnzStanding & { legsWonAgainstThrow: number | null; tournamentAverage: number | null })[] {
  const table = new Map<string, AnzStanding>();
  const countback = new Map<string, { breaks: number; points: number; darts: number; complete: boolean }>();
  for (const row of rows) {
    const key = row.participant_key;
    const current = table.get(key) ?? { participant_key: key, participant_kind: row.participant_kind, npc_id: row.npc_id, points: 0, nightsWon: 0, wins: 0, legDifference: 0, legsFor: 0,
      legsWonAgainstThrow: null, tournamentAverage: null };
    const cb = countback.get(key) ?? { breaks: 0, points: 0, darts: 0, complete: true };
    const position = row.finishing_position;
    current.points += position === 1 ? 5 : position === 2 ? 3 : position <= 4 ? 2 : 0;
    current.nightsWon += position === 1 ? 1 : 0;
    current.wins += row.wins;
    current.legDifference += row.legs_for - row.legs_against;
    current.legsFor += row.legs_for;
    const meta = row.metadata && typeof row.metadata === "object" ? row.metadata as { anzCountback?: { complete?: boolean; legsWonAgainstThrow?: number; points?: number; darts?: number } } : {};
    const stats = meta.anzCountback;
    if (stats?.complete === true && Number.isFinite(stats.legsWonAgainstThrow) && Number.isFinite(stats.points) && Number.isFinite(stats.darts)) {
      cb.breaks += Number(stats.legsWonAgainstThrow);
      cb.points += Number(stats.points);
      cb.darts += Number(stats.darts);
    } else cb.complete = false;
    countback.set(key, cb);
    table.set(key, current);
  }
  const values = [...table.values()].map(row => {
    const cb = countback.get(row.participant_key)!;
    row.legsWonAgainstThrow = cb.complete ? cb.breaks : null;
    row.tournamentAverage = cb.complete ? anzTournamentAverage(cb.points, cb.darts) : null;
    return row;
  });
  return values.sort((a, b) => b.points - a.points || b.nightsWon - a.nightsWon || b.wins - a.wins ||
    b.legDifference - a.legDifference ||
    (a.legsWonAgainstThrow !== null && b.legsWonAgainstThrow !== null ? b.legsWonAgainstThrow - a.legsWonAgainstThrow : 0) ||
    (a.tournamentAverage !== null && b.tournamentAverage !== null ? b.tournamentAverage - a.tournamentAverage : 0) ||
    a.participant_key.localeCompare(b.participant_key));
}

async function awardAnzFinalists(tx: CareerExecutor, root: RootRow, sourceEvent: InstanceRow) {
  const topFour = await anzLeagueStandings(tx, root.id, sourceEvent.season, 5);
  const grants = topFour.slice(0, 4).map((row, index) => ({
    id: stableUuid(root.world_seed, CALENDAR_GENERATION_VERSION, "anz-finalist", sourceEvent.id, row.participant_key),
    idempotency_key: `anz-finalist:${sourceEvent.season}:${row.participant_key}`,
    recipient_key: row.participant_key, recipient_kind: row.participant_kind, npc_id: row.npc_id,
    entitlement_type: "EVENT_ENTRY", source_event_id: sourceEvent.id, source_position: index + 1,
    source_detail: { definitionKey: sourceEvent.definition_key, series: "anz-premier-league", leaguePoints: row.points },
    target_key: "anz-premier-finals", target_season: sourceEvent.season, consumption: "SINGLE_USE",
  }));
  if (grants.length) await insertEntitlements(tx, root.id, sourceEvent.season, grants, "PROVIDER");
}

function eventResults(root: RootRow, event: InstanceRow, matches: MatchRow[], rounds: number, entries: readonly Record<string, unknown>[], teams: Awaited<ReturnType<typeof loadPairs>>) {
  const final = matches.find(m => !isGroupMatch(m) && m.round === rounds)!;
  const champion = final.winner_key!;
  const eventTeams = [...teams.values()].filter(team => team.event_id === event.id);
  const teamForPlayer = new Map<string, PairRow>();
  for (const team of eventTeams) { teamForPlayer.set(team.captain_key, team); teamForPlayer.set(team.partner_key, team); }
  // League: players who miss the play-offs finish in their table position (5th-8th; tied rows share a place).
  const leagueRank = new Map<string, number>();
  if (event.snapshot.format.structure === "LEAGUE") {
    let place = 1;
    for (const bucket of groupTable(matches, "L", new Set(), layoutFor("LEAGUE")).buckets) { for (const p of bucket) leagueRank.set(p.key, place); place += bucket.length; }
  }
  const worldCupGroupRank = new Map<string, number>();
  if (event.snapshot.format.structure === "WORLD_CUP") {
    const layout = layoutFor("WORLD_CUP");
    layout.keys.forEach((group, index) => {
      const buckets = groupTable(matches, group, new Set(), layout).buckets;
      buckets.slice(1).forEach((bucket, bucketIndex) => {
        const finishingPosition = bucketIndex === 0 ? 17 + index : 29 + index;
        for (const player of bucket) worldCupGroupRank.set(player.key, finishingPosition);
      });
    });
  }
  const results = entries.map(entry => {
    const key = String(entry.participant_key);
    const team = teamForPlayer.get(key);
    const competitionKey = team?.captain_key ?? key;
    const partnerKey = team ? key === team.captain_key ? team.partner_key : team.captain_key : null;
    const played = matches.filter(m => m.a_key === competitionKey || m.b_key === competitionKey);
    const lost = played.find(m => !isGroupMatch(m) && FINAL.has(m.status) && m.winner_key !== competitionKey && m.status !== "BYE");
    const groupOut = isGroupedStructure(event.snapshot.format.structure) && !played.some(m => !isGroupMatch(m));
    const completed = played.filter(m => m.status === "COMPLETED");
    const legs = completed.reduce((acc, m) => { const mine = m.a_key === competitionKey; acc[0] += (mine ? m.legs_a : m.legs_b) ?? 0; acc[1] += (mine ? m.legs_b : m.legs_a) ?? 0; return acc; }, [0, 0]);
    const isChampion = competitionKey === champion;
    const position = isChampion ? 1 : groupOut ? (worldCupGroupRank.get(competitionKey) ?? leagueRank.get(competitionKey) ?? 9)
      : lost ? finishingPosition(lost.round, rounds) : finishingPosition(1, rounds);
    return { participant_key: key, participant_kind: String(entry.participant_kind), npc_id: entry.npc_id ? String(entry.npc_id) : null,
      finishing_position: position, stage_reached: isChampion ? "CHAMPION" : groupOut ? "GROUP_STAGE" : lost ? stageName(lost.round, rounds) : stageName(1, rounds), is_champion: isChampion,
       matches_played: completed.length, wins: completed.filter(m => m.winner_key === competitionKey).length, losses: completed.filter(m => m.winner_key !== competitionKey).length,
      legs_for: legs[0], legs_against: legs[1],
      metadata: { byes: played.filter(m => m.status === "BYE").length, walkovers: played.filter(m => m.status === "WALKOVER").map(m => ({ round: m.round, won: m.winner_key === key })),
          ...(event.definition_key.startsWith("anz-premier-night-") ? { anzCountback: completed.reduce((acc, m) => {
          const side = m.a_key === key ? 0 : 1;
          const stats = (m.summary as { anzCountback?: { legsWonAgainstThrow?: number[]; points?: number[]; darts?: number[] } } | null)?.anzCountback;
          if (!stats || stats.legsWonAgainstThrow?.[side] === undefined || stats.points?.[side] === undefined || stats.darts?.[side] === undefined) {
            acc.complete = false;
          } else {
            acc.legsWonAgainstThrow += stats.legsWonAgainstThrow[side];
            acc.points += stats.points[side];
            acc.darts += stats.darts[side];
          }
          return acc;
        }, { legsWonAgainstThrow: 0, points: 0, darts: 0, complete: true }) } : {}),
        ...(isGroupedStructure(event.snapshot.format.structure)?{structure:event.snapshot.format.structure,groupLosses:completed.filter(m=>isGroupMatch(m)&&m.winner_key!==key).length}:{}),
        ...(team ? { pairs: { partnerKey, partnerNpcId: key === team.captain_key ? team.partner_npc_id : team.captain_npc_id, nation: team.nation,
          role: key === team.captain_key ? "CAPTAIN" : "PARTNER" } } : {}),
        qSchool: event.snapshot.qSchool ?? null, rankingCategory: event.ranking_category, classification: event.classification, roundLost: lost?.round ?? null, rounds,
        // A6.5: the human's age on the event's start date (a persisted fact for later storytelling).
        ...(key === HUMAN ? { humanAge: careerAge(rootIdentity(root as RootRow & { identity_dob?: unknown; identity_start?: unknown }), event.season, event.start_day) } : {}) } };
  });
  return { results, champion };
}

function eventGrants(root: RootRow, event: InstanceRow, results: ReturnType<typeof eventResults>["results"]) {
  const grants = event.snapshot.qualificationOutputs.flatMap((output, index) => results.filter(r => r.finishing_position <= output.maxPosition).map(r => {
    const targetSeason = event.season + (output.targetSeason === "NEXT" ? 1 : 0);
    const idempotency = output.consumption === "SEASON_PASS" ? `pass:${output.targetKey}:${targetSeason}:${r.participant_key}` : `result:${event.id}:${index}:${r.participant_key}`;
    return { id: stableUuid(root.world_seed, CALENDAR_GENERATION_VERSION, "entitlement", idempotency), idempotency_key: idempotency, recipient_key: r.participant_key,
      recipient_kind: r.participant_kind, npc_id: r.npc_id, entitlement_type: output.entitlementType, source_event_id: event.id, source_position: r.finishing_position,
      source_detail: { definitionKey: event.definition_key, instanceKey: event.instance_key, outputIndex: index, stageReached: r.stage_reached },
      target_key: output.targetKey, target_season: targetSeason, consumption: output.consumption };
  }));
  return grants;
}

export async function insertEntitlements(tx: CareerExecutor, saveId: string, awardedSeason: number, grants: Record<string, unknown>[], sourceKind: "EVENT_RESULT" | "PROVIDER") {
  await tx.execute(sql`INSERT INTO career_qualification_entitlements (career_save_id, id, idempotency_key, recipient_key, recipient_kind, npc_id, entitlement_type, source_kind,
      source_event_id, source_position, source_detail, awarded_season, target_key, target_season, consumption, status)
    SELECT ${saveId}::uuid, g.id, g.idempotency_key, g.recipient_key, g.recipient_kind, g.npc_id, g.entitlement_type, ${sourceKind}, g.source_event_id, g.source_position,
      g.source_detail, ${awardedSeason}, g.target_key, g.target_season, g.consumption, 'ACTIVE'
    FROM jsonb_to_recordset(${packedRows(grants)}) AS g(id uuid, idempotency_key text, recipient_key text, recipient_kind text, npc_id uuid, entitlement_type text,
      source_event_id uuid, source_position integer, source_detail jsonb, target_key text, target_season integer, consumption text)
    ON CONFLICT (career_save_id, idempotency_key) DO NOTHING`);
}

// ------------------------------------------------------------------ week play-out
export const lastDayOfWeek = (week: number) => week * DAYS_PER_WEEK;

/**
 * Play out one Career week: close registration and lock fields for events starting
 * this week (highest priority first, so conflicts resolve toward bigger events),
 * cancel unsupported/unfillable events explicitly, draw, then progress every live
 * tournament through rounds scheduled up to the end of the week.
 */
export async function playWeek(tx: CareerExecutor, root: RootRow, world: World, season: number, week: number, providers: CalendarProviders,
  options: { humanFirst?: boolean } = {}) {
  if (week < 1 || week > WEEKS_PER_SEASON) throw new CareerError(409, "Week outside season");
  await openRegistrations(tx, root.id, season, week);
  await providers.finance?.beforeWeek(tx, root, season, week);
  const starting = (await loadInstances(tx, root.id, sql`season = ${season} AND start_week = ${week} AND status IN ('REGISTRATION_OPEN','REGISTRATION_CLOSED','DRAW_PENDING')`))
    // Priority first; within a priority, earlier days first (so series day 1 locks before later days copy it).
    .sort((a, b) => b.calendar_priority - a.calendar_priority || a.start_day - b.start_day || (a.instance_key < b.instance_key ? -1 : 1));
  const summary = { week, locked: 0, cancelledUnsupported: 0, cancelledUnfilled: 0, drawn: 0, completed: 0, simulatedMatches: 0, awaitingHuman: [] as string[], deferred: 0 };
  const npcs = starting.length ? await loadNpcs(tx, root.id, { activeOnly: true }) : [];
  const committed = npcs.length ? await teamNightCommitments(tx, root, season, week, npcs) : undefined;
  // Close every starting event's registration in one write (each row's transition is still checked).
  await closeRegistrations(tx, starting);
  // Each lock pass starts from fresh reads (play and calendar upkeep between passes can change them).
  seriesFields.delete(tx as object); seriesLaterDays.delete(tx as object); exclusiveEvents.delete(tx as object);
  const pre = starting.some(e => e.status === "REGISTRATION_CLOSED" && e.executable) ? await preloadLocks(tx, root.id, season, starting) : undefined;
  if (pre) { pre.pending = { entries: [], locked: [] }; activePreload.set(tx as object, pre); }
  try {
  for (const event of starting) {
    if (event.status === "REGISTRATION_CLOSED") {
      if (!event.executable) {
        await tx.execute(sql`DELETE FROM career_participant_bookings WHERE career_save_id = ${root.id} AND event_id = ${event.id}`);
        forgetBookings(pre, event.id);
        await transition(tx, event, "CANCELLED", { reason: "UNSUPPORTED_FORMAT" });
        await providers.finance?.onEventCancelled(tx, root, event, "UNSUPPORTED_FORMAT");
        summary.cancelledUnsupported++;
        continue;
      }
      const lock = await lockField(tx, root, event, npcs, providers, week, pre, committed);
      if (!lock.locked) { summary.cancelledUnfilled++; continue; }
      summary.locked++;
    }
  }
  await flushLocks(tx, pre);
  } finally { activePreload.delete(tx as object); }
  // Every locked field's draw, written together (draws read nothing the locks above change).
  const toDraw = starting.filter(e => e.status === "DRAW_PENDING");
  await makeDraws(tx, root, toDraw, providers);
  summary.drawn += toDraw.length;
  let live = await loadInstances(tx, root.id, sql`season = ${season} AND status = 'IN_PROGRESS' AND start_week <= ${week}`);
  let progress: Awaited<ReturnType<typeof progressEvents>> | null = null;
  if (options.humanFirst && live.length) {
    // The player's own events first: if one stops for their match, answer now and leave the computer-only events
    // to catchUpWeek (run straight after, while they play). Anything still left is played by the next step as before.
    const mineIds = new Set((await tx.execute(sql`SELECT event_id FROM career_event_entries WHERE career_save_id = ${root.id}
      AND participant_key = ${HUMAN} AND status <> 'WITHDRAWN' AND event_id IN (${sql.join(live.map(e => sql`${e.id}::uuid`), sql`, `)})`)).rows.map(r => String(r.event_id)));
    const mine = live.filter(e => mineIds.has(e.id));
    if (mine.length && mine.length < live.length) {
      const first = await progressEvents(tx, root, world, mine, lastDayOfWeek(week), providers);
      if (first.awaitingHuman.length) { progress = first; live = mine; summary.deferred = 1; }
      else live = await loadInstances(tx, root.id, sql`season = ${season} AND status = 'IN_PROGRESS' AND start_week <= ${week}`);
      if (!progress) { summary.simulatedMatches += first.simulated; summary.completed += first.completed; }
    }
  }
  progress ??= await progressEvents(tx, root, world, live, lastDayOfWeek(week), providers);
  summary.simulatedMatches += progress.simulated;
  summary.completed += progress.completed;
  summary.awaitingHuman.push(...progress.awaitingHuman.map(m => m.id));
  // A real human group bull playoff also blocks the calendar; its ID is not a scoring match.
  for (const event of live.filter(e => isGroupedStructure(e.snapshot.format.structure) && e.status === "IN_PROGRESS")) {
    const withdrawn = new Set((await tx.execute(sql`SELECT participant_key FROM career_event_entries WHERE career_save_id=${root.id}
      AND event_id=${event.id} AND status='WITHDRAWN'`)).rows.map(r => String(r.participant_key)));
    const groups = resolvedGroups(await loadMatches(tx,root.id,event.id),await loadBulls(tx,root.id,event.id),withdrawn,layoutFor(event.snapshot.format.structure));
    if (groups.some(g => g.pending?.pair.includes(HUMAN))) summary.awaitingHuman.push(`group-bull:${event.id}`);
  }
  return summary;
}
