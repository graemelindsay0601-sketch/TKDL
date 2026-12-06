import { sql } from "drizzle-orm";
import { z } from "zod";
import type { CareerDatabase, CareerExecutor } from "../database.ts";
import { CAREER_FEATURE, type CareerDifficulty } from "../config.ts";
import { CareerError } from "../service.ts";
import { careerIdSchema } from "../validation.ts";
import { CAREER_WORLD_CONFIG, CAREER_DEVELOPMENT_CONFIG, CAREER_DIFFICULTY_CONFIG, CAREER_SIMULATION_CONFIG, SIMULATION_VERSION } from "./config.ts";
import { assertGenerationVersion, generateInitialWorld, generateJuniorCohort, generateProspects, generateWomenCohort, JUNIOR_COHORT } from "./generation.ts";
import { geographicalIdentities, geographicalIdentitiesV3 } from "./geographical-identities.ts";
import { worldExpansion } from "./expansion.ts";
import { teamComposite } from "./team.ts";
import { loadNpcs, persistNpcs, persistNpcForm, presentNpc } from "./repository.ts";
import { matchContextSchema, matchFormatSchema, type Npc, type SimulatedMatch } from "./types.ts";
import { simulateNpcMatch } from "./simulation.ts";
import { stableUuid } from "./random.ts";
import { formAfterMatch } from "./form.ts";
import { breakthroughs, developNpc, evolveOffSeason, isBasePopulation, steadyIntakes } from "./development.ts";
import {persistInitialNpcSponsorRelationships} from "../sponsorship/npc-foundation.ts";
import { isCareerRead } from "../request-scope.ts";
import { bumpSaveVersion } from "../save-version.ts";
import { packedRows } from "../packed-rows.ts";

export type CareerActor = { playerId: number; isAdmin?: boolean };
export type Root = { id: string; world_seed: string; world_generation_version: number; difficulty: CareerDifficulty; current_season: number };
export type World = { season: number; period: number; elapsed_year: number; generation_version: number; simulation_version: number };
const periodSchema = z.object({ season: z.number().int().positive(), period: z.number().int().positive(), elapsedYears: z.number().finite().positive().max(1), opportunity: z.number().finite().min(0).max(1) }).strict();
const offSeasonSchema = z.object({ season: z.number().int().positive(), opportunity: z.number().finite().min(0).max(1) }).strict();
export const simulationSchema = z.object({ matchKey: z.string().min(1).max(120), playerAId: z.string().uuid(), playerBId: z.string().uuid(), context: matchContextSchema, format: matchFormatSchema,
  /** Event database v13 pairs: each captain's partner. The team plays as the pair's averaged composite. */
  partners: z.tuple([z.string().uuid(), z.string().uuid()]).optional() }).strict();

export async function lockRoot(tx: CareerExecutor, actor: CareerActor, saveId: string, active = true): Promise<Root> {
  careerIdSchema.parse(saveId);
  if (!Number.isSafeInteger(actor.playerId) || actor.playerId <= 0) throw new Error("Authenticated Career actor required");
  const flags = (await tx.execute(sql`SELECT enabled, admin_test_mode FROM feature_flags WHERE feature_name = ${CAREER_FEATURE}`)).rows;
  if (!(flags[0]?.enabled === true || (actor.isAdmin === true && flags[0]?.admin_test_mode === true))) throw new CareerError(404, "Career not available");
  // A6.5: identity (DOB / Career start date) rides along with the locked root for age facts.
  // Reads share the lock so a screen's parallel requests don't queue (see request-scope.ts).
  const row = (await tx.execute(sql`SELECT s.*, to_char(p.date_of_birth, 'YYYY-MM-DD') AS identity_dob, to_char(p.career_start_date, 'YYYY-MM-DD') AS identity_start
    FROM career_saves s LEFT JOIN career_profiles p ON p.career_save_id = s.id WHERE s.id = ${saveId} AND s.player_id = ${actor.playerId} ${isCareerRead() ? sql`FOR SHARE OF s` : sql`FOR UPDATE OF s`}`)).rows[0];
  if (!row) throw new CareerError(404, "Career not found");
  // A write is about to change this save: answers remembered before now are stale (read-cache.ts).
  if (!isCareerRead()) bumpSaveVersion(saveId);
  if (active && row.status !== "ACTIVE") throw new CareerError(409, "Career is retired");
  assertGenerationVersion(Number(row.world_generation_version));
  return row as Root;
}
export async function worldState(tx: CareerExecutor, root: Root): Promise<World> {
  const row = (await tx.execute(sql`SELECT * FROM career_world_state WHERE career_save_id = ${root.id}`)).rows[0];
  if (!row) throw new CareerError(409, "Initialize Career world first");
  if (row.generation_version !== root.world_generation_version || row.simulation_version !== SIMULATION_VERSION) throw new CareerError(409, "Career world requires a version migration");
  return row as World;
}
const configSnapshot = () => ({ world: CAREER_WORLD_CONFIG, development: CAREER_DEVELOPMENT_CONFIG, difficulty: CAREER_DIFFICULTY_CONFIG, simulation: CAREER_SIMULATION_CONFIG });
// Compare nested JSON without dependence on PostgreSQL jsonb key ordering.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  return JSON.stringify(value);
}
function checkRetry(saved: unknown, requested: unknown): void {
  if (canonical(saved) !== canonical(requested)) throw new CareerError(409, "Operation identity was already used with different inputs");
}

