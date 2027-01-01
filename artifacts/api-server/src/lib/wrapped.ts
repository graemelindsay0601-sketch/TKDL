/**
 * TKDL Wrapped (Graeme, 22 Dec 2026): the league's year in review, worked out from what was actually
 * recorded. Nothing here is estimated except the two fun lines the page labels "about" (distance and
 * time at the oche). Singles numbers use singles matches only: team results (2v2, Doubles events,
 * Shift Wars, free-for-alls) keep two "captains" on the match row with the real line-up in
 * match_participants, so any match with a line-up is left out of the singles figures.
 */
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { loadAreas } from "./achievements-v2/report.ts";
import { playerOfYear } from "./player-of-year.ts";
import { wrappedMore } from "./wrapped-more.ts";

type Row = Record<string, unknown>;
const rows = async <T = Row>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];
const n = (v: unknown) => Number(v ?? 0) || 0;
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type M = { id: number; w: number; l: number; wn: string; ln: string; at: Date; gt: string | null; wd: number | null; w180: number; l180: number;
  wca: number; wch: number; lca: number; lch: number; upset: boolean; elo: number };

/** Singles matches of the year, oldest first. */
async function singles(year: number): Promise<M[]> {
  const r = await rows(sql`SELECT m.id, m.winner_id, m.loser_id, m.winner_name, m.loser_name, m.played_at, m.game_type, m.winner_darts,
      COALESCE(m.winner_180s,0) w180, COALESCE(m.loser_180s,0) l180, COALESCE(m.winner_checkout_attempts,0) wca, COALESCE(m.winner_checkout_hits,0) wch,
      COALESCE(m.loser_checkout_attempts,0) lca, COALESCE(m.loser_checkout_hits,0) lch, COALESCE(m.was_upset_win,false) upset, COALESCE(m.elo_change,0) elo
    FROM matches m
    WHERE m.played_at >= make_date(${year}, 1, 1) AND m.played_at < make_date(${year + 1}, 1, 1)
      AND m.winner_id IS NOT NULL AND m.loser_id IS NOT NULL AND m.winner_id <> m.loser_id
      AND NOT EXISTS (SELECT 1 FROM match_participants mp WHERE mp.match_id = m.id)
    ORDER BY m.played_at, m.id`);
  return r.map(x => ({ id: n(x.id), w: n(x.winner_id), l: n(x.loser_id), wn: String(x.winner_name ?? ""), ln: String(x.loser_name ?? ""),
    at: new Date(String(x.played_at)), gt: (x.game_type as string) ?? null, wd: x.winner_darts == null ? null : n(x.winner_darts),
    w180: n(x.w180), l180: n(x.l180), wca: n(x.wca), wch: n(x.wch), lca: n(x.lca), lch: n(x.lch), upset: !!x.upset, elo: n(x.elo) }));
}

async function playerNames(): Promise<Map<number, string>> {
  return new Map((await rows<{ id: number; name: string }>(sql`SELECT id, name FROM players`)).map(p => [n(p.id), p.name]));
}

const tableExists = async (t: string) => !!(await rows<{ r: string | null }>(sql`SELECT to_regclass(${`public.${t}`}) r`))[0]?.r;
const yr = (year: number, col: string) => sql.raw(`${col} >= make_date(${year},1,1) AND ${col} < make_date(${year + 1},1,1)`);

/** Longest run of consecutive wins for each player. */
function streaks(ms: M[]) {
  const cur = new Map<number, number>(); const best = new Map<number, { len: number; end: Date }>();
  for (const m of ms) {
    const c = (cur.get(m.w) ?? 0) + 1; cur.set(m.w, c);
    if (c > (best.get(m.w)?.len ?? 0)) best.set(m.w, { len: c, end: m.at });
    cur.set(m.l, 0);
  }
  return best;
}

