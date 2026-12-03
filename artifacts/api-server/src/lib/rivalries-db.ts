// Rivalries part 1, server side: every singles pairing with heat and level (rules in
// shared/darts-rules/rivalry-rules.ts), and each player's nemesis, bunny and arch rival.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { rivalryOf, levelName, type RivalryLevelId } from "../shared/darts-rules/rivalry-rules";
import { pairStory } from "../shared/darts-rules/rivalry-story";

export type RivalryRow = {
  aId: number; aName: string; bId: number; bName: string; aWins: number; bWins: number; meetings: number;
  heat: number; level: RivalryLevelId; levelName: string; streak: { id: number; name: string; length: number } | null; leadChanges: number;
  lastPlayed: string; lastMatchId: number; lastWinnerId: number; season: { aWins: number; bWins: number };
};

let cache: { at: number; rows: RivalryRow[] } | null = null;
export const clearRivalryCache = () => { cache = null; };

export async function allRivalries(): Promise<RivalryRow[]> {
  if (cache && Date.now() - cache.at < 3 * 60_000) return cache.rows;
  // Singles only: team games store the captains' ids, so they'd invent rivalries between captains.
  const ms = (await db.execute(sql`
    SELECT m.id, m.winner_id, m.loser_id, m.played_at, (s.is_active AND COALESCE(s.league_type, 'singles') = 'singles') this_season
    FROM matches m
    JOIN players a ON a.id = m.winner_id JOIN players b ON b.id = m.loser_id
    LEFT JOIN seasons s ON s.id = m.season_id
    WHERE m.game_type !~* '^(team_|multi_killer$|killer_[0-9]+player$)' AND COALESCE(a.is_active, true) AND COALESCE(b.is_active, true) AND a.status <> 'INACTIVE' AND b.status <> 'INACTIVE'
    ORDER BY m.played_at DESC`)).rows as any[];
  const names = new Map(((await db.execute(sql`SELECT id, name FROM players`)).rows as any[]).map(p => [Number(p.id), String(p.name)]));
  const pairs = new Map<string, { a: number; b: number; results: ("a" | "b")[]; last: any; season: { a: number; b: number } }>();
  for (const m of ms) {
    const w = Number(m.winner_id), l = Number(m.loser_id);
    const a = Math.min(w, l), b = Math.max(w, l), key = `${a}:${b}`;
    const p = pairs.get(key) ?? { a, b, results: [], last: m, season: { a: 0, b: 0 } };
    p.results.push(w === a ? "a" : "b");
    if (m.this_season) { if (w === a) p.season.a++; else p.season.b++; }
    pairs.set(key, p);
  }
  const now = Date.now();
  const rows: RivalryRow[] = [];
  for (const p of pairs.values()) {
    const aWins = p.results.filter(r => r === "a").length, bWins = p.results.length - aWins;
    const r = rivalryOf({ aWins, bWins, results: p.results, daysSinceLast: (now - new Date(p.last.played_at).getTime()) / 86400000 });
    if (!r) continue;
    const sid = r.streak ? (r.streak.who === "a" ? p.a : p.b) : null;
    rows.push({ aId: p.a, aName: names.get(p.a) ?? "?", bId: p.b, bName: names.get(p.b) ?? "?", aWins, bWins, meetings: aWins + bWins,
      heat: r.heat, level: r.level, levelName: levelName(r.level), leadChanges: r.leadChanges,
      streak: sid != null && r.streak ? { id: sid, name: names.get(sid) ?? "?", length: r.streak.length } : null,
      lastPlayed: new Date(p.last.played_at).toISOString(), lastMatchId: Number(p.last.id), lastWinnerId: Number(p.last.winner_id),
      season: { aWins: p.season.a, bWins: p.season.b } });
  }
  rows.sort((x, y) => y.heat - x.heat || y.meetings - x.meetings);
  cache = { at: Date.now(), rows };
  return rows;
}