/**
 * What is kept of a simulated match: who played, the winner, each side's stats and the legs. The request (format,
 * context) is stored beside it; each player's performance draw only feeds the form update made at the time. Every
 * week writes thousands of these, so the full simulation input and performance are not kept (they were most of a
 * long save's database).
 */
export type StoredMatch = Omit<SimulatedMatch, "performance" | "format" | "context">;
const storedMatch = ({ performance: _p, format: _f, context: _c, ...kept }: SimulatedMatch): StoredMatch => kept;

/**
 * Transaction-level A2 simulation boundary (added for A3 batching).
 * Caller must already hold the locked root. Requests run sequentially in the
 * supplied order so form carries between matches exactly as single calls would.
 * Recorded (the default): stored retries return the stored result; reused keys with different inputs fail.
 * Tournament matches pass record: false: the tournament match itself is the record (it is only simulated while
 * PENDING, in the same transaction that completes it), so a separate copy would only duplicate it.
 */
export async function simulateMatchesInTransaction(tx: CareerExecutor, root: Root, world: World, requests: readonly z.infer<typeof simulationSchema>[],
  options: { record?: boolean; players?: Map<string, Npc>; touched?: Set<string> } = {}): Promise<StoredMatch[]> {
  const record = options.record ?? true;
  if (!requests.length) return [];
  const parsed = requests.map(request => simulationSchema.parse(request));
  const keys = parsed.map(request => request.matchKey);
  if (new Set(keys).size !== keys.length) throw new CareerError(409, "Duplicate match identity in one batch");
  const saveId = root.id;
  const stored = new Map(!record ? [] : (await tx.execute(sql`SELECT match_key, request, result FROM career_simulated_matches WHERE career_save_id = ${saveId}
    AND match_key IN (${sql.join(keys.map(key => sql`${key}`), sql`, `)})`)).rows.map(row => [String(row.match_key), row]));
  const ids = [...new Set(parsed.flatMap(request => [request.playerAId, request.playerBId, ...(request.partners ?? [])]))];
  // A caller simulating several rounds in one transaction can share its players (each round sees the form the last
  // round left) and persist the touched ones once at the end (`touched`), instead of a load and a write every round.
  const players = options.players ?? new Map<string, Npc>();
  const missing = ids.filter(id => !players.has(id));
  if (missing.length) for (const player of await loadNpcs(tx, saveId, { ids: missing })) players.set(player.id, player);
  const results: StoredMatch[] = [];
  const inserts: unknown[] = [];
  const touched = options.touched ?? new Set<string>();
  for (const request of parsed) {
    const existing = stored.get(request.matchKey);
    if (existing) { checkRetry(existing.request, request); results.push(existing.result as StoredMatch); continue; }
    const a = players.get(request.playerAId), b = players.get(request.playerBId);
    if (!a || !b) throw new CareerError(404, "Career opponent not found");
    if (a.status !== "ACTIVE" || b.status !== "ACTIVE" || a.id === b.id) throw new CareerError(409, "Match requires two active distinct NPCs");
    const partners = request.partners?.map(id => players.get(id));
    if (partners && (partners.some(p => !p || p.status !== "ACTIVE") || new Set([a.id, b.id, ...request.partners!]).size !== 4)) throw new CareerError(409, "Pairs match requires four active distinct NPCs");
    const sides = partners ? [teamComposite(a, partners[0]!), teamComposite(b, partners[1]!)] as [typeof a, typeof b] : [structuredClone(a), structuredClone(b)] as [typeof a, typeof b];
    const input = { players: sides, seed: root.world_seed, generationVersion: root.world_generation_version,
      matchKey: request.matchKey, difficulty: root.difficulty, context: request.context, format: request.format };
    const result = simulateNpcMatch(input);
    const kept = storedMatch(result);
    inserts.push({ id: stableUuid(root.world_seed, root.world_generation_version, "match", request.matchKey), match_key: request.matchKey,
      season: world.season, period: world.period, simulation_version: SIMULATION_VERSION, player_a_id: a.id, player_b_id: b.id, winner_id: result.winnerId,
      request, input_snapshot: { players: sides.map(p => ({ id: p.id, tier: p.tier })) }, result: kept });
    a.form = formAfterMatch(a.form, result.performance[0], result.stats[0], result.performance[1]);
    b.form = formAfterMatch(b.form, result.performance[1], result.stats[1], result.performance[0]);
    touched.add(a.id); touched.add(b.id);
    if (partners) partners.forEach((p, i) => { p!.form = formAfterMatch(p!.form, result.performance[i], result.stats[i], result.performance[1 - i]); touched.add(p!.id); });
    results.push(kept);
  }
  if (inserts.length) {
    if (record) await tx.execute(sql`INSERT INTO career_simulated_matches (career_save_id, id, match_key, season, period, simulation_version, player_a_id, player_b_id, winner_id, request, input_snapshot, result)
      SELECT ${saveId}::uuid, m.id, m.match_key, m.season, m.period, m.simulation_version, m.player_a_id, m.player_b_id, m.winner_id, m.request, m.input_snapshot, m.result
      FROM jsonb_to_recordset(${packedRows(inserts)}) AS m(id uuid, match_key text, season integer, period integer, simulation_version integer,
        player_a_id uuid, player_b_id uuid, winner_id uuid, request jsonb, input_snapshot jsonb, result jsonb)`);
    if (!options.touched) await persistNpcForm(tx, saveId, [...touched].map(id => players.get(id)!));
    await tx.execute(sql`UPDATE career_saves SET updated_at = NOW() WHERE id = ${saveId}`);
  }
  return results;
}

