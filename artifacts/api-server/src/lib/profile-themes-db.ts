// Profile 2.0 part 4: Season Wrapped data and profile themes (rules in shared/darts-rules/profile-themes.ts).
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { playerCards } from "./player-card-db";
import { personalBests } from "./profile-extras-db";
import { masteryFor } from "./card-mastery-db";
import { seasonWrapped, type WrappedMatch } from "./season-wrapped";
import { PROFILE_THEMES, unlockedThemes, type ThemeId } from "../shared/darts-rules/profile-themes";

async function rows(q: ReturnType<typeof sql>): Promise<any[]> { return (await db.execute(q)).rows as any[]; }

let ready: Promise<unknown> | null = null;
const ensure = () => (ready ??= db.execute(sql`CREATE TABLE IF NOT EXISTS player_profile_theme (player_id INTEGER PRIMARY KEY, theme_id TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`).catch(e => { ready = null; throw e; }));

async function champion(pid: number): Promise<boolean> {
  if ((await rows(sql`SELECT 1 FROM season_standings WHERE player_id = ${pid} AND is_champion = true LIMIT 1`)).length) return true;
  try {
    if ((await rows(sql`SELECT 1 FROM shift_wars_season_history h JOIN players p ON p.shift_wars_team_id = h.team_id WHERE p.id = ${pid} AND h.is_champion = true LIMIT 1`)).length) return true;
  } catch { /* no shift wars yet */ }
  try {
    return (await rows(sql`SELECT 1 FROM (SELECT t.player1_id p1, t.player2_id p2, t.player3_id p3,
        ROW_NUMBER() OVER (PARTITION BY t.season_id ORDER BY t.points DESC, t.wins DESC, t.id) rnk
      FROM doubles_teams t JOIN seasons s ON s.id = t.season_id WHERE s.is_active = false AND (t.wins + t.losses) > 0) x
      WHERE rnk = 1 AND ${pid} IN (p1, p2, COALESCE(p3, -1)) LIMIT 1`)).length > 0;
  } catch { return false; }
}

export async function themesFor(pid: number) {
  await ensure();
  const safe = <T,>(p: Promise<T>, d: T) => p.catch(() => d);
  const [cards, champ, p, bosses, owned, eq, games, practice, pbs, series, grudges, mastery] = await Promise.all([
    playerCards(pid), champion(pid),
    rows(sql`SELECT longest_win_streak FROM players WHERE id = ${pid}`),
    rows(sql`SELECT COUNT(*)::int n FROM boss_battle_progress WHERE player_id = ${pid}`).catch(() => [{ n: 0 }]),
    rows(sql`SELECT cosmetic_id FROM player_cosmetics WHERE player_id = ${pid}`),
    rows(sql`SELECT theme_id FROM player_profile_theme WHERE player_id = ${pid}`),
    rows(sql`SELECT COUNT(*)::int n, COALESCE(SUM(CASE WHEN winner_id = ${pid} THEN COALESCE(winner_180s, 0) ELSE COALESCE(loser_180s, 0) END), 0)::int t
      FROM matches WHERE (winner_id = ${pid} OR loser_id = ${pid}) AND game_type !~* '^team_'`),
    safe(rows(sql`SELECT COUNT(*)::int n FROM practice_sessions WHERE player1_id = ${pid} OR player2_id = ${pid}`), [{ n: 0 }]),
    safe(personalBests(pid), []),
    safe(rows(sql`SELECT COUNT(*)::int n FROM rival_series WHERE status = 'won' AND winner_id = ${pid}`), [{ n: 0 }]),
    safe(rows(sql`SELECT COUNT(*)::int n FROM grudge_matches WHERE status = 'confirmed' AND winner_id = ${pid}`), [{ n: 0 }]),
    safe(masteryFor(pid), null),
  ]);
  const best = Math.max(0, ...(cards?.cards ?? []).map(c => ("overall" in c && typeof c.overall === "number" ? c.overall : 0)));
  const peaks = mastery ? Object.values(mastery.peaks).filter((x): x is { overall: number; band: any } => !!x).map(x => x.overall) : [];
  const unlocked = unlockedThemes({ bestCardOverall: best, champion: champ, longestWinStreak: Number(p[0]?.longest_win_streak ?? 0),
    bossesBeaten: Number(bosses[0]?.n ?? 0), ownedCosmetics: owned.map(o => String(o.cosmetic_id)),
    leagueGames: Number(games[0]?.n ?? 0), league180s: Number(games[0]?.t ?? 0), practiceGames: Number(practice[0]?.n ?? 0),
    bestCheckout: Number(pbs.find(b => b.key === "checkout")?.value ?? 0), seriesWon: Number(series[0]?.n ?? 0), grudgeWins: Number(grudges[0]?.n ?? 0),
    cardPeaks: peaks });
  const chosen = String(eq[0]?.theme_id ?? "match-night") as ThemeId;
  // A theme you no longer qualify for (e.g. your card dropped below Elite) falls back quietly.
  return { equipped: unlocked.includes(chosen) ? chosen : "match-night", themes: PROFILE_THEMES.map(t => ({ ...t, unlocked: unlocked.includes(t.id) })) };
}

