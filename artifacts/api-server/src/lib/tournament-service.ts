// Tournaments (first release): admin-created, singles, straight knockout or groups then knockout.
// Results are recorded in the tournament tables only. Nothing here writes league matches, Elo,
// stats, records or achievements (Graeme, Dec 2026: "keep them separate").
// Rules are in tournament-draw.ts; this file is storage and transactions.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import {
  planDraw, groupStandings, knockoutQualifiers, orderBySeed, validateDrawSettings,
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
  /** X01 only: best of this many legs (1, 3, 5, 7). */
  legs?: number;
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

const LEGS = new Set([1, 3, 5, 7, 9, 11]);
type Row = Record<string, any>;

async function eligibleGameType(key: string) {
  const g = (await db.execute(sql`SELECT key, name, engine, category, enabled, config FROM game_types WHERE key = ${key}`)).rows[0] as Row | undefined;
  if (!g) throw new TournamentError(400, "That game isn't available");
  const decision = assessTournamentFormat(tournamentEvidenceFor({ key: g.key, name: g.name, engine: g.engine, category: g.category, enabled: g.enabled }));
  if (!decision.eligible) throw new TournamentError(400, `${g.name} can't be used for a tournament yet: ${decision.reasons.join("; ")}`);
  return g;
}

function checkSettings(format: CompetitionFormat, s: TournamentSettings, engine: string): TournamentSettings {
  if (format !== "single_elimination" && format !== "groups_then_knockout") throw new TournamentError(400, "Choose knockout or groups then knockout");
  const out: TournamentSettings = { seeding: s.seeding ?? "elo", bullUp: engine === "Gauntlet" ? true : s.bullUp !== false };
  if (engine === "X01") {
    const legs = s.legs ?? 3;
    if (!LEGS.has(legs)) throw new TournamentError(400, "Legs must be best of 1, 3, 5, 7, 9 or 11");
    out.legs = legs;
  }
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
        ${JSON.stringify({ name: g.name, engine: g.engine, config: g.config })}::jsonb, ${JSON.stringify(settings)}::jsonb) RETURNING id`)).rows[0] as Row;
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
    try { plan = planDraw(entries.map(e => ({ id: String(e.id), seed: e.seed == null ? null : Number(e.seed) })), { format: t.competition_format, groups: s.groups, qualifiersPerGroup: s.qualifiersPerGroup }); }
    catch (err) { throw new TournamentError(400, (err as Error).message); }
    for (const f of plan.fixtures) {
      const status = f.byeWinner ? "bye" : f.sideA && f.sideB ? "ready" : "pending";
      await tx.execute(sql`INSERT INTO tournament_fixtures (tournament_id, fixture_number, stage, group_key, round_number, side_a_entry_id, side_b_entry_id,
          winner_entry_id, status, next_fixture_number, next_slot)
        VALUES (${tournamentId}, ${f.number}, ${f.stage}, ${f.groupKey}, ${f.round}, ${f.sideA}, ${f.sideB}, ${f.byeWinner}, ${status},
          ${f.next?.number ?? null}, ${f.next?.slot ?? null})`);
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
  /** Retries with the same key return the stored result instead of saving twice. */
  key: string;
  source: "scorer" | "admin";
};

/** Record a fixture result, move the winner on, and fill the knockout / crown the champion when due. */
export async function recordResult(tournamentId: string, input: ResultInput): Promise<{ replayed: boolean }> {
  if (input.winner !== "a" && input.winner !== "b") throw new TournamentError(400, "Say which side won");
  if (!/^[A-Za-z0-9:_-]{8,120}$/.test(input.key ?? "")) throw new TournamentError(400, "Missing result key");
  const legs = (n: unknown) => (n == null ? null : Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 99 ? (n as number) : NaN);
  const legsA = legs(input.legsA), legsB = legs(input.legsB);
  if (Number.isNaN(legsA) || Number.isNaN(legsB)) throw new TournamentError(400, "Legs must be whole numbers");
  if (legsA != null && legsB != null && (input.winner === "a" ? legsA <= legsB : legsB <= legsA)) throw new TournamentError(400, "The winner must have won more legs");
  return db.transaction(async tx => {
    const t = (await tx.execute(sql`SELECT * FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`)).rows[0] as Row | undefined;
    if (!t) throw new TournamentError(404, "Tournament not found");
    const f = (await tx.execute(sql`SELECT * FROM tournament_fixtures WHERE id = ${input.fixtureId} AND tournament_id = ${tournamentId} FOR UPDATE`)).rows[0] as Row | undefined;
    if (!f) throw new TournamentError(404, "Match not found");
    if (f.advancement_key && f.advancement_key === input.key) return { replayed: true };
    if (t.lifecycle !== "in_progress") throw new TournamentError(409, "This tournament isn't running");
    if (f.status === "completed" || f.status === "bye") throw new TournamentError(409, "This match already has a result");
    if (f.status !== "ready" || !f.side_a_entry_id || !f.side_b_entry_id) throw new TournamentError(409, "This match isn't ready to play yet");
    const winnerId = input.winner === "a" ? f.side_a_entry_id : f.side_b_entry_id;
    const detail = input.detail ? String(input.detail).slice(0, 300) : null;
    await tx.execute(sql`UPDATE tournament_fixtures SET winner_entry_id = ${winnerId}, status = 'completed', legs_a = ${legsA}, legs_b = ${legsB},
        result_detail = ${detail}, result_stats = ${input.stats ? JSON.stringify(input.stats).slice(0, 20000) : null}::jsonb, result_source = ${input.source},
        advancement_key = ${input.key}, played_at = NOW(), result_linked_at = NOW(), updated_at = NOW() WHERE id = ${f.id}`);
    if (f.stage === "knockout") await advanceWinner(tx, tournamentId, Number(f.fixture_number));
    else await seedKnockoutFromGroups(tx, t);
    await tx.execute(sql`UPDATE tournaments SET updated_at = NOW() WHERE id = ${tournamentId}`);
    return { replayed: false };
  });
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

export async function deleteTournament(tournamentId: string): Promise<void> {
  await loadTournamentRow(tournamentId);
  await db.execute(sql`DELETE FROM tournaments WHERE id = ${tournamentId}`);
}

const present = (t: Row) => ({
  id: String(t.id), name: t.name, description: t.description, format: t.competition_format, lifecycle: t.lifecycle,
  gameTypeKey: t.game_type_key, gameName: t.rules_snapshot?.name ?? t.game_type_key, engine: t.rules_snapshot?.engine ?? null,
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

export async function getTournament(tournamentId: string, isAdmin: boolean) {
  const t = await loadTournamentRow(tournamentId);
  if (t.lifecycle === "draft" && !isAdmin) throw new TournamentError(404, "Tournament not found");
  const entries = (await db.execute(sql`SELECT e.id, e.entry_ref, e.display_name, e.seed, p.elo FROM tournament_entries e
    LEFT JOIN players p ON p.id::text = e.entry_ref WHERE e.tournament_id = ${tournamentId} AND e.status = 'approved' ORDER BY e.seed NULLS LAST, e.created_at`)).rows as Row[];
  const fixtures = (await db.execute(sql`SELECT * FROM tournament_fixtures WHERE tournament_id = ${tournamentId} ORDER BY fixture_number`)).rows as Row[];
  const tables = groupTables(fixtures.filter(f => f.stage === "group"), entries);
  return {
    tournament: present(t),
    entries: entries.map(e => ({ id: String(e.id), playerId: Number(e.entry_ref), name: e.display_name, seed: e.seed == null ? null : Number(e.seed), elo: e.elo == null ? null : Number(e.elo) })),
    fixtures: fixtures.map(f => ({
      id: String(f.id), number: Number(f.fixture_number), stage: f.stage, groupKey: f.group_key, round: f.round_number == null ? null : Number(f.round_number),
      sideA: f.side_a_entry_id ? String(f.side_a_entry_id) : null, sideB: f.side_b_entry_id ? String(f.side_b_entry_id) : null,
      winner: f.winner_entry_id ? String(f.winner_entry_id) : null, status: f.status, legsA: f.legs_a, legsB: f.legs_b,
      detail: f.result_detail, source: f.result_source, playedAt: f.played_at, next: f.next_fixture_number == null ? null : { number: Number(f.next_fixture_number), slot: f.next_slot },
    })),
    groups: tables.map(t => ({ key: t.key, standings: t.standings })),
  };
}

export { orderBySeed };
