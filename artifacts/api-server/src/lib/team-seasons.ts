import { sql } from "drizzle-orm";

/**
 * Doubles and Shift Wars seasons for the Seasons page (Graeme, 30 Dec 2026: it only showed Singles). Both leagues have run
 * their own monthly seasons since add_season_league_type.ts; this reads one back in full: the table as it finished (or stands),
 * and every match, whichever of the three kinds it was (one against one, a combined side, or three-plus teams).
 */
export type TeamLeague = "doubles" | "shift_wars";
type Db = { execute: (q: any) => Promise<any> };
const rowsOf = (r: any) => (r.rows ?? r) as any[];

export type TeamRow = {
  position: number; id: number; name: string; points: number; wins: number; losses: number;
  /** Doubles only: the pair's own rating, and whether they went out. */
  elo: number | null; out: boolean; champion: boolean;
  players: { id: number; name: string }[];
};
export type TeamSide = { teamId: number; name: string; /** Who threw, when it was noted. */ players: string[]; points: number | null };
export type TeamMatch = { id: string; playedAt: string; gameType: string; stake: number; winners: TeamSide[]; losers: TeamSide[] };

/** In the order they finished: anyone knocked out goes below those still in. Shift Wars has no rating, so ties go by name. */
export function orderTeams(teams: Omit<TeamRow, "position">[]): TeamRow[] {
  return [...teams].sort((a, b) => Number(a.out) - Number(b.out) || b.points - a.points || (b.elo ?? 0) - (a.elo ?? 0) || a.name.localeCompare(b.name))
    .map((t, i) => ({ position: i + 1, ...t }));
}

export type RawSide = { kind: string; match_id: number; played_at: string | Date; game_type: string; stake: number; team_id: number; team_name: string; won: boolean; points: number | null };
export type RawPick = { match_kind: string; match_id: number; team_id: number; name: string };
/** One row per team per match, put back together as matches, newest first. */
export function buildMatches(sides: RawSide[], picks: RawPick[]): TeamMatch[] {
  const who = new Map<string, string[]>();
  for (const p of picks) { const k = `${p.match_kind}-${p.match_id}-${p.team_id}`; who.set(k, [...(who.get(k) ?? []), p.name]); }
  const all = new Map<string, TeamMatch>();
  for (const s of sides) {
    const id = `${s.kind}-${s.match_id}`;
    let m = all.get(id);
    if (!m) all.set(id, m = { id, playedAt: new Date(s.played_at).toISOString(), gameType: s.game_type, stake: Number(s.stake), winners: [], losers: [] });
    (s.won ? m.winners : m.losers).push({ teamId: Number(s.team_id), name: s.team_name, players: who.get(`${id}-${s.team_id}`) ?? [], points: s.points == null ? null : Number(s.points) });
  }
  return [...all.values()].sort((a, b) => b.playedAt.localeCompare(a.playedAt) || b.id.localeCompare(a.id));
}

/** How many matches each of a league's seasons had. The seasons table only keeps count for Singles. */
export async function teamSeasonCounts(db: Db, league: TeamLeague): Promise<Map<number, number>> {
  const q = league === "doubles"
    ? sql`SELECT season_id, COUNT(*)::int AS n FROM (SELECT season_id FROM doubles_matches UNION ALL SELECT season_id FROM doubles_combined_matches UNION ALL SELECT season_id FROM doubles_multi_matches) m WHERE season_id IS NOT NULL GROUP BY season_id`
    : sql`SELECT season_id, COUNT(*)::int AS n FROM (SELECT season_id FROM shift_wars_matches UNION ALL SELECT season_id FROM shift_wars_combined_matches UNION ALL SELECT season_id FROM shift_wars_multi_matches) m WHERE season_id IS NOT NULL GROUP BY season_id`;
  return new Map(rowsOf(await db.execute(q)).map(r => [Number(r.season_id), Number(r.n)]));
}

async function doublesTeams(db: Db, seasonId: number, championName: string | null): Promise<TeamRow[]> {
  const rows = rowsOf(await db.execute(sql`
    SELECT dt.*, p1.name AS n1, p2.name AS n2, p3.name AS n3 FROM doubles_teams dt
    LEFT JOIN players p1 ON p1.id = dt.player1_id LEFT JOIN players p2 ON p2.id = dt.player2_id LEFT JOIN players p3 ON p3.id = dt.player3_id
    WHERE dt.season_id = ${seasonId}`));
  return orderTeams(rows.map(t => ({
    id: Number(t.id), name: t.team_name, points: Number(t.points), wins: Number(t.wins), losses: Number(t.losses), elo: Number(t.elo), out: !!t.is_eliminated,
    champion: championName != null && t.team_name === championName,
    players: [[t.player1_id, t.n1], [t.player2_id, t.n2], [t.player3_id, t.n3]].filter(([id, n]) => id && n).map(([id, name]) => ({ id: Number(id), name: String(name) })),
  })));
}

