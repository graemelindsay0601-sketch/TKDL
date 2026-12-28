/**
 * Gathers one month's games for the season stats tab (season-stats.ts does the sums). A season page covers that
 * month in every game: the Singles season itself, and the Doubles, Shift Wars seasons and Showdown that ran in the
 * same dates.
 */
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { ensureMatchLegs } from "./match-legs-db";
import { x01Start, type LegStory } from "./leg-rebuild";
import { showdownStats, singlesStats, teamStats, type ShowdownStats, type SinglesMatch, type SinglesStats, type TeamResult, type TeamStats } from "./season-stats";
import { showdownMonthGames } from "../routes/showdown";
import { logger } from "./logger";

const rows = async <T,>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];
/** A database time as ISO. Plain timestamps (no zone) are UTC here. */
function iso(v: unknown): string {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? new Date(0).toISOString() : v.toISOString();
  const t = String(v ?? "");
  const zoned = /([zZ]|[+-]\d{2}(:?\d{2})?)$/.test(t);
  const d = new Date(zoned ? t.replace(" ", "T") : `${t.replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString();
}
const n = (v: unknown) => (v == null ? null : Number(v));

type SeasonRow = { id: number; name: string; start_date: string; end_date: string | null; is_active: boolean; league_type: string };

export type SeasonStatsResponse = {
  season: { id: number; name: string; leagueType: string; isActive: boolean };
  singles: (SinglesStats & { seasonId: number }) | null;
  doubles: { seasonId: number; teams: TeamStats; players: TeamStats } | null;
  shiftWars: { seasonId: number; teams: TeamStats; players: TeamStats } | null;
  showdowns: (ShowdownStats & { month: string; monthName: string; status: string; winner: string | null; captains: { a: number; b: number } })[];
  names: { players: Record<number, string>; doublesTeams: Record<number, string>; shiftWarsTeams: Record<number, string> };
  /** Games whose stats couldn't be worked out this time. */
  failed: string[];
};

/** The season of a league that ran in the given dates (most days in common), or null. */
async function overlapping(leagueType: string, start: string, end: string): Promise<SeasonRow | null> {
  const r = await rows<SeasonRow>(sql`SELECT id, name, start_date::text, end_date::text, is_active, league_type FROM seasons
    WHERE league_type = ${leagueType} AND start_date <= ${end}::date AND COALESCE(end_date, CURRENT_DATE) >= ${start}::date
    ORDER BY LEAST(COALESCE(end_date, CURRENT_DATE), ${end}::date) - GREATEST(start_date, ${start}::date) DESC, id DESC LIMIT 1`);
  return r[0] ?? null;
}

async function singlesFor(seasonId: number): Promise<SinglesStats> {
  await ensureMatchLegs();
  const ms = await rows<any>(sql`SELECT m.id, m.played_at, m.game_type, m.winner_id, m.loser_id,
      m.winner_darts, m.winner_100s, m.winner_140s, m.winner_180s, m.winner_checkout_hits, m.winner_checkout_attempts,
      m.loser_darts, m.loser_100s, m.loser_140s, m.loser_180s, m.loser_checkout_hits, m.loser_checkout_attempts, ml.legs
    FROM matches m LEFT JOIN match_legs ml ON ml.match_id = m.id WHERE m.season_id = ${seasonId}`);
  const matches: SinglesMatch[] = ms.map(m => ({
    id: Number(m.id), playedAt: iso(m.played_at), gameType: String(m.game_type ?? "501"), winnerId: Number(m.winner_id), loserId: Number(m.loser_id),
    w: { darts: n(m.winner_darts), s100: n(m.winner_100s), s140: n(m.winner_140s), s180: n(m.winner_180s), coHits: n(m.winner_checkout_hits), coAttempts: n(m.winner_checkout_attempts) },
    l: { darts: n(m.loser_darts), s100: n(m.loser_100s), s140: n(m.loser_140s), s180: n(m.loser_180s), coHits: n(m.loser_checkout_hits), coAttempts: n(m.loser_checkout_attempts) },
    legs: Array.isArray(m.legs) ? (m.legs as LegStory[]).filter(l => l && Array.isArray(l.visits)) : null, start: x01Start(String(m.game_type ?? "501")),
  }));
  return singlesStats(matches);
}

/** Every team's result in every match of a Doubles or Shift Wars season: head to head, multi-team and combined. */
async function teamResults(kind: "doubles" | "shift_wars", seasonId: number): Promise<TeamResult[]> {
  const out: TeamResult[] = [];
  const add = (prefix: string, id: unknown, at: unknown, teamId: unknown, won: boolean, gameType: unknown) =>
    out.push({ matchId: `${prefix}${id}`, playedAt: iso(at), teamId: Number(teamId), won, gameType: String(gameType ?? "501") });
  const t = kind === "doubles" ? { m: sql`doubles_matches`, mm: sql`doubles_multi_matches`, mp: sql`doubles_multi_match_participants`, cm: sql`doubles_combined_matches`, cs: sql`doubles_combined_match_sides` }
    : { m: sql`shift_wars_matches`, mm: sql`shift_wars_multi_matches`, mp: sql`shift_wars_multi_match_participants`, cm: sql`shift_wars_combined_matches`, cs: sql`shift_wars_combined_match_sides` };
  for (const r of await rows<any>(sql`SELECT id, played_at, winner_team_id, loser_team_id, game_type FROM ${t.m} WHERE season_id = ${seasonId}`).catch(() => [])) {
    add("m", r.id, r.played_at, r.winner_team_id, true, r.game_type); add("m", r.id, r.played_at, r.loser_team_id, false, r.game_type);
  }
  for (const r of await rows<any>(sql`SELECT mm.id, mm.played_at, mm.game_type, p.team_id, p.is_winner FROM ${t.mm} mm JOIN ${t.mp} p ON p.match_id = mm.id WHERE mm.season_id = ${seasonId}`).catch(() => []))
    add("x", r.id, r.played_at, r.team_id, !!r.is_winner, r.game_type);
  for (const r of await rows<any>(sql`SELECT cm.id, cm.played_at, cm.game_type, cm.solo_team_id, cm.solo_won FROM ${t.cm} cm WHERE cm.season_id = ${seasonId}`).catch(() => [])) {
    add("c", r.id, r.played_at, r.solo_team_id, !!r.solo_won, r.game_type);
    for (const s of await rows<any>(sql`SELECT team_id FROM ${t.cs} WHERE match_id = ${r.id}`)) add("c", r.id, r.played_at, s.team_id, !r.solo_won, r.game_type);
  }
  return out;
}

/** Each player's results for their team, from the matches that record who threw (newer matches only). */
async function playerResults(kind: "doubles" | "shift_wars", seasonId: number): Promise<TeamResult[]> {
  const r = await rows<any>(sql`SELECT match_kind, match_id, player_id, won, played_at FROM team_match_players WHERE competition = ${kind} AND season_id = ${seasonId}`).catch(() => []);
  return r.map(x => ({ matchId: `${x.match_kind}${x.match_id}`, playedAt: iso(x.played_at), teamId: Number(x.player_id), won: !!x.won, gameType: kind }));
}

const monthsBetween = (start: string, end: string) => {
  const out: string[] = [];
  let [y, m] = start.slice(0, 7).split("-").map(Number);
  const [ey, em] = end.slice(0, 7).split("-").map(Number);
  while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; y++; } }
  return out.slice(-12);
};

export async function seasonStats(seasonId: number): Promise<SeasonStatsResponse | null> {
  const season = (await rows<SeasonRow>(sql`SELECT id, name, start_date::text, end_date::text, is_active, league_type FROM seasons WHERE id = ${seasonId}`))[0];
  if (!season) return null;
  const start = season.start_date, end = season.end_date ?? new Date().toISOString().slice(0, 10);
  const pick = async (lt: string) => (season.league_type === lt ? season : await overlapping(lt, start, end));
  const [sing, dbl, sw] = await Promise.all([pick("singles"), pick("doubles"), pick("shift_wars")]);

  // Each game on its own: one that can't be worked out is left out (and named in failed) rather than losing the lot.
  const failed: string[] = [];
  const safe = async <T,>(what: string, f: () => Promise<T>): Promise<T | null> => {
    try { return await f(); } catch (err) { failed.push(what); logger.error({ err, seasonId, what }, "Season stats: part failed"); return null; }
  };
  const singles = sing ? await safe("singles", async () => ({ seasonId: sing.id, ...(await singlesFor(sing.id)) })) : null;
  const doubles = dbl ? await safe("doubles", async () => ({ seasonId: dbl.id, teams: teamStats(await teamResults("doubles", dbl.id)), players: teamStats(await playerResults("doubles", dbl.id)) })) : null;
  const shiftWars = sw ? await safe("shift wars", async () => ({ seasonId: sw.id, teams: teamStats(await teamResults("shift_wars", sw.id)), players: teamStats(await playerResults("shift_wars", sw.id)) })) : null;

  // Showdown runs by calendar month; a season page shows the Showdowns in its dates (newest first).
  const showdowns: SeasonStatsResponse["showdowns"] = [];
  for (const month of monthsBetween(start, end).reverse()) {
    const sd = await safe(`showdown ${month}`, () => showdownMonthGames(month));
    if (!sd) continue;
    const st = await safe(`showdown ${month}`, async () => showdownStats(sd.games, sd.teamOf));
    if (st) showdowns.push({ ...st, month: sd.month, monthName: sd.monthName, status: sd.status, winner: sd.winner, captains: sd.captains });
  }

  const players: Record<number, string> = {};
  for (const p of await rows<any>(sql`SELECT id, name FROM players`)) players[Number(p.id)] = String(p.name);
  const doublesTeams: Record<number, string> = {}, shiftWarsTeams: Record<number, string> = {};
  if (dbl) for (const t of await rows<any>(sql`SELECT id, team_name, player1_id, player2_id, player3_id FROM doubles_teams WHERE season_id = ${dbl.id}`).catch(() => []))
    doublesTeams[Number(t.id)] = t.team_name || [t.player1_id, t.player2_id, t.player3_id].filter(Boolean).map((id: number) => (players[Number(id)] ?? "?").split(" ")[0]).join(" & ");
  for (const t of await rows<any>(sql`SELECT id, name FROM shift_wars_teams`).catch(() => [])) shiftWarsTeams[Number(t.id)] = String(t.name);

  return { season: { id: season.id, name: season.name, leagueType: season.league_type, isActive: season.is_active }, singles, doubles, shiftWars, showdowns,
    names: { players, doublesTeams, shiftWarsTeams }, failed };
}
