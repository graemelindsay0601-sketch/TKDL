// Tournaments (first release): admin-created, singles, straight knockout or groups then knockout.
// Results are recorded in the tournament tables only. Nothing here writes league matches, Elo,
// stats, records or achievements (Graeme, Dec 2026: "keep them separate").
// Rules are in tournament-draw.ts; this file is storage and transactions.
import { sql } from "drizzle-orm";
import { statsJson } from "./tournament-stats-json";
import { tournamentStats, type PlayedNight } from "./tournament-stats";
import { nightReport, tournamentReport, type TieResult } from "./tournament-report";
import { db } from "@workspace/db";
import {
  planDraw, groupStandings, knockoutQualifiers, orderBySeed, validateDrawSettings, tieState,
  type CompetitionFormat, type GroupResult, type StandingRow,
} from "./tournament-draw";
import { buildSingleEliminationOpeningRound } from "./tournament-scheduling";
import { assessTournamentFormat, tournamentEvidenceFor } from "./tournament-format-registry";

export class TournamentError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export type TournamentSettings = {
  groups?: number;
  qualifiersPerGroup?: number;
  /** X01 only: best of this many legs by default (each night's length can be changed when it starts). */
  legs?: number;
  /** Knockout ties before the final: nights per tie (most nights won goes through). */
  nightsPerTie?: number;
  /** Nights for the final. */
  finalNights?: number;
  /** "own": the admin's pairings, in the order the players were listed (knockout only). */
  pairing?: "seeded" | "own";
  /** Shown on the winner's profile. Defaults to the tournament name. */
  trophyName?: string;
  /** Bull up for the throw in each match (the Gauntlet always bulls up). */
  bullUp?: boolean;
  seeding?: "elo" | "random" | "manual";
};

export type CreateTournamentInput = {
  name: string;
  description?: string;
  gameTypeKey: string;
  format: CompetitionFormat;
  settings: TournamentSettings;
  playerIds: number[];
  /** Manual seeding: player ids in seed order (others unseeded after them). */
  seedOrder?: number[];
};