async function shiftWarsTeams(db: Db, seasonId: number, live: boolean): Promise<TeamRow[]> {
  // While it's running the table is the teams themselves, and it's copied to the history when the month closes.
  const rows = rowsOf(await db.execute(live
    ? sql`SELECT id AS team_id, name AS team_name, points, wins, losses, false AS is_champion FROM shift_wars_teams`
    : sql`SELECT team_id, team_name, points, wins, losses, is_champion FROM shift_wars_season_history WHERE season_id = ${seasonId}`));
  // Who's in each team now for a live season. People move department, so a finished one lists whoever threw for them that month.
  const people = rowsOf(await db.execute(live
    ? sql`SELECT shift_wars_team_id AS team_id, id, name FROM players WHERE shift_wars_team_id IS NOT NULL AND is_active ORDER BY name`
    : sql`SELECT DISTINCT tmp.team_id, p.id, p.name FROM team_match_players tmp JOIN players p ON p.id = tmp.player_id WHERE tmp.competition = 'shift_wars' AND tmp.season_id = ${seasonId} ORDER BY p.name`));
  return orderTeams(rows.map(t => ({
    id: Number(t.team_id), name: t.team_name, points: Number(t.points), wins: Number(t.wins), losses: Number(t.losses), elo: null, out: false, champion: !!t.is_champion,
    players: people.filter(p => Number(p.team_id) === Number(t.team_id)).map(p => ({ id: Number(p.id), name: p.name })),
  })));
}

async function matchesOf(db: Db, league: TeamLeague, seasonId: number): Promise<TeamMatch[]> {
  const d = league === "doubles";
  const sides = rowsOf(await db.execute(d ? sql`
    SELECT x.*, t.team_name FROM (
      SELECT 'match' AS kind, m.id AS match_id, m.played_at, m.game_type, m.stake, v.team_id, v.won, NULL::int AS points FROM doubles_matches m
        CROSS JOIN LATERAL (VALUES (m.winner_team_id, true), (m.loser_team_id, false)) v(team_id, won) WHERE m.season_id = ${seasonId}
      UNION ALL SELECT 'combined', m.id, m.played_at, m.game_type, m.stake, m.solo_team_id, m.solo_won, m.solo_points_delta FROM doubles_combined_matches m WHERE m.season_id = ${seasonId}
      UNION ALL SELECT 'combined', m.id, m.played_at, m.game_type, m.stake, s.team_id, NOT m.solo_won, s.points_delta FROM doubles_combined_matches m JOIN doubles_combined_match_sides s ON s.match_id = m.id WHERE m.season_id = ${seasonId}
      UNION ALL SELECT 'multi', m.id, m.played_at, m.game_type, m.stake, p.team_id, p.is_winner, p.points_delta FROM doubles_multi_matches m JOIN doubles_multi_match_participants p ON p.match_id = m.id WHERE m.season_id = ${seasonId}
    ) x JOIN doubles_teams t ON t.id = x.team_id` : sql`
    SELECT x.*, COALESCE(h.team_name, t.name) AS team_name FROM (
      SELECT 'match' AS kind, m.id AS match_id, m.played_at, m.game_type, m.stake, v.team_id, v.won, NULL::int AS points FROM shift_wars_matches m
        CROSS JOIN LATERAL (VALUES (m.winner_team_id, true), (m.loser_team_id, false)) v(team_id, won) WHERE m.season_id = ${seasonId}
      UNION ALL SELECT 'combined', m.id, m.played_at, m.game_type, m.stake, m.solo_team_id, m.solo_won, m.solo_points_delta FROM shift_wars_combined_matches m WHERE m.season_id = ${seasonId}
      UNION ALL SELECT 'combined', m.id, m.played_at, m.game_type, m.stake, s.team_id, NOT m.solo_won, s.points_delta FROM shift_wars_combined_matches m JOIN shift_wars_combined_match_sides s ON s.match_id = m.id WHERE m.season_id = ${seasonId}
      UNION ALL SELECT 'multi', m.id, m.played_at, m.game_type, m.stake, p.team_id, p.is_winner, p.points_delta FROM shift_wars_multi_matches m JOIN shift_wars_multi_match_participants p ON p.match_id = m.id WHERE m.season_id = ${seasonId}
    ) x JOIN shift_wars_teams t ON t.id = x.team_id LEFT JOIN shift_wars_season_history h ON h.season_id = ${seasonId} AND h.team_id = t.id`));
  const picks = rowsOf(await db.execute(sql`
    SELECT tmp.match_kind, tmp.match_id, tmp.team_id, p.name FROM team_match_players tmp JOIN players p ON p.id = tmp.player_id
    WHERE tmp.competition = ${league} AND tmp.season_id = ${seasonId} ORDER BY p.name`).catch(() => ({ rows: [] })));
  return buildMatches(sides, picks);
}

export async function teamSeason(db: Db, season: { id: number; leagueType: string; isActive: boolean; championName: string | null }) {
  const league = season.leagueType as TeamLeague;
  const [teams, matches] = await Promise.all([
    league === "doubles" ? doublesTeams(db, season.id, season.isActive ? null : season.championName) : shiftWarsTeams(db, season.id, season.isActive),
    matchesOf(db, league, season.id),
  ]);
  return { teams, matches };
}