export async function setTheme(pid: number, id: string) {
  const t = await themesFor(pid);
  if (!t.themes.some(x => x.id === id && x.unlocked)) return { error: "You haven't unlocked that theme yet" };
  await db.execute(sql`INSERT INTO player_profile_theme (player_id, theme_id) VALUES (${pid}, ${id})
    ON CONFLICT (player_id) DO UPDATE SET theme_id = EXCLUDED.theme_id, updated_at = NOW()`);
  return { equipped: id };
}

/** Season Wrapped for one season, plus the list of seasons they played in. */
export async function wrappedFor(pid: number, seasonId: number | null) {
  const seasons = await rows(sql`SELECT s.id, s.name, s.is_active, s.league_type, s.start_date, s.end_date, COUNT(m.id)::int n
    FROM seasons s JOIN matches m ON m.season_id = s.id AND (m.winner_id = ${pid} OR m.loser_id = ${pid})
    GROUP BY s.id ORDER BY s.start_date DESC, s.id DESC`);
  if (!seasons.length) return { seasons: [], wrapped: null };
  const s = seasons.find(x => Number(x.id) === seasonId) ?? seasons[0];
  const ms = await rows(sql`SELECT id, winner_id, loser_id, winner_name, loser_name, game_type, played_at, elo_change, stake, winner_180s, loser_180s, winner_darts, was_upset_win
    FROM matches WHERE season_id = ${s.id} AND (winner_id = ${pid} OR loser_id = ${pid}) ORDER BY played_at ASC`);
  const list: WrappedMatch[] = ms.map(m => ({ id: Number(m.id), winnerId: Number(m.winner_id), loserId: Number(m.loser_id), winnerName: String(m.winner_name), loserName: String(m.loser_name),
    gameType: String(m.game_type), playedAt: m.played_at, eloChange: Number(m.elo_change ?? 0), stake: Number(m.stake ?? 0), winner180s: m.winner_180s, loser180s: m.loser_180s,
    winnerDarts: m.winner_darts, wasUpsetWin: !!m.was_upset_win }));
  const w = seasonWrapped(pid, list);
  // Final (or current) league position: the frozen standings once a season closes, else the live table.
  let position: number | null = null, champion = false;
  const st = (await rows(sql`SELECT position, is_champion FROM season_standings WHERE season_id = ${s.id} AND player_id = ${pid}`))[0];
  if (st) { position = Number(st.position); champion = !!st.is_champion; }
  else if (s.is_active && (s.league_type ?? "singles") === "singles") {
    const t = await rows(sql`SELECT id FROM players WHERE COALESCE(is_active, true) AND status <> 'INACTIVE' ORDER BY points DESC, id`);
    const i = t.findIndex(x => Number(x.id) === pid); position = i >= 0 ? i + 1 : null;
  }
  const name = String((await rows(sql`SELECT name FROM players WHERE id = ${pid}`))[0]?.name ?? "");
  return {
    seasons: seasons.map(x => ({ id: Number(x.id), name: String(x.name), active: !!x.is_active, type: String(x.league_type ?? "singles"), games: Number(x.n) })),
    wrapped: w ? { ...w, playerName: name, seasonId: Number(s.id), seasonName: String(s.name), seasonType: String(s.league_type ?? "singles"), active: !!s.is_active, position, champion } : null,
  };
}