const LEGS = new Set([1, 3, 5, 7, 9, 11, 13]);
const nightsOk = (n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 7;
type Row = Record<string, any>;

/** Not a game: the two players agree what to play before each match or night (501 one night, Cricket the next…). */
export const PLAYERS_CHOICE = "players_choice";

/** Games players can pick in a Players' choice tournament: every game that's good for tournaments. */
export async function choiceGames(): Promise<{ key: string; name: string; engine: string }[]> {
  const rows = (await db.execute(sql`SELECT key, name, engine, category, enabled FROM game_types ORDER BY sort_order`)).rows as Row[];
  return rows.filter(g => assessTournamentFormat(tournamentEvidenceFor({ key: g.key, name: g.name, engine: g.engine, category: g.category, enabled: g.enabled })).eligible)
    .map(g => ({ key: String(g.key), name: String(g.name), engine: String(g.engine) }));
}

async function eligibleGameType(key: string) {
  if (key === PLAYERS_CHOICE) return { key: PLAYERS_CHOICE, name: "Players' choice", engine: "X01", category: "mixed", enabled: true, config: {} } as Row;
  const g = (await db.execute(sql`SELECT key, name, engine, category, enabled, config FROM game_types WHERE key = ${key}`)).rows[0] as Row | undefined;
  if (!g) throw new TournamentError(400, "That game isn't available");
  const decision = assessTournamentFormat(tournamentEvidenceFor({ key: g.key, name: g.name, engine: g.engine, category: g.category, enabled: g.enabled }));
  if (!decision.eligible) throw new TournamentError(400, `${g.name} can't be used for a tournament yet: ${decision.reasons.join("; ")}`);
  return g;
}

function checkSettings(format: CompetitionFormat, s: TournamentSettings, engine: string): TournamentSettings {
  if (format !== "single_elimination" && format !== "groups_then_knockout") throw new TournamentError(400, "Choose knockout or groups then knockout");
  const out: TournamentSettings = { seeding: s.seeding ?? "elo", bullUp: engine === "Gauntlet" ? true : s.bullUp !== false };
  // Players' choice: legs is the usual length for X01 nights (they can still change it before each night).
  if (engine === "X01") {
    const legs = s.legs ?? 3;
    if (!LEGS.has(legs)) throw new TournamentError(400, "Match length must be first to 1 to 7 legs");
    out.legs = legs;
  }
  const nightsPerTie = s.nightsPerTie ?? 1, finalNights = s.finalNights ?? 1;
  if (!nightsOk(nightsPerTie) || !nightsOk(finalNights)) throw new TournamentError(400, "Nights must be between 1 and 7");
  out.nightsPerTie = nightsPerTie; out.finalNights = finalNights;
  if (s.pairing === "own") {
    if (format !== "single_elimination") throw new TournamentError(400, "Your own pairings work for a straight knockout only");
    out.pairing = "own"; out.seeding = "manual";
  }
  const trophy = (s.trophyName ?? "").trim();
  if (trophy.length > 80) throw new TournamentError(400, "Keep the trophy name to 80 characters");
  if (trophy) out.trophyName = trophy;
  if (format === "groups_then_knockout") { out.groups = s.groups; out.qualifiersPerGroup = s.qualifiersPerGroup; }
  return out;
}

async function playersById(ids: number[]) {
  if (!ids.length) return new Map<number, Row>();
  const rows = (await db.execute(sql`SELECT id, name, elo FROM players WHERE id = ANY(${`{${ids.join(",")}}`}::int[])`)).rows as Row[];
  return new Map(rows.map(r => [Number(r.id), r]));
}

/** Seeds: by Elo (highest first), random, or the admin's order. Returns player ids in seed order. */
function seedOrder(players: Row[], seeding: TournamentSettings["seeding"], manual?: number[]): number[] {
  const ids = players.map(p => Number(p.id));
  if (seeding === "manual" && manual?.length) {
    const set = new Set(ids);
    const first = manual.filter(id => set.delete(id));
    return [...first, ...ids.filter(id => set.has(id))];
  }
  if (seeding === "random") {
    const a = [...ids];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  return [...players].sort((x, y) => Number(y.elo ?? 0) - Number(x.elo ?? 0) || String(x.name).localeCompare(String(y.name))).map(p => Number(p.id));
}

export async function createTournament(input: CreateTournamentInput, adminId: string | null): Promise<string> {
  const name = (input.name ?? "").trim();
  if (name.length < 1 || name.length > 120) throw new TournamentError(400, "Give the tournament a name (up to 120 characters)");
  const g = await eligibleGameType(input.gameTypeKey);
  const settings = checkSettings(input.format, input.settings ?? {}, g.engine);
  const ids = [...new Set((input.playerIds ?? []).map(Number).filter(Number.isInteger))];
  const players = await playersById(ids);
  if (players.size !== ids.length) throw new TournamentError(400, "One or more players weren't found");
  const problem = validateDrawSettings(ids.length, { format: input.format, groups: settings.groups, qualifiersPerGroup: settings.qualifiersPerGroup });
  if (problem) throw new TournamentError(400, problem);
  const order = seedOrder([...players.values()], settings.seeding, input.seedOrder);
  return db.transaction(async tx => {
    const t = (await tx.execute(sql`INSERT INTO tournaments (name, description, owner_admin_id, competition_format, participant_type, visibility, lifecycle, game_type_key, rules_snapshot, settings)
      VALUES (${name}, ${(input.description ?? "").slice(0, 500)}, ${adminId}, ${input.format}, 'singles', 'private', 'draft', ${g.key},
        ${JSON.stringify(g.key === PLAYERS_CHOICE ? { name: g.name, engine: "mixed" } : { name: g.name, engine: g.engine, config: g.config })}::jsonb, ${JSON.stringify(settings)}::jsonb) RETURNING id`)).rows[0] as Row;
    for (const [i, pid] of order.entries()) {
      await tx.execute(sql`INSERT INTO tournament_entries (tournament_id, entry_type, entry_ref, display_name, status, seed)
        VALUES (${t.id}, 'player', ${String(pid)}, ${players.get(pid)!.name}, 'approved', ${i + 1})`);
    }
    return String(t.id);
  });
}

/** Draft only: replace the players and seeding. */
export async function setEntries(tournamentId: string, playerIds: number[], seedIds?: number[]): Promise<void> {
  const t = await loadTournamentRow(tournamentId);
  if (t.lifecycle !== "draft") throw new TournamentError(409, "Players can only be changed before the draw");
  const ids = [...new Set(playerIds.map(Number).filter(Number.isInteger))];
  const players = await playersById(ids);
  if (players.size !== ids.length) throw new TournamentError(400, "One or more players weren't found");
  const s = t.settings as TournamentSettings;
  const problem = validateDrawSettings(ids.length, { format: t.competition_format, groups: s.groups, qualifiersPerGroup: s.qualifiersPerGroup });
  if (problem) throw new TournamentError(400, problem);
  const order = seedOrder([...players.values()], seedIds?.length ? "manual" : s.seeding, seedIds);
  await db.transaction(async tx => {
    await tx.execute(sql`DELETE FROM tournament_entries WHERE tournament_id = ${tournamentId}`);
    for (const [i, pid] of order.entries()) {
      await tx.execute(sql`INSERT INTO tournament_entries (tournament_id, entry_type, entry_ref, display_name, status, seed)
        VALUES (${tournamentId}, 'player', ${String(pid)}, ${players.get(pid)!.name}, 'approved', ${i + 1})`);
    }
    await tx.execute(sql`UPDATE tournaments SET updated_at = NOW() WHERE id = ${tournamentId}`);
  });
}

async function loadTournamentRow(id: string, tx: { execute: typeof db.execute } = db): Promise<Row> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new TournamentError(404, "Tournament not found");
  const t = (await tx.execute(sql`SELECT * FROM tournaments WHERE id = ${id}`)).rows[0] as Row | undefined;
  if (!t) throw new TournamentError(404, "Tournament not found");
  return t;
}

/** Make the draw and start the tournament. Byes in the first knockout round go straight through. */
export async function startTournament(tournamentId: string): Promise<void> {
  await db.transaction(async tx => {
    const t = (await tx.execute(sql`SELECT * FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`)).rows[0] as Row | undefined;
    if (!t) throw new TournamentError(404, "Tournament not found");
    if (t.lifecycle !== "draft") throw new TournamentError(409, "The draw has already been made");
    const entries = (await tx.execute(sql`SELECT id, seed FROM tournament_entries WHERE tournament_id = ${tournamentId} AND status = 'approved' ORDER BY seed NULLS LAST, created_at`)).rows as Row[];
    const s = t.settings as TournamentSettings;
    let plan;
    try { plan = planDraw(entries.map(e => ({ id: String(e.id), seed: e.seed == null ? null : Number(e.seed) })), { format: t.competition_format, groups: s.groups, qualifiersPerGroup: s.qualifiersPerGroup, pairInOrder: s.pairing === "own" }); }
    catch (err) { throw new TournamentError(400, (err as Error).message); }
    const lastRound = Math.max(0, ...plan.fixtures.filter(f => f.stage === "knockout").map(f => f.round));
    for (const f of plan.fixtures) {
      const status = f.byeWinner ? "bye" : f.sideA && f.sideB ? "ready" : "pending";
      const nights = f.stage !== "knockout" ? 1 : f.round === lastRound ? s.finalNights ?? 1 : s.nightsPerTie ?? 1;
      await tx.execute(sql`INSERT INTO tournament_fixtures (tournament_id, fixture_number, stage, group_key, round_number, side_a_entry_id, side_b_entry_id,
          winner_entry_id, status, next_fixture_number, next_slot, nights)
        VALUES (${tournamentId}, ${f.number}, ${f.stage}, ${f.groupKey}, ${f.round}, ${f.sideA}, ${f.sideB}, ${f.byeWinner}, ${status},
          ${f.next?.number ?? null}, ${f.next?.slot ?? null}, ${nights})`);
    }
    for (const f of plan.fixtures) if (f.byeWinner) await advanceWinner(tx, tournamentId, f.number);
    await tx.execute(sql`UPDATE tournaments SET lifecycle = 'in_progress', starts_at = COALESCE(starts_at, NOW()), updated_at = NOW() WHERE id = ${tournamentId}`);
  });
}

type Tx = { execute: typeof db.execute };

/** Put a finished fixture's winner into the fixture it feeds, and mark that one ready when both sides are known. */
async function advanceWinner(tx: Tx, tournamentId: string, fixtureNumber: number): Promise<void> {
  const f = (await tx.execute(sql`SELECT * FROM tournament_fixtures WHERE tournament_id = ${tournamentId} AND fixture_number = ${fixtureNumber}`)).rows[0] as Row;
  if (!f?.winner_entry_id) return;
  if (f.next_fixture_number == null) {
    if (f.stage === "knockout") {
      await tx.execute(sql`UPDATE tournaments SET champion_entry_id = ${f.winner_entry_id}, lifecycle = 'completed', ends_at = NOW(), updated_at = NOW() WHERE id = ${tournamentId}`);
    }
    return;
  }
  const col = f.next_slot === "b" ? sql`side_b_entry_id` : sql`side_a_entry_id`;
  await tx.execute(sql`UPDATE tournament_fixtures SET ${col} = ${f.winner_entry_id}, updated_at = NOW()
    WHERE tournament_id = ${tournamentId} AND fixture_number = ${f.next_fixture_number}`);
  await tx.execute(sql`UPDATE tournament_fixtures SET status = 'ready', updated_at = NOW()
    WHERE tournament_id = ${tournamentId} AND fixture_number = ${f.next_fixture_number} AND status = 'pending'
      AND side_a_entry_id IS NOT NULL AND side_b_entry_id IS NOT NULL`);
}

/** When the last group match is in, fill the knockout from the group tables (winners first, then runners-up…). */
async function seedKnockoutFromGroups(tx: Tx, t: Row): Promise<void> {
  const fixtures = (await tx.execute(sql`SELECT * FROM tournament_fixtures WHERE tournament_id = ${t.id} ORDER BY fixture_number`)).rows as Row[];
  const group = fixtures.filter(f => f.stage === "group");
  if (!group.length || group.some(f => f.status !== "completed")) return;
  const ko = fixtures.filter(f => f.stage === "knockout");
  if (ko.some(f => f.side_a_entry_id || f.side_b_entry_id)) return; // already seeded
  const entries = (await tx.execute(sql`SELECT id, seed FROM tournament_entries WHERE tournament_id = ${t.id} ORDER BY seed NULLS LAST, created_at`)).rows as Row[];
  const tables = groupTables(group, entries);
  const s = t.settings as TournamentSettings;
  const qualifiers = knockoutQualifiers(tables, s.qualifiersPerGroup ?? 1);
  const opening = buildSingleEliminationOpeningRound(qualifiers);
  const round1 = ko.filter(f => Number(f.round_number) === 1).sort((a, b) => a.fixture_number - b.fixture_number);
  for (const [i, o] of opening.entries()) {
    const f = round1[i];
    const status = o.byeWinner ? "bye" : o.sideA && o.sideB ? "ready" : "pending";
    await tx.execute(sql`UPDATE tournament_fixtures SET side_a_entry_id = ${o.sideA}, side_b_entry_id = ${o.sideB}, winner_entry_id = ${o.byeWinner},
        status = ${status}, updated_at = NOW() WHERE id = ${f.id}`);
    if (o.byeWinner) await advanceWinner(tx, String(t.id), Number(f.fixture_number));
  }
}

export function groupTables(groupFixtures: Row[], entries: Row[]): { key: string; standings: StandingRow[] }[] {
  const seedOf = new Map(entries.map(e => [String(e.id), e.seed == null ? Infinity : Number(e.seed)]));
  const keys = [...new Set(groupFixtures.map(f => String(f.group_key)))].sort();
  return keys.map(key => {
    const fx = groupFixtures.filter(f => String(f.group_key) === key);
    const ids = [...new Set(fx.flatMap(f => [String(f.side_a_entry_id), String(f.side_b_entry_id)]))].sort((a, b) => seedOf.get(a)! - seedOf.get(b)!);
    const results: GroupResult[] = fx.map(f => ({ sideA: String(f.side_a_entry_id), sideB: String(f.side_b_entry_id),
      winner: f.winner_entry_id ? String(f.winner_entry_id) : null, legsA: f.legs_a, legsB: f.legs_b }));
    return { key, standings: groupStandings(ids, results) };
  });
}

export type ResultInput = {
  fixtureId: string;
  winner: "a" | "b";
  legsA?: number | null;
  legsB?: number | null;
  detail?: string | null;
  stats?: Record<string, unknown> | null;
  /** X01: the length of this match or night (best of). */
  bestOf?: number | null;
  /** Retries with the same key return the stored result instead of saving twice. */
  key: string;
  /** Players' choice: the game the two players picked for this match or night. */
  gameKey?: string | null;
  /** Sets play: best of N sets, best of M legs a set (legsA / legsB are then sets won). */
  setsBestOf?: number | null; legsPerSet?: number | null;
  /** Typed-in results: the night the person was entering. If someone saved it first, this is refused instead of landing on the next night. */
  expectNight?: { kind: "night" | "decider"; number: number } | null;
  source: "scorer" | "admin" | "players";
};

/** The display name of a player on either side of this match, or null if they aren't in it. */
export async function playerInFixture(tournamentId: string, fixtureId: string, playerId: number): Promise<string | null> {
  const row = (await db.execute(sql`SELECT e.display_name FROM tournament_fixtures f
    JOIN tournament_entries e ON e.id IN (f.side_a_entry_id, f.side_b_entry_id)
    WHERE f.id = ${fixtureId} AND f.tournament_id = ${tournamentId} AND e.entry_ref = ${String(playerId)}`)).rows[0] as Row | undefined;
  return row ? String(row.display_name) : null;
}

/** Record a fixture result, move the winner on, and fill the knockout / crown the champion when due. */
export async function recordResult(tournamentId: string, input: ResultInput): Promise<{ replayed: boolean }> {
  if (input.winner !== "a" && input.winner !== "b") throw new TournamentError(400, "Say which side won");
  if (!/^[A-Za-z0-9:_-]{8,120}$/.test(input.key ?? "")) throw new TournamentError(400, "Missing result key");
  const legs = (n: unknown) => (n == null ? null : Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 99 ? (n as number) : NaN);
  const legsA = legs(input.legsA), legsB = legs(input.legsB);
  if (Number.isNaN(legsA) || Number.isNaN(legsB)) throw new TournamentError(400, "Legs must be whole numbers");
  if (legsA != null && legsB != null && (input.winner === "a" ? legsA <= legsB : legsB <= legsA)) throw new TournamentError(400, "The winner must have won more legs");
  const gameKey = input.gameKey ? String(input.gameKey).slice(0, 60) : null;
  const oddUpTo9 = (n: unknown) => n == null ? null : Number.isInteger(Number(n)) && Number(n) >= 1 && Number(n) <= 9 && Number(n) % 2 === 1 ? Number(n) : NaN;
  const setsBestOf = oddUpTo9(input.setsBestOf), legsPerSet = oddUpTo9(input.legsPerSet);
  if (Number.isNaN(setsBestOf) || Number.isNaN(legsPerSet)) throw new TournamentError(400, "Sets must be first to 1–5 sets, 1–5 legs a set");
  input = { ...input, setsBestOf, legsPerSet: setsBestOf ? (legsPerSet ?? 5) : null };
  if (gameKey && !(await choiceGames()).some(g => g.key === gameKey)) throw new TournamentError(400, "That game can't be used in a tournament");
  return db.transaction(async tx => {
    const t = (await tx.execute(sql`SELECT * FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`)).rows[0] as Row | undefined;
    if (!t) throw new TournamentError(404, "Tournament not found");
    input = { ...input, gameKey: gameKey ?? (t.game_type_key === PLAYERS_CHOICE ? null : String(t.game_type_key)) };
    const f = (await tx.execute(sql`SELECT * FROM tournament_fixtures WHERE id = ${input.fixtureId} AND tournament_id = ${tournamentId} FOR UPDATE`)).rows[0] as Row | undefined;
    if (!f) throw new TournamentError(404, "Match not found");
    if (f.advancement_key && f.advancement_key === input.key) return { replayed: true };
    if (Number(f.nights) > 1) return recordNight(tx, t, f, input, legsA, legsB);
    if (t.lifecycle !== "in_progress") throw new TournamentError(409, "This tournament isn't running");
    if (f.status === "completed" || f.status === "bye") throw new TournamentError(409, "This match already has a result");
    if (f.status !== "ready" || !f.side_a_entry_id || !f.side_b_entry_id) throw new TournamentError(409, "This match isn't ready to play yet");
    const winnerId = input.winner === "a" ? f.side_a_entry_id : f.side_b_entry_id;
    const detail = input.detail ? String(input.detail).slice(0, 300) : null;
    await tx.execute(sql`UPDATE tournament_fixtures SET winner_entry_id = ${winnerId}, status = 'completed', legs_a = ${legsA}, legs_b = ${legsB},
        result_detail = ${detail}, result_stats = ${statsJson(input.stats)}::jsonb, result_source = ${input.source}, game_key = ${input.gameKey ?? null},
        sets_best_of = ${input.setsBestOf ?? null}, legs_per_set = ${input.legsPerSet ?? null},
        advancement_key = ${input.key}, played_at = NOW(), result_linked_at = NOW(), updated_at = NOW() WHERE id = ${f.id}`);
    if (f.stage === "knockout") await advanceWinner(tx, tournamentId, Number(f.fixture_number));
    else await seedKnockoutFromGroups(tx, t);
    await tx.execute(sql`UPDATE tournaments SET updated_at = NOW() WHERE id = ${tournamentId}`);
    return { replayed: false };
  });
}

async function nightsOf(tx: Tx, fixtureId: string): Promise<Row[]> {
  return (await tx.execute(sql`SELECT * FROM tournament_nights WHERE fixture_id = ${fixtureId} ORDER BY kind DESC, night_number`)).rows as Row[];
}
const nightResults = (f: Row, rows: Row[]) => rows.map(n => ({ kind: n.kind as "night" | "decider", winner: (String(n.winner_entry_id) === String(f.side_a_entry_id) ? "a" : "b") as "a" | "b" }));

/**
 * One night of a tie played over several nights. The tie is decided as soon as one side can't be
 * caught (more than half the nights), or once every night is in (and a deciding leg if level). Nights
 * left after that can still be played for the stats; they can't change who goes through.
 */
async function recordNight(tx: Tx, t: Row, f: Row, input: ResultInput, legsA: number | null, legsB: number | null): Promise<{ replayed: boolean }> {
  const done = (await tx.execute(sql`SELECT 1 FROM tournament_nights WHERE fixture_id = ${f.id} AND idem_key = ${input.key}`)).rows.length > 0;
  if (done) return { replayed: true };
  const before = tieState(Number(f.nights), nightResults(f, await nightsOf(tx, String(f.id))));
  const rubber = f.status === "completed" && before.deadRubber;
  if (t.lifecycle !== "in_progress" && !(rubber && t.lifecycle === "completed")) throw new TournamentError(409, "This tournament isn't running");
  if (!rubber && (f.status !== "ready" || !f.side_a_entry_id || !f.side_b_entry_id)) throw new TournamentError(409, f.status === "completed" ? "This tie is already decided" : "This tie isn't ready to play yet");
  const bestOf = input.bestOf == null ? null : Number(input.bestOf);
  if (bestOf != null && !(Number.isInteger(bestOf) && bestOf >= 1 && bestOf <= 25 && bestOf % 2 === 1)) throw new TournamentError(400, "That match length isn't allowed");
  if (!before.next) throw new TournamentError(409, "This tie is already decided");
  const kind = before.next, number = kind === "decider" ? 1 : before.nextNight;
  const want = input.expectNight;
  if (want && (want.kind !== kind || (kind === "night" && Number(want.number) !== number))) {
    throw new TournamentError(409, `${want.kind === "decider" ? "The deciding leg" : `Night ${Number(want.number)}`} already has a result. Close this to see it`);
  }
  const winnerId = input.winner === "a" ? f.side_a_entry_id : f.side_b_entry_id;
  await tx.execute(sql`INSERT INTO tournament_nights (tournament_id, fixture_id, night_number, kind, winner_entry_id, legs_a, legs_b, best_of, detail, stats, source, idem_key, game_key, sets_best_of, legs_per_set)
    VALUES (${t.id}, ${f.id}, ${number}, ${kind}, ${winnerId}, ${legsA}, ${legsB}, ${kind === "decider" || input.setsBestOf ? (kind === "decider" ? 1 : null) : bestOf},
      ${input.detail ? String(input.detail).slice(0, 300) : null}, ${statsJson(input.stats)}::jsonb, ${input.source}, ${input.key}, ${input.gameKey ?? null}, ${kind === "decider" ? null : input.setsBestOf ?? null}, ${kind === "decider" ? null : input.legsPerSet ?? null})`);
  const after = tieState(Number(f.nights), nightResults(f, await nightsOf(tx, String(f.id))));
  if (rubber) {
    // Already decided: keep the winner, just bring the night count and wording up to date.
    await tx.execute(sql`UPDATE tournament_fixtures SET legs_a = ${after.nightsA}, legs_b = ${after.nightsB}, result_detail = ${tieDetail(after, Number(f.nights))}, updated_at = NOW() WHERE id = ${f.id}`);
  } else if (after.winner) {
    await tx.execute(sql`UPDATE tournament_fixtures SET winner_entry_id = ${after.winner === "a" ? f.side_a_entry_id : f.side_b_entry_id}, status = 'completed',
        legs_a = ${after.nightsA}, legs_b = ${after.nightsB}, result_detail = ${tieDetail(after, Number(f.nights))}, result_source = ${input.source},
        played_at = NOW(), result_linked_at = NOW(), updated_at = NOW() WHERE id = ${f.id}`);
    await advanceWinner(tx, String(t.id), Number(f.fixture_number));
  } else {
    await tx.execute(sql`UPDATE tournament_fixtures SET legs_a = ${after.nightsA}, legs_b = ${after.nightsB}, updated_at = NOW() WHERE id = ${f.id}`);
  }
  await tx.execute(sql`UPDATE tournaments SET updated_at = NOW() WHERE id = ${t.id}`);
  return { replayed: false };
}

/** "Won 3–0 on nights", plus how many nights are left to play for the stats. */
function tieDetail(st: ReturnType<typeof tieState>, nights: number): string {
  const hi = Math.max(st.nightsA, st.nightsB), lo = Math.min(st.nightsA, st.nightsB);
  const base = st.nightsA === st.nightsB ? `${st.nightsA}–${st.nightsB} on nights, won the deciding leg` : `Won ${hi}–${lo} on nights`;
  const left = st.deadRubber ? nights - st.played : 0;
  return left > 0 ? `${base} · ${left === 1 ? "last night" : `${left} nights`} still to play for the stats` : base;
}

/**
 * Ties already out of reach when the early decision came in (23 Dec 2026) were still waiting for every
 * night: settle them now, putting the winner through. Runs once, as a migration step.
 */
export async function settleClinchedTies(): Promise<number> {
  const open = (await db.execute(sql`SELECT f.id, f.tournament_id FROM tournament_fixtures f JOIN tournaments t ON t.id = f.tournament_id
    WHERE f.status = 'ready' AND f.nights > 1 AND t.lifecycle = 'in_progress'`)).rows as Row[];
  let settled = 0;
  for (const o of open) {
    await db.transaction(async tx => {
      const t = (await tx.execute(sql`SELECT * FROM tournaments WHERE id = ${o.tournament_id} FOR UPDATE`)).rows[0] as Row;
      const f = (await tx.execute(sql`SELECT * FROM tournament_fixtures WHERE id = ${o.id} FOR UPDATE`)).rows[0] as Row;
      if (!t || !f || f.status !== "ready" || t.lifecycle !== "in_progress") return;
      const st = tieState(Number(f.nights), nightResults(f, await nightsOf(tx, String(f.id))));
      if (!st.winner) return;
      await tx.execute(sql`UPDATE tournament_fixtures SET winner_entry_id = ${st.winner === "a" ? f.side_a_entry_id : f.side_b_entry_id}, status = 'completed',
          legs_a = ${st.nightsA}, legs_b = ${st.nightsB}, result_detail = ${tieDetail(st, Number(f.nights))}, result_source = COALESCE(result_source, 'scorer'),
          played_at = NOW(), result_linked_at = NOW(), updated_at = NOW() WHERE id = ${f.id}`);
      await advanceWinner(tx, String(t.id), Number(f.fixture_number));
      await tx.execute(sql`UPDATE tournaments SET updated_at = NOW() WHERE id = ${t.id}`);
      settled++;
    });
  }
  return settled;
}

/**
 * Admin correction: clear a result so it can be played or entered again. Only while nothing that
 * depends on it has been played: the next knockout match, or (for a group match) any knockout match.
 */
export async function resetResult(tournamentId: string, fixtureId: string): Promise<void> {
  await db.transaction(async tx => {
    const t = (await tx.execute(sql`SELECT * FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`)).rows[0] as Row | undefined;
    if (!t) throw new TournamentError(404, "Tournament not found");
    const all = (await tx.execute(sql`SELECT * FROM tournament_fixtures WHERE tournament_id = ${tournamentId} ORDER BY fixture_number FOR UPDATE`)).rows as Row[];
    const f = all.find(x => String(x.id) === fixtureId);
    if (!f) throw new TournamentError(404, "Match not found");
    if (f.status === "bye") throw new TournamentError(409, "A bye can't be cleared");
    if (Number(f.nights) > 1) return clearLastNight(tx, tournamentId, f, all);
    if (f.status !== "completed") throw new TournamentError(409, "This match has no result to clear");
    const clear = sql`winner_entry_id = NULL, status = 'ready', legs_a = NULL, legs_b = NULL, result_detail = NULL, result_stats = NULL,
      result_source = NULL, advancement_key = NULL, played_at = NULL, result_linked_at = NULL, updated_at = NOW()`;
    if (f.stage === "group") {
      const ko = all.filter(x => x.stage === "knockout");
      if (ko.some(x => x.status === "completed")) throw new TournamentError(409, "The knockout has started, so group results can't change");
      // Un-seed the knockout (it fills again when the groups are complete).
      await tx.execute(sql`UPDATE tournament_fixtures SET side_a_entry_id = NULL, side_b_entry_id = NULL, winner_entry_id = NULL, status = 'pending', updated_at = NOW()
        WHERE tournament_id = ${tournamentId} AND stage = 'knockout'`);
      await tx.execute(sql`UPDATE tournament_fixtures SET ${clear} WHERE id = ${f.id}`);
    } else {
      const next = f.next_fixture_number == null ? null : all.find(x => Number(x.fixture_number) === Number(f.next_fixture_number));
      if (next && next.status === "completed") throw new TournamentError(409, "The next round's match has been played, so this result can't change");
      await tx.execute(sql`UPDATE tournament_fixtures SET ${clear} WHERE id = ${f.id}`);
      if (next) {
        const col = f.next_slot === "b" ? sql`side_b_entry_id` : sql`side_a_entry_id`;
        await tx.execute(sql`UPDATE tournament_fixtures SET ${col} = NULL, status = 'pending', updated_at = NOW() WHERE id = ${next.id}`);
      } else {
        await tx.execute(sql`UPDATE tournaments SET champion_entry_id = NULL, lifecycle = 'in_progress', ends_at = NULL WHERE id = ${tournamentId}`);
      }
    }
    await tx.execute(sql`UPDATE tournaments SET updated_at = NOW() WHERE id = ${tournamentId}`);
  });
}

/** Multi-night tie: remove the latest night (the deciding leg first). Reopens the tie if that night decided it. */
async function clearLastNight(tx: Tx, tournamentId: string, f: Row, all: Row[]): Promise<void> {
  const rows = await nightsOf(tx, String(f.id));
  const last = rows.find(n => n.kind === "decider") ?? rows.filter(n => n.kind === "night").sort((a, b) => b.night_number - a.night_number)[0];
  if (!last) throw new TournamentError(409, "No nights have been played yet");
  // A night played after the tie was already decided: removing it can't change who went through.
  if (f.status === "completed") {
    const rest = (await nightsOf(tx, String(f.id))).filter(n => String(n.id) !== String(last.id));
    const st = tieState(Number(f.nights), nightResults(f, rest));
    if (st.winner && (st.winner === "a" ? f.side_a_entry_id : f.side_b_entry_id) === f.winner_entry_id) {
      await tx.execute(sql`DELETE FROM tournament_nights WHERE id = ${last.id}`);
      await tx.execute(sql`UPDATE tournament_fixtures SET legs_a = ${st.nightsA}, legs_b = ${st.nightsB}, result_detail = ${tieDetail(st, Number(f.nights))}, updated_at = NOW() WHERE id = ${f.id}`);
      await tx.execute(sql`UPDATE tournaments SET updated_at = NOW() WHERE id = ${tournamentId}`);
      return;
    }
  }
  if (f.status === "completed") {
    const next = f.next_fixture_number == null ? null : all.find(x => Number(x.fixture_number) === Number(f.next_fixture_number));
    if (next && (next.status === "completed" || Number(next.legs_a ?? 0) + Number(next.legs_b ?? 0) > 0)) throw new TournamentError(409, "The next round has started, so this tie can't change");
    if (next) {
      const col = f.next_slot === "b" ? sql`side_b_entry_id` : sql`side_a_entry_id`;
      await tx.execute(sql`UPDATE tournament_fixtures SET ${col} = NULL, status = 'pending', updated_at = NOW() WHERE id = ${next.id}`);
    } else {
      await tx.execute(sql`UPDATE tournaments SET champion_entry_id = NULL, lifecycle = 'in_progress', ends_at = NULL WHERE id = ${tournamentId}`);
    }
  }
  await tx.execute(sql`DELETE FROM tournament_nights WHERE id = ${last.id}`);
  const st = tieState(Number(f.nights), nightResults(f, await nightsOf(tx, String(f.id))));
  await tx.execute(sql`UPDATE tournament_fixtures SET winner_entry_id = NULL, status = 'ready', legs_a = ${st.played ? st.nightsA : null}, legs_b = ${st.played ? st.nightsB : null},
      result_detail = NULL, result_source = NULL, played_at = NULL, result_linked_at = NULL, updated_at = NOW() WHERE id = ${f.id}`);
  await tx.execute(sql`UPDATE tournaments SET updated_at = NOW() WHERE id = ${tournamentId}`);
}

/** Tournaments a player has won (for their profile). */
export async function trophiesFor(playerId: number) {
  const rows = (await db.execute(sql`SELECT t.id, t.name, t.settings, (EXTRACT(EPOCH FROM t.ends_at) * 1000)::bigint AS won_ms,
      (SELECT e2.display_name FROM tournament_fixtures fx JOIN tournament_entries e2 ON e2.id = CASE WHEN fx.winner_entry_id = fx.side_a_entry_id THEN fx.side_b_entry_id ELSE fx.side_a_entry_id END
        WHERE fx.tournament_id = t.id AND fx.stage = 'knockout' AND fx.next_fixture_number IS NULL LIMIT 1) AS runner_up
    FROM tournaments t JOIN tournament_entries e ON e.id = t.champion_entry_id
    WHERE t.lifecycle = 'completed' AND e.entry_ref = ${String(playerId)} ORDER BY t.ends_at DESC NULLS LAST LIMIT 50`)).rows as Row[];
  return rows.map(r => ({ tournamentId: String(r.id), tournament: r.name, trophy: (r.settings?.trophyName as string | undefined) || r.name, wonAt: r.won_ms == null ? null : new Date(Number(r.won_ms)).toISOString(), runnerUp: r.runner_up ?? null }));
}

/**
 * Change a tournament's game, even once it's running: a fixed game, or Players' choice (the two players
 * agree the game before each match or night). Results already played keep the game they were played as.
 */
export async function setTournamentGame(tournamentId: string, gameTypeKey: string): Promise<void> {
  const t = await loadTournamentRow(tournamentId);
  if (t.lifecycle === "completed" || t.lifecycle === "cancelled") throw new TournamentError(409, "This tournament has finished");
  const g = await eligibleGameType(gameTypeKey);
  const settings = { ...(t.settings ?? {}) } as TournamentSettings;
  if ((g.engine === "X01") && !settings.legs) settings.legs = 3;
  await db.execute(sql`UPDATE tournaments SET game_type_key = ${g.key},
    rules_snapshot = ${JSON.stringify(g.key === PLAYERS_CHOICE ? { name: g.name, engine: "mixed" } : { name: g.name, engine: g.engine, config: g.config })}::jsonb,
    settings = ${JSON.stringify(settings)}::jsonb, updated_at = NOW() WHERE id = ${tournamentId}`);
}

export async function deleteTournament(tournamentId: string): Promise<void> {
  await loadTournamentRow(tournamentId);
  await db.execute(sql`DELETE FROM tournaments WHERE id = ${tournamentId}`);
}

const present = (t: Row) => ({
  id: String(t.id), name: t.name, description: t.description, format: t.competition_format, lifecycle: t.lifecycle,
  gameTypeKey: t.game_type_key, gameName: t.rules_snapshot?.name ?? t.game_type_key, engine: t.rules_snapshot?.engine ?? null,
  playersChoice: t.game_type_key === PLAYERS_CHOICE,
  settings: t.settings as TournamentSettings, championEntryId: t.champion_entry_id ? String(t.champion_entry_id) : null,
  startsAt: t.starts_at, endsAt: t.ends_at, createdAt: t.created_at,
});

/** Everyone in the preview sees running and finished tournaments; admins also see drafts. */
export async function listTournaments(isAdmin: boolean) {
  const rows = (await db.execute(sql`SELECT t.*, (SELECT COUNT(*) FROM tournament_entries e WHERE e.tournament_id = t.id AND e.status = 'approved')::int AS entry_count,
      (SELECT display_name FROM tournament_entries e WHERE e.id = t.champion_entry_id) AS champion_name
    FROM tournaments t WHERE ${isAdmin ? sql`TRUE` : sql`t.lifecycle <> 'draft'`}
    ORDER BY CASE t.lifecycle WHEN 'in_progress' THEN 0 WHEN 'draft' THEN 1 WHEN 'completed' THEN 2 ELSE 3 END, t.created_at DESC`)).rows as Row[];
  return rows.map(t => ({ ...present(t), entryCount: Number(t.entry_count), championName: t.champion_name ?? null }));
}

/** Whole-tournament stats (lib/tournament-stats.ts) from every played night and one-night match. */
export async function getTournamentStats(tournamentId: string, isAdmin: boolean) {
  const t = await loadTournamentRow(tournamentId);
  if (t.lifecycle === "draft" && !isAdmin) throw new TournamentError(404, "Tournament not found");
  const fixtures = (await db.execute(sql`SELECT id, side_a_entry_id, side_b_entry_id, winner_entry_id, status, nights, result_stats, stage, round_number, legs_a, legs_b, sets_best_of FROM tournament_fixtures
    WHERE tournament_id = ${tournamentId} AND side_a_entry_id IS NOT NULL AND side_b_entry_id IS NOT NULL`)).rows as Row[];
  const nightRows = (await db.execute(sql`SELECT fixture_id, winner_entry_id, stats FROM tournament_nights WHERE tournament_id = ${tournamentId}`)).rows as Row[];
  const played: PlayedNight[] = [];
  for (const f of fixtures) {
    const a = String(f.side_a_entry_id), b = String(f.side_b_entry_id);
    if (Number(f.nights ?? 1) > 1) {
      for (const n of nightRows.filter(x => String(x.fixture_id) === String(f.id)))
        played.push({ sideA: a, sideB: b, winner: n.winner_entry_id ? String(n.winner_entry_id) : null, stats: (n.stats ?? null) as PlayedNight["stats"] });
    } else if (f.status === "completed") {
      played.push({ sideA: a, sideB: b, winner: f.winner_entry_id ? String(f.winner_entry_id) : null, stats: (f.result_stats ?? null) as PlayedNight["stats"] });
    }
  }
  const stats = tournamentStats(played);
  // The story of the event (tournament-report.ts): the champion's road through the knockout.
  const names = new Map(((await db.execute(sql`SELECT id, display_name FROM tournament_entries WHERE tournament_id = ${tournamentId}`)).rows as Row[]).map(e => [String(e.id), String(e.display_name)]));
  const ko = fixtures.filter(f => f.stage === "knockout");
  const rounds = Math.max(0, ...ko.map(f => Number(f.round_number ?? 0)));
  const roundName = (r: number) => (r === rounds ? "Final" : r === rounds - 1 ? "Semi-final" : r === rounds - 2 ? "Quarter-final" : `Round ${r}`);
  const ties: TieResult[] = ko.filter(f => f.status === "completed").map(f => {
    const a = f.legs_a == null ? null : Number(f.legs_a), b = f.legs_b == null ? null : Number(f.legs_b);
    const wIsA = String(f.winner_entry_id) === String(f.side_a_entry_id);
    const score = a == null || b == null ? null : `${wIsA ? a : b}–${wIsA ? b : a}${Number(f.nights ?? 1) > 1 ? " on nights" : f.sets_best_of ? " in sets" : ""}`;
    return { round: Number(f.round_number ?? 0), roundName: roundName(Number(f.round_number ?? 0)), a: String(f.side_a_entry_id), b: String(f.side_b_entry_id), winner: f.winner_entry_id ? String(f.winner_entry_id) : null, score };
  });
  const settings = (t.settings ?? {}) as { trophyName?: string };
  const report = tournamentReport({ name: String(t.name), trophy: settings.trophyName ?? null, champion: t.champion_entry_id ? String(t.champion_entry_id) : null, ties, stats, nameOf: id => names.get(id) ?? "?" });
  return { finished: t.lifecycle === "completed", ...stats, report };
}

/** A played match or tie, night by night, with what was saved for each (for "see this night"). */
export async function getPlayed(tournamentId: string, fixtureId: string, isAdmin: boolean) {
  const t = await loadTournamentRow(tournamentId);
  if (t.lifecycle === "draft" && !isAdmin) throw new TournamentError(404, "Tournament not found");
  const f = (await db.execute(sql`SELECT * FROM tournament_fixtures WHERE id = ${fixtureId} AND tournament_id = ${tournamentId}`)).rows[0] as Row | undefined;
  if (!f) throw new TournamentError(404, "Match not found");
  const nights = (await db.execute(sql`SELECT * FROM tournament_nights WHERE fixture_id = ${fixtureId} ORDER BY kind DESC, night_number`)).rows as Row[];
  const ents = new Map(((await db.execute(sql`SELECT id, display_name FROM tournament_entries WHERE tournament_id = ${tournamentId}`)).rows as Row[]).map(e => [String(e.id), String(e.display_name)]));
  const names: [string, string] = [ents.get(String(f.side_a_entry_id)) ?? "?", ents.get(String(f.side_b_entry_id)) ?? "?"];
  // The match report for a night with its legs kept (tournament-report.ts), like the league's.
  const reportFor = (r: Row, stats: unknown, key: string) => {
    const st = stats as { legs?: Parameters<typeof nightReport>[0]["legs"]; summary?: { rows?: { label: string; a: string; b: string }[] } } | null;
    if (!st?.legs?.length || !r.winner_entry_id) return null;
    const co = st.summary?.rows?.find(x => x.label === "Checkouts");
    try {
      return nightReport({ key, gameType: String(r.game_key ?? f.game_key ?? t.game_type_key ?? "501"), names, winnerSeat: String(r.winner_entry_id) === String(f.side_a_entry_id) ? 0 : 1,
        legs: st.legs, setsBestOf: r.sets_best_of == null ? null : Number(r.sets_best_of), legsPerSet: r.legs_per_set == null ? null : Number(r.legs_per_set),
        bestOf: r.best_of == null ? null : Number(r.best_of), checkouts: [co?.a, co?.b] });
    } catch { return null; }
  };
  const one = (r: Row, stats: unknown) => ({ winner: r.winner_entry_id ? String(r.winner_entry_id) : null, legsA: r.legs_a ?? null, legsB: r.legs_b ?? null,
    detail: (r.detail ?? r.result_detail ?? null) as string | null, setsBestOf: r.sets_best_of ?? null, legsPerSet: r.legs_per_set ?? null,
    bestOf: r.best_of ?? null, gameKey: r.game_key ?? null, playedAt: r.played_at ?? null, source: r.source ?? r.result_source ?? null, stats: stats ?? null });
  return {
    match: { id: String(f.id), sideA: f.side_a_entry_id ? String(f.side_a_entry_id) : null, sideB: f.side_b_entry_id ? String(f.side_b_entry_id) : null, ...one(f, f.result_stats), report: reportFor(f, f.result_stats, `${f.id}`) },
    nights: nights.map(n => ({ kind: String(n.kind), number: Number(n.night_number), ...one(n, n.stats), report: reportFor(n, n.stats, `${f.id}:${n.kind}:${n.night_number}`) })),
  };
}

export async function getTournament(tournamentId: string, isAdmin: boolean) {
  const t = await loadTournamentRow(tournamentId);
  if (t.lifecycle === "draft" && !isAdmin) throw new TournamentError(404, "Tournament not found");
  const entries = (await db.execute(sql`SELECT e.id, e.entry_ref, e.display_name, e.seed, p.elo FROM tournament_entries e
    LEFT JOIN players p ON p.id::text = e.entry_ref WHERE e.tournament_id = ${tournamentId} AND e.status = 'approved' ORDER BY e.seed NULLS LAST, e.created_at`)).rows as Row[];
  const fixtures = (await db.execute(sql`SELECT * FROM tournament_fixtures WHERE tournament_id = ${tournamentId} ORDER BY fixture_number`)).rows as Row[];
  const tables = groupTables(fixtures.filter(f => f.stage === "group"), entries);
  const nightRows = (await db.execute(sql`SELECT * FROM tournament_nights WHERE tournament_id = ${tournamentId} ORDER BY kind DESC, night_number`)).rows as Row[];
  const pool = await choiceGames();
  const allGames = new Map(((await db.execute(sql`SELECT key, name FROM game_types`)).rows as Row[]).map(g => [String(g.key), String(g.name)]));
  const gameName = (k: string) => allGames.get(k) ?? k;
  const nightsFor = (f: Row) => {
    const rows = nightRows.filter(n => String(n.fixture_id) === String(f.id));
    const st = tieState(Number(f.nights ?? 1), nightResults(f, rows));
    // A decided tie with nights left can still play them for the stats (deadRubber).
    const rubber = f.status === "completed" && st.deadRubber;
    return { next: f.status === "ready" || rubber ? st.next : null, nextNight: st.nextNight, deadRubber: rubber,
      played: rows.map(n => ({ kind: n.kind, number: Number(n.night_number), winner: String(n.winner_entry_id), legsA: n.legs_a, legsB: n.legs_b, bestOf: n.best_of, source: n.source, playedAt: n.played_at,
        gameKey: n.game_key ?? null, gameName: n.game_key ? gameName(String(n.game_key)) : null,
        setsBestOf: n.sets_best_of ?? null, legsPerSet: n.legs_per_set ?? null })) };
  };
  return {
    tournament: present(t),
    entries: entries.map(e => ({ id: String(e.id), playerId: Number(e.entry_ref), name: e.display_name, seed: e.seed == null ? null : Number(e.seed), elo: e.elo == null ? null : Number(e.elo) })),
    fixtures: fixtures.map(f => ({
      id: String(f.id), number: Number(f.fixture_number), stage: f.stage, groupKey: f.group_key, round: f.round_number == null ? null : Number(f.round_number),
      sideA: f.side_a_entry_id ? String(f.side_a_entry_id) : null, sideB: f.side_b_entry_id ? String(f.side_b_entry_id) : null,
      winner: f.winner_entry_id ? String(f.winner_entry_id) : null, status: f.status, legsA: f.legs_a, legsB: f.legs_b,
      detail: f.result_detail, source: f.result_source, nights: Number(f.nights ?? 1),
      gameKey: f.game_key ?? null, gameName: f.game_key ? gameName(String(f.game_key)) : null,
      setsBestOf: f.sets_best_of ?? null, legsPerSet: f.legs_per_set ?? null, ...(Number(f.nights ?? 1) > 1 ? { tie: nightsFor(f) } : {}), playedAt: f.played_at, next: f.next_fixture_number == null ? null : { number: Number(f.next_fixture_number), slot: f.next_slot },
    })),
    groups: tables.map(t => ({ key: t.key, standings: t.standings })),
    /** Players' choice: the games the two players can pick from. */
    choiceGames: t.game_type_key === PLAYERS_CHOICE ? pool : [],
  };
}

export { orderBySeed };