export async function buildWrapped(year: number) {
  const [ms, names] = await Promise.all([singles(year), playerNames()]);
  const nameOf = (id: number) => names.get(id) ?? "?";

  // ── The year in numbers ──
  const practice = (await rows(sql`SELECT count(*) c, COALESCE(sum(GREATEST(COALESCE(p1_darts,0) + COALESCE(p2_darts,0), COALESCE(darts_thrown,0))), 0) d FROM practice_sessions WHERE ${yr(year, "created_at")}`))[0] ?? {};
  const matchDarts = (await rows(sql`SELECT COALESCE(sum(COALESCE(winner_darts,0) + COALESCE(loser_darts,0)), 0) d FROM matches WHERE ${yr(year, "played_at")}`))[0] ?? {};
  const shadowDarts = (await tableExists("shadow_game_darts"))
    ? n((await rows(sql`SELECT COALESCE(sum(darts),0) d FROM shadow_game_darts WHERE ${yr(year, "created_at")} AND source <> 'team'`))[0]?.d) : 0;
  const doubles = n((await rows(sql`SELECT count(*) c FROM doubles_matches WHERE ${yr(year, "played_at")}`))[0]?.c);
  const shiftWars = n((await rows(sql`SELECT count(*) c FROM shift_wars_matches WHERE ${yr(year, "played_at")}`))[0]?.c);
  const teamGames = n((await rows(sql`SELECT count(DISTINCT m.id) c FROM matches m JOIN match_participants mp ON mp.match_id = m.id WHERE ${yr(year, "m.played_at")}`))[0]?.c);
  const tournaments = (await tableExists("tournaments"))
    ? n((await rows(sql`SELECT count(*) c FROM tournaments WHERE ${yr(year, "COALESCE(starts_at, created_at)")} AND lifecycle NOT IN ('draft', 'cancelled')`).catch(() => [{ c: 0 }]))[0]?.c) : 0;
  const achievements = n((await rows(sql`SELECT count(*) c FROM player_achievements WHERE ${yr(year, "unlocked_at")}`).catch(() => [{ c: 0 }]))[0]?.c);
  const s180 = ms.reduce((a, m) => a + m.w180 + m.l180, 0);
  // Darts: league match darts (singles and team results), Practice, and the scorer games kept for Shadow
  // (tournaments, online, Career and the rest). Team-game Shadow rows are already in the match darts.
  const darts = n(matchDarts.d) + n(practice.d) + shadowDarts;
  const byDay = new Map<string, number>();
  for (const m of ms) { const k = m.at.toISOString().slice(0, 10); byDay.set(k, (byDay.get(k) ?? 0) + 1); }
  const busiest = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
  const players = new Set(ms.flatMap(m => [m.w, m.l])).size;

  // ── Monthly champions (singles league) ──
  const seasons = await rows(sql`SELECT id, start_date, champion_id, champion_name, is_active FROM seasons
    WHERE COALESCE(league_type, 'singles') = 'singles' AND start_date >= make_date(${year},1,1) AND start_date < make_date(${year + 1},1,1) ORDER BY start_date`);
  // Who's out in front in a month that's still going. Nobody when it's level.
  const lead = seasons.some(s => s.is_active) ? await rows(sql`SELECT name, points FROM players WHERE is_active AND COALESCE(season_wins,0) + COALESCE(season_losses,0) > 0 ORDER BY points DESC LIMIT 2`) : [];
  const leader = lead[0] && n(lead[0].points) > n(lead[1]?.points) ? String(lead[0].name) : null;
  const champions = MONTHS.map((m, i) => {
    const s = seasons.find(x => new Date(String(x.start_date)).getMonth() === i);
    if (!s) return { month: m, name: null as string | null, live: false, leader: null as string | null };
    const name = (s.champion_id ? nameOf(n(s.champion_id)) : null) ?? (s.champion_name as string | null);
    return { month: m, name: s.is_active ? null : name, live: !!s.is_active, leader: s.is_active ? leader : null };
  });
  const titleCount = new Map<string, number>();
  for (const c of champions) if (c.name) titleCount.set(c.name, (titleCount.get(c.name) ?? 0) + 1);
  const topTitles = [...titleCount.entries()].sort((a, b) => b[1] - a[1]);
  // Closest finished month: smallest points gap between first and second.
  let closest: { month: string; name: string; by: number } | null = null;
  for (const s of seasons.filter(x => !x.is_active)) {
    const top = await rows(sql`SELECT player_id, points FROM season_standings WHERE season_id = ${n(s.id)} ORDER BY position NULLS LAST, points DESC LIMIT 2`);
    if (top.length < 2) continue;
    const by = n(top[0].points) - n(top[1].points);
    if (by >= 0 && (!closest || by < closest.by)) closest = { month: MONTH_NAMES[new Date(String(s.start_date)).getMonth()], name: nameOf(n(top[0].player_id)), by };
  }

  // ── Moments ──
  const moments: { kind: string; value: string; who: string; text: string; label: string; date: string; matchId?: number }[] = [];
  const day = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()].charAt(0)}${MONTHS[d.getMonth()].slice(1).toLowerCase()}`;
  const most180 = ms.map(m => ({ m, side: m.w180 >= m.l180 ? "w" : "l", c: Math.max(m.w180, m.l180) })).sort((a, b) => b.c - a.c)[0];
  if (most180 && most180.c >= 2) {
    const who = most180.side === "w" ? most180.m.wn : most180.m.ln, opp = most180.side === "w" ? most180.m.ln : most180.m.wn;
    moments.push({ kind: "180s", value: `${most180.c}×`, who, text: `hit ${most180.c} 180s in one match against ${opp}.`, label: "Most 180s in a match", date: day(most180.m.at), matchId: most180.m.id });
  }
  const st = [...streaks(ms).entries()].sort((a, b) => b[1].len - a[1].len)[0];
  if (st && st[1].len >= 3) moments.push({ kind: "streak", value: String(st[1].len), who: nameOf(st[0]), text: `won ${st[1].len} in a row.`, label: "Longest win streak", date: `Ended ${day(st[1].end)}` });
  const quick = ms.filter(m => m.gt === "501" && m.wd != null && m.wd >= 9).sort((a, b) => (a.wd ?? 99) - (b.wd ?? 99))[0];
  if (quick) moments.push({ kind: "quick", value: String(quick.wd), who: quick.wn, text: `beat ${quick.ln} at 501 in ${quick.wd} darts.`, label: "Fewest darts to win a 501", date: day(quick.at), matchId: quick.id });
  const upset = ms.filter(m => m.upset).sort((a, b) => Math.abs(b.elo) - Math.abs(a.elo))[0];
  if (upset) moments.push({ kind: "upset", value: "!", who: upset.wn, text: `beat ${upset.ln}, the biggest upset of the year.`, label: "Biggest upset", date: day(upset.at), matchId: upset.id });

  // ── Rivalry of the year ──
  const pairs = new Map<string, { a: number; b: number; wa: number; wb: number; s180: number; last: number[] }>();
  for (const m of ms) {
    const [a, b] = m.w < m.l ? [m.w, m.l] : [m.l, m.w];
    const k = `${a}-${b}`; const p = pairs.get(k) ?? { a, b, wa: 0, wb: 0, s180: 0, last: [] };
    if (m.w === a) p.wa++; else p.wb++;
    p.s180 += m.w180 + m.l180; p.last.push(m.w); pairs.set(k, p);
  }
  const rp = [...pairs.values()].sort((x, y) => (y.wa + y.wb) - (x.wa + x.wb) || Math.abs(x.wa - x.wb) - Math.abs(y.wa - y.wb))[0];
  let rivalry = null;
  if (rp && rp.wa + rp.wb >= 3) {
    const lead = rp.wa >= rp.wb ? [rp.a, rp.wa, rp.b, rp.wb] : [rp.b, rp.wb, rp.a, rp.wa];
    let run = 0; const lastW = rp.last[rp.last.length - 1]; for (let i = rp.last.length - 1; i >= 0 && rp.last[i] === lastW; i--) run++;
    rivalry = { a: nameOf(lead[0]), aWins: lead[1], b: nameOf(lead[2]), bWins: lead[3], meetings: rp.wa + rp.wb, s180: rp.s180, lastRun: { name: nameOf(lastW), run } };
  }

  // ── Awards ──
  type P = { id: number; played: number; won: number; s180: number; ca: number; ch: number; h1: [number, number]; h2: [number, number] };
  const per = new Map<number, P>();
  const get = (id: number) => { let p = per.get(id); if (!p) { p = { id, played: 0, won: 0, s180: 0, ca: 0, ch: 0, h1: [0, 0], h2: [0, 0] }; per.set(id, p); } return p; };
  for (const m of ms) {
    const w = get(m.w), l = get(m.l), half = m.at.getMonth() < 6 ? "h1" : "h2";
    w.played++; l.played++; w.won++; w.s180 += m.w180; l.s180 += m.l180;
    w.ca += m.wca; w.ch += m.wch; l.ca += m.lca; l.ch += m.lch;
    w[half][0]++; w[half][1]++; l[half][1]++;
  }
  const ps = [...per.values()];
  const awards: { key: string; label: string; name: string; detail: string; why?: string | null }[] = [];
  // Season points over the year's finished months, as each month's final table kept them.
  const points = new Map((await rows(sql`SELECT st.player_id, sum(st.points) pts FROM season_standings st JOIN seasons s ON s.id = st.season_id
    WHERE COALESCE(s.league_type, 'singles') = 'singles' AND NOT COALESCE(s.is_active, false) AND s.start_date >= make_date(${year},1,1) AND s.start_date < make_date(${year + 1},1,1)
    GROUP BY st.player_id`)).map(r => [n(r.player_id), n(r.pts)]));
  const inYear = [...new Set([...names].filter(([id, name]) => per.has(id) || titleCount.has(name)).map(([id]) => id))];
  const poty = playerOfYear(inYear.map(id => ({ name: nameOf(id), titles: titleCount.get(nameOf(id)) ?? 0, points: points.get(id) ?? 0, won: per.get(id)?.won ?? 0, played: per.get(id)?.played ?? 0 })));
  if (poty) awards.push({ key: "poty", label: "Player of the year", ...poty });
  const imp = ps.filter(p => p.h1[1] >= 8 && p.h2[1] >= 8).map(p => ({ p, a: p.h1[0] / p.h1[1], b: p.h2[0] / p.h2[1] })).sort((x, y) => (y.b - y.a) - (x.b - x.a))[0];
  if (imp && imp.b > imp.a) awards.push({ key: "improved", label: "Most improved", name: nameOf(imp.p.id), detail: `Win rate ${Math.round(imp.a * 100)}% → ${Math.round(imp.b * 100)}%` });
  const mx = [...ps].sort((a, b) => b.s180 - a.s180)[0];
  if (mx && mx.s180 > 0) awards.push({ key: "max", label: "Maximum man", name: nameOf(mx.id), detail: `${mx.s180} × 180` });
  const ice = ps.filter(p => p.ca >= 20).sort((a, b) => b.ch / b.ca - a.ch / a.ca)[0];
  if (ice) awards.push({ key: "ice", label: "Ice in the veins", name: nameOf(ice.id), detail: `Checkout ${Math.round((ice.ch / ice.ca) * 100)}%` });
  const iron = [...ps].sort((a, b) => b.played - a.played)[0];
  if (iron) awards.push({ key: "iron", label: "Iron man", name: nameOf(iron.id), detail: `Most matches · ${iron.played}` });
  const pairRows = await rows(sql`SELECT t.id, t.player1_id, t.player2_id, t.team_name,
      count(*) FILTER (WHERE d.winner_team_id = t.id) w, count(*) FILTER (WHERE d.loser_team_id = t.id) l
    FROM doubles_matches d JOIN doubles_teams t ON t.id IN (d.winner_team_id, d.loser_team_id)
    WHERE ${yr(year, "d.played_at")} GROUP BY t.id HAVING count(*) >= 5 ORDER BY (count(*) FILTER (WHERE d.winner_team_id = t.id))::float / count(*) DESC, count(*) DESC LIMIT 1`).catch(() => []);
  if (pairRows[0]) {
    const t = pairRows[0]; const nm = [t.player1_id, t.player2_id].filter(Boolean).map(id => nameOf(n(id))).join(" & ") || String(t.team_name);
    awards.push({ key: "pair", label: "Best partnership", name: nm, detail: `Doubles ${n(t.w)}–${n(t.l)}` });
  }

  return {
    year,
    numbers: { darts, matches: ms.length, s180, upsets: ms.filter(m => m.upset).length, doubles, shiftWars, teamGames, tournaments,
      practiceSessions: n(practice.c), achievements, players,
      busiest: busiest ? { date: busiest[0], matches: busiest[1] } : null },
    champions, topTitles: topTitles.slice(0, 6).map(([name, titles]) => ({ name, titles })), closest,
    moments, rivalry, awards,
  };
}

/** Doubles, Shift Wars and the rest of the year (wrapped-more.ts), and each player's own share of it. */
export async function buildWrappedMore(year: number) {
  const [areas, names, teamRows, shiftRows, seasonRows] = await Promise.all([loadAreas(db as never), playerNames(),
    rows(sql`SELECT id, team_name FROM doubles_teams`), rows(sql`SELECT id, name FROM shift_wars_teams`),
    rows(sql`SELECT id, league_type, start_date, champion_name, is_active FROM seasons WHERE league_type IN ('doubles', 'shift_wars') AND start_date IS NOT NULL`)]);
  const cups = (await tableExists("tournaments")) ? await rows(sql`SELECT t.name, e.display_name, e.entry_type, e.entry_ref, COALESCE(t.ends_at, t.updated_at) at FROM tournaments t JOIN tournament_entries e ON e.id = t.champion_entry_id
    WHERE t.lifecycle NOT IN ('draft', 'cancelled')`).catch(() => []) : [];
  return wrappedMore({ year, names, departments: new Map(areas.players.map(p => [p.id, p.department])), teams: areas.teams, teamNames: new Map(teamRows.map(t => [n(t.id), String(t.team_name ?? "")])), doubles: areas.doubles,
    shiftNames: new Map(shiftRows.map(t => [n(t.id), String(t.name)])), shift: areas.shift, seasons: seasonRows.map(s => ({ id: n(s.id), league: s.league_type as "doubles", start: new Date(String(s.start_date)), champion: (s.champion_name as string) ?? null, active: !!s.is_active })),
    tournaments: cups.map(c => ({ name: String(c.name), champion: (c.display_name as string) ?? null, at: new Date(String(c.at)), championPlayers: String(c.entry_type).toLowerCase() === "player" ? [n(c.entry_ref)] : [...names].filter(([, x]) => String(c.display_name ?? "").split(/ & |, | and /).includes(x)).map(([id]) => id) })),
    practice: areas.practice, m501: areas.m501, showdown: areas.showdown, modes: await modesInYear(year) });
}
async function modesInYear(year: number) {
  if (!(await tableExists("game_log"))) return [];
  return (await rows(sql`SELECT (s.seat->>'id')::int player_id, g.source, count(*) played, count(*) FILTER (WHERE g.winner = s.i - 1 AND jsonb_array_length(g.seats) > 1) won
    FROM game_log g CROSS JOIN LATERAL jsonb_array_elements(g.seats) WITH ORDINALITY s(seat, i)
    WHERE s.seat->>'id' IS NOT NULL AND g.source IN ('boss_battle', 'board_curse', 'card_clash', 'career', 'online') AND ${yr(year, "g.created_at")} GROUP BY 1, 2`))
    .map(r => ({ playerId: n(r.player_id), source: String(r.source), played: n(r.played), won: n(r.won) }));
}

/** One player's year. */
export async function buildMyWrapped(year: number, playerId: number) {
  const [ms, names] = await Promise.all([singles(year), playerNames()]);
  const nameOf = (id: number) => names.get(id) ?? "?";
  const mine = ms.filter(m => m.w === playerId || m.l === playerId);
  const won = mine.filter(m => m.w === playerId).length;
  // Rank by wins among everyone who played this year.
  const wins = new Map<number, number>();
  for (const m of ms) { wins.set(m.w, (wins.get(m.w) ?? 0) + 1); if (!wins.has(m.l)) wins.set(m.l, 0); }
  const rank = [...wins.values()].filter(v => v > won).length + 1;
  const months = new Map<number, [number, number]>();
  for (const m of mine) { const k = m.at.getMonth(); const r = months.get(k) ?? [0, 0]; if (m.w === playerId) r[0]++; else r[1]++; months.set(k, r); }
  const best = [...months.entries()].sort((a, b) => b[1][0] - a[1][0] || a[1][1] - b[1][1])[0];
  const vs = new Map<number, [number, number]>();
  for (const m of mine) { const o = m.w === playerId ? m.l : m.w; const r = vs.get(o) ?? [0, 0]; if (m.w === playerId) r[0]++; else r[1]++; vs.set(o, r); }
  const nem = [...vs.entries()].filter(([, r]) => r[1] > 0).sort((a, b) => b[1][1] - a[1][1] || a[1][0] - b[1][0])[0];
  const fav = [...vs.entries()].filter(([, r]) => r[0] > 0).sort((a, b) => b[1][0] - a[1][0] || a[1][1] - b[1][1])[0];
  const s180 = mine.reduce((a, m) => a + (m.w === playerId ? m.w180 : m.l180), 0);
  const practice = (await rows(sql`SELECT COALESCE(sum(CASE WHEN player1_id = ${playerId} THEN COALESCE(p1_darts, CASE WHEN player2_id IS NULL THEN darts_thrown END, 0) ELSE 0 END + CASE WHEN player2_id = ${playerId} THEN COALESCE(p2_darts,0) ELSE 0 END),0) d
    FROM practice_sessions WHERE (player1_id = ${playerId} OR player2_id = ${playerId}) AND ${yr(year, "created_at")}`))[0];
  // Doubles hit, from every dart logged dart by dart (Practice and the scorer games kept for Shadow). Typed totals don't count.
  const hasGames = await tableExists("shadow_game_darts");
  const dbl = await rows<{ seg: number; c: number }>(sql`
    WITH d AS (
      SELECT e FROM practice_sessions s, jsonb_array_elements(COALESCE(s.session_data->'dartLog','[]'::jsonb)) e
        WHERE s.player1_id = ${playerId} AND ${yr(year, "s.created_at")} AND jsonb_typeof(s.session_data->'dartLog') = 'array'
      UNION ALL
      SELECT e FROM practice_sessions s, jsonb_array_elements(COALESCE(s.session_data->'p2DartLog','[]'::jsonb)) e
        WHERE s.player2_id = ${playerId} AND s.player1_id IS DISTINCT FROM ${playerId} AND ${yr(year, "s.created_at")} AND jsonb_typeof(s.session_data->'p2DartLog') = 'array'
      ${hasGames ? sql`UNION ALL SELECT e FROM shadow_game_darts g, jsonb_array_elements(g.dart_log) e WHERE g.player_id = ${playerId} AND g.removed_at IS NULL AND ${yr(year, "g.created_at")}` : sql``}
    )
    SELECT (e->>'seg')::int seg, count(*)::int c FROM d WHERE (e->>'mult')::int = 2 AND COALESCE((e->>'typed')::boolean, false) = false
    GROUP BY 1 ORDER BY 2 DESC LIMIT 1`).catch(() => []);
  const logged = n((await rows(sql`
    SELECT COALESCE(sum(c),0) c FROM (
      SELECT jsonb_array_length(CASE WHEN jsonb_typeof(s.session_data->'dartLog') = 'array' THEN s.session_data->'dartLog' ELSE '[]'::jsonb END) c
        FROM practice_sessions s WHERE s.player1_id = ${playerId} AND ${yr(year, "s.created_at")}
      UNION ALL
      SELECT jsonb_array_length(CASE WHEN jsonb_typeof(s.session_data->'p2DartLog') = 'array' THEN s.session_data->'p2DartLog' ELSE '[]'::jsonb END)
        FROM practice_sessions s WHERE s.player2_id = ${playerId} AND s.player1_id IS DISTINCT FROM ${playerId} AND ${yr(year, "s.created_at")}
      ${hasGames ? sql`UNION ALL SELECT jsonb_array_length(g.dart_log) FROM shadow_game_darts g WHERE g.player_id = ${playerId} AND g.removed_at IS NULL AND ${yr(year, "g.created_at")}` : sql``}
    ) x`).catch(() => [{ c: 0 }]))[0]?.c);
  const titles = n((await rows(sql`SELECT count(*) c FROM seasons WHERE COALESCE(league_type,'singles') = 'singles' AND champion_id = ${playerId} AND NOT is_active
    AND start_date >= make_date(${year},1,1) AND start_date < make_date(${year + 1},1,1)`))[0]?.c);
  const top = (seg: number) => (seg === 25 ? "Bull" : `D${seg}`);
  return {
    playerId, name: nameOf(playerId), played: mine.length, won, winRate: mine.length ? Math.round((won / mine.length) * 100) : 0, rank, titles,
    bestMonth: best ? { month: MONTH_NAMES[best[0]], won: best[1][0], lost: best[1][1] } : null,
    nemesis: nem ? { name: nameOf(nem[0]), beatYou: nem[1][1], youBeat: nem[1][0] } : null,
    favouriteVictim: fav ? { name: nameOf(fav[0]), youBeat: fav[1][0] } : null,
    double: dbl[0] ? { label: top(n(dbl[0].seg)), hits: n(dbl[0].c) } : null,
    s180, practiceDarts: n(practice?.d), shadowDarts: logged,
  };
}