/** A player's nemesis (most losses, losing record), bunny (most wins, winning record) and arch rival (hottest). */
export async function rivalsOf(pid: number) {
  const mine = (await allRivalries()).filter(r => r.aId === pid || r.bId === pid).map(r => {
    const meA = r.aId === pid;
    return { opponentId: meA ? r.bId : r.aId, opponent: meA ? r.bName : r.aName, wins: meA ? r.aWins : r.bWins, losses: meA ? r.bWins : r.aWins,
      heat: r.heat, level: r.level, levelName: r.levelName, meetings: r.meetings, streak: r.streak };
  });
  // 3-loss minimum, as the profile nemesis badge always had, so one unlucky night doesn't crown one.
  // Nemesis and bunny need a clearly one-sided record (1.5 to 1), so a close rivalry like 8–7 doesn't count.
  const nemesis = [...mine].filter(x => x.losses >= 3 && x.losses >= x.wins * 1.5).sort((a, b) => b.losses - a.losses || (b.losses - b.wins) - (a.losses - a.wins))[0] ?? null;
  const bunny = [...mine].filter(x => x.wins >= 3 && x.wins >= x.losses * 1.5).sort((a, b) => b.wins - a.wins || (b.wins - b.losses) - (a.wins - a.losses))[0] ?? null;
  const arch = [...mine].filter(x => x.level !== "sparring").sort((a, b) => b.heat - a.heat)[0] ?? null;
  return { nemesis, bunny, arch, all: mine.sort((a, b) => b.heat - a.heat) };
}

/** Rivalries part 3: everything the head-to-head page shows about one pairing. */
export async function pairDetail(a: number, b: number) {
  const ms = (await db.execute(sql`SELECT id, played_at, winner_id, loser_id, winner_darts, stake, elo_change, COALESCE(was_upset_win, false) upset, game_type
    FROM matches WHERE game_type !~* '^(team_|multi_killer$|killer_[0-9]+player$)' AND ((winner_id = ${a} AND loser_id = ${b}) OR (winner_id = ${b} AND loser_id = ${a}))`)).rows as any[];
  const meetings = ms.map(m => ({ id: Number(m.id), playedAt: new Date(m.played_at).toISOString(), winnerId: Number(m.winner_id), loserId: Number(m.loser_id),
    winnerDarts: m.winner_darts == null ? null : Number(m.winner_darts), stake: Number(m.stake ?? 0), upset: !!m.upset, eloChange: Number(m.elo_change ?? 0), gameType: String(m.game_type) }));
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const row = (await allRivalries()).find(r => r.aId === lo && r.bId === hi) ?? null;
  const names = new Map(((await db.execute(sql`SELECT id, name FROM players WHERE id IN (${a}, ${b})`)).rows as any[]).map(p => [Number(p.id), String(p.name)]));
  // Season series history between them (any season, either side declared).
  let series: any[] = [];
  try {
    series = (await db.execute(sql`SELECT rs.id, rs.status, rs.winner_id, rs.challenger_id, rs.challenger_wins, rs.rival_wins, rs.settled_at, s.name season
      FROM rival_series rs LEFT JOIN seasons s ON s.id = rs.season_id
      WHERE rs.status IN ('active', 'won', 'drawn') AND ((rs.challenger_id = ${a} AND rs.rival_id = ${b}) OR (rs.challenger_id = ${b} AND rs.rival_id = ${a}))
      ORDER BY rs.created_at DESC`)).rows as any[];
  } catch { /* table not created yet */ }
  return {
    a: { id: a, name: names.get(a) ?? "?" }, b: { id: b, name: names.get(b) ?? "?" },
    rivalry: row ? { heat: row.heat, level: row.level, levelName: row.levelName, leadChanges: row.leadChanges } : null,
    story: pairStory(meetings, a, b),
    series: series.map(s => ({ id: Number(s.id), status: String(s.status), season: s.season ?? null, winnerId: s.winner_id == null ? null : Number(s.winner_id),
      score: Number(s.challenger_id) === a ? [Number(s.challenger_wins ?? 0), Number(s.rival_wins ?? 0)] : [Number(s.rival_wins ?? 0), Number(s.challenger_wins ?? 0)] })),
  };
}