/** Internal A3 integration boundary. No public debug/simulation HTTP endpoints. */
export function createCareerWorldService(database: CareerDatabase) {
  return {
    async initialize(actor: CareerActor, saveId: string) {
      return database.transaction(async tx => {
        const root = await lockRoot(tx, actor, saveId);
        const existing = (await tx.execute(sql`SELECT * FROM career_world_state WHERE career_save_id = ${saveId}`)).rows[0];
        if (existing) {
          await worldState(tx, root);
          const playerDb = Number((root as Root & { player_database_version?: number }).player_database_version ?? 1);
          if (playerDb < 8) {
            const players = await loadNpcs(tx, saveId);
            const additions = worldExpansion(root.world_seed, root.world_generation_version, root.current_season, players, `national-squads-v8-s${root.current_season}`);
            if (additions.length) {
              await persistNpcs(tx, saveId, additions);
              await persistInitialNpcSponsorRelationships(tx, { saveId, seed: root.world_seed, generationVersion: root.world_generation_version,
                npcIds: additions.map(player => player.id) });
            }
            await tx.execute(sql`UPDATE career_saves SET player_database_version = 8, updated_at = NOW() WHERE id = ${saveId}`);
          }
          return { initialized: true, created: false };
        }
        // A1 saves start in season 1. Refuse to fabricate historical populations.
        if (root.current_season !== 1) throw new CareerError(409, "Uninitialized advanced save requires migration");
        const players = generateInitialWorld(root.world_seed, root.world_generation_version);
        // A6.5: event database v2 carries the Junior Development Circuit, which needs junior opponents.
        if (Number((root as Root & { event_database_version?: number }).event_database_version ?? 1) >= 2)
          players.push(...generateJuniorCohort(root.world_seed, root.world_generation_version, 1, JUNIOR_COHORT.initial, players, "initial"));
        if (Number((root as Root & { event_database_version?: number }).event_database_version ?? 1) >= 3)
          players.push(...generateWomenCohort(root.world_seed, root.world_generation_version, 1, 80, players));
        const playerDb = Number((root as Root & {player_database_version?:number}).player_database_version ?? 1);
        const persistedPlayers = playerDb >= 3 ? geographicalIdentitiesV3(root.world_seed, players)
          : playerDb >= 2 ? geographicalIdentities(root.world_seed, players) : players;
        // Player database v4: club squads in every home area and international squads abroad.
        if (playerDb >= 4) persistedPlayers.push(...worldExpansion(root.world_seed, root.world_generation_version, 1, persistedPlayers, "initial"));
        await persistNpcs(tx, saveId, persistedPlayers);
        await persistInitialNpcSponsorRelationships(tx,{saveId,seed:root.world_seed,generationVersion:root.world_generation_version,
          npcIds:persistedPlayers.map(player=>player.id)});
        await tx.execute(sql`INSERT INTO career_world_state (career_save_id, generation_version, simulation_version, season, period, elapsed_year, config_snapshot)
          VALUES (${saveId}, ${root.world_generation_version}, ${SIMULATION_VERSION}, ${root.current_season}, 0, 0, ${JSON.stringify(configSnapshot())}::jsonb)`);
        return { initialized: true, created: true };
      });
    },
    async listPlayers(actor: CareerActor, saveId: string) {
      return database.transaction(async tx => {
        await lockRoot(tx, actor, saveId, false);
        return (await loadNpcs(tx, saveId)).map(presentNpc);
      });
    },
    async simulateMatch(actor: CareerActor, saveId: string, body: unknown): Promise<StoredMatch> {
      const request = simulationSchema.parse(body);
      return database.transaction(async tx => {
        const root = await lockRoot(tx, actor, saveId);
        const world = await worldState(tx, root);
        return (await simulateMatchesInTransaction(tx, root, world, [request]))[0];
      });
    },
    async advancePeriod(actor: CareerActor, saveId: string, body: unknown) {
      const request = periodSchema.parse(body);
      return database.transaction(async tx => {
        const root = await lockRoot(tx, actor, saveId);
        const world = await worldState(tx, root);
        const old = (await tx.execute(sql`SELECT request, summary FROM career_world_periods WHERE career_save_id = ${saveId} AND season = ${request.season} AND kind = 'PERIOD' AND sequence = ${request.period}`)).rows[0];
        if (old) { checkRetry(old.request, request); return old.summary; }
        if (world.season !== request.season || request.period !== world.period + 1 || world.elapsed_year + request.elapsedYears > 1 + 1e-9) throw new CareerError(409, "Career period must be the next period within this season");
        const players = await loadNpcs(tx, saveId, { activeOnly: true });
        const developed = players.map(npc => developNpc(npc, root.world_seed, root.world_generation_version, `${request.season}:${request.period}`, request.elapsedYears, request.opportunity));
        await persistNpcs(tx, saveId, developed);
        const summary = { season: request.season, period: request.period, elapsedYears: request.elapsedYears,
          changes: developed.filter(npc => npc.status === "ACTIVE").map(npc => ({ npcId: npc.id, abilityDelta: npc.development.recentDelta })) };
        await tx.execute(sql`INSERT INTO career_world_periods (career_save_id, season, kind, sequence, request, summary)
          VALUES (${saveId}, ${request.season}, 'PERIOD', ${request.period}, ${JSON.stringify(request)}::jsonb, ${JSON.stringify(summary)}::jsonb)`);
        await tx.execute(sql`UPDATE career_world_state SET period = ${request.period}, elapsed_year = ${Math.min(1, world.elapsed_year + request.elapsedYears)} WHERE career_save_id = ${saveId}`);
        await tx.execute(sql`UPDATE career_saves SET updated_at = NOW() WHERE id = ${saveId}`);
        return summary;
      });
    },
    async processOffSeason(actor: CareerActor, saveId: string, body: unknown) {
      const request = offSeasonSchema.parse(body);
      return database.transaction(async tx => {
        const root = await lockRoot(tx, actor, saveId);
        const world = await worldState(tx, root);
        const old = (await tx.execute(sql`SELECT request, summary FROM career_world_periods WHERE career_save_id = ${saveId} AND season = ${request.season} AND kind = 'OFF_SEASON' AND sequence = 0`)).rows[0];
        if (old) { checkRetry(old.request, request); return old.summary; }
        if (request.season !== world.season || root.current_season !== world.season) throw new CareerError(409, "Off-season must close the current season");
        const playerDbVersion = Number((root as Root & {player_database_version?:number}).player_database_version ?? 1);
        // v5 replaces retirements instead of adding fixed classes, so prospects are decided after retirements (below).
        const steady = playerDbVersion >= 5;
        const evolved = evolveOffSeason(await loadNpcs(tx, saveId), root.world_seed, root.world_generation_version, world.season, 1 - world.elapsed_year, request.opportunity,
          playerDbVersion >= 4 ? isBasePopulation : undefined, steady ? 0 : undefined);
        // v6: shortfalls at the top of the pyramid go to the best young players below as breakthroughs.
        const tips = playerDbVersion >= 6 ? breakthroughs(evolved.players, root.world_seed, root.world_generation_version, world.season) : null;
        if (tips) evolved.players = tips.players;
        const intakes = steady ? steadyIntakes(evolved.players) : { junior: JUNIOR_COHORT.annualIntake, prospects: 0, women: 20 };
        if (intakes.prospects) {
          const prospects = generateProspects(root.world_seed, root.world_generation_version, world.season + 1, intakes.prospects, evolved.players);
          evolved.players.push(...prospects); evolved.entrants.push(...prospects.map(npc => npc.id));
        }
        if (Number((root as Root & { event_database_version?: number }).event_database_version ?? 1) >= 2) {
          const intake = generateJuniorCohort(root.world_seed, root.world_generation_version, world.season + 1, intakes.junior, evolved.players, `intake:${world.season + 1}`);
          evolved.players.push(...intake); evolved.entrants.push(...intake.map(npc => npc.id));
        }
        if (Number((root as Root & {event_database_version?:number}).event_database_version ?? 1) >= 3) {
          const intake = generateWomenCohort(root.world_seed, root.world_generation_version, world.season + 1, intakes.women, evolved.players);
          evolved.players.push(...intake); evolved.entrants.push(...intake.map(p => p.id));
        }
        const playerDb = Number((root as Root & {player_database_version?:number}).player_database_version ?? 1);
        if (playerDb >= 2) {
          const ids = new Set(evolved.entrants), old = evolved.players.filter(p => !ids.has(p.id));
          const name = playerDb >= 3 ? geographicalIdentitiesV3 : geographicalIdentities;
          const replacements = new Map(name(root.world_seed, evolved.players.filter(p => ids.has(p.id)), old).map(p => [p.id, p]));
          evolved.players = evolved.players.map(p => replacements.get(p.id) ?? p);
        }
        if (playerDb >= 4) {
          // Squads are topped back up to size for the new season (retirees replaced by local entrants).
          const intake = worldExpansion(root.world_seed, root.world_generation_version, world.season + 1, evolved.players, `s${world.season + 1}`);
          evolved.players.push(...intake); evolved.entrants.push(...intake.map(p => p.id));
        }
        await persistNpcs(tx, saveId, evolved.players);
        const summary = { completedSeason: world.season, nextSeason: world.season + 1, retired: evolved.retired, entrants: evolved.entrants,
          ...(tips ? { breakthroughs: tips.tips } : {}) };
        await tx.execute(sql`INSERT INTO career_world_periods (career_save_id, season, kind, sequence, request, summary)
          VALUES (${saveId}, ${world.season}, 'OFF_SEASON', 0, ${JSON.stringify(request)}::jsonb, ${JSON.stringify(summary)}::jsonb)`);
        await tx.execute(sql`UPDATE career_world_state SET season = season + 1, period = 0, elapsed_year = 0 WHERE career_save_id = ${saveId}`);
        await tx.execute(sql`UPDATE career_saves SET current_season = current_season + 1, current_week = 1, updated_at = NOW() WHERE id = ${saveId}`);
        return summary;
      });
    },
  };
}
