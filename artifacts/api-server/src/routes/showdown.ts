import { Router, type IRouter, type Request } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@workspace/db";
import { FEATURES, isFeatureAvailable } from "../services/feature-flags-service";
import { createNotification } from "../services/notificationService";
import { getSetting, setSetting } from "../lib/settingsService";
import { getDefaultLeagueId } from "../lib/currentLeague";
import { requireAdminSession } from "../middleware/requireAdminSession";
import { logAdminAction } from "../lib/adminAudit";
import { logger } from "../lib/logger";
import { balanceTeams, balanceWord, drawFairTeams, snakeTeam } from "../lib/skill-rank";
import { hiddenSkill } from "../lib/skill-rank-db";
import { scheduleSync } from "../lib/achievements-v2/live";

/**
 * Showdown: a separate monthly team competition.
 * - Since Dec 2026: the two teams are drawn automatically (drawFairTeams): even on the hidden skill
 *   ranking, random, and as different from last month as possible. An admin previews next month's
 *   teams, rerolls as often as they like and confirms; confirmed teams go live on the 1st. Each team is
 *   named after one of its players, drawn at random (last month's team names sit it out).
 * - Before that (still supported for a month already under way): two captains were drawn at random
 * - Captains pick their teams in snake order (A, B, B, A, A…) over a week, on their own phones;
 *   an admin can make a pick for a captain who isn't on the app.
 * - When the week is up, anyone still unpicked is shared out automatically using the hidden skill
 *   ranking (lib/skill-rank.ts) so neither team is stacked.
 * - All month, a game between two players on opposite teams is a Showdown game: the two players pick
 *   the game, the winner wins a point for their team. Anyone can play anyone on the other team, as
 *   often as they like: every game counts. Nothing here touches league points. Straight wins and
 *   losses; most wins at month end takes it (a tie is shared).
 * - League results that month count too (Graeme, 20 Dec 2026), see leagueResults(): a singles match
 *   between players on opposite Showdown teams, and a Doubles or Shift Wars match where everyone who
 *   threw for the winners is on one Showdown team and everyone who threw for the losers is on the other.
 *   A team match with Showdown team-mates on opposite sides (partners split across the Showdown) is
 *   "mixed" and doesn't count. Each match counts once, as one win for one team.
 */
const router: IRouter = Router();
type Team = "a" | "b";
type SRow = { id: number; month: string; status: "scheduled" | "picking" | "live" | "finished"; captain_a: number; captain_b: number; first_pick: Team;
  pick_deadline: string; pool: number[]; winner: Team | "tie" | null; created_at: string; finished_at: string | null };
type MRow = { player_id: number; team: Team; pick_no: number | null; how: "captain" | "pick" | "auto" | "late" | "drawn"; picked_by: number | null; created_at: string };
type GRow = { id: number; winner_id: number; loser_id: number; game_type: string; pair_key: string; played_at: string; submitted_by: number | null };

const rows = async <T,>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];
const me = (req: Request): number | null => { const id = Number((req.session as { playerId?: number } | undefined)?.playerId); return Number.isInteger(id) && id > 0 ? id : null; };
const isAdmin = (req: Request) => !!(req.session as { isAdmin?: boolean } | undefined)?.isAdmin;
const PICK_DAYS = 7;

/** "2027-01" for now in London. */
export function londonMonth(d = new Date()): string {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit" }).formatToParts(d);
  return `${p.find(x => x.type === "year")!.value}-${p.find(x => x.type === "month")!.value}`;
}
const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleString("en-GB", { month: "long", timeZone: "UTC" });

let ready = false;
async function ensureTables() {
  if (ready) return;
  await db.execute(sql`CREATE TABLE IF NOT EXISTS showdowns (
    id serial PRIMARY KEY, month text NOT NULL UNIQUE, status text NOT NULL DEFAULT 'picking',
    captain_a integer NOT NULL, captain_b integer NOT NULL, first_pick text NOT NULL DEFAULT 'a',
    pick_deadline timestamptz NOT NULL, pool jsonb NOT NULL DEFAULT '[]', winner text,
    created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz)`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS showdown_members (
    showdown_id integer NOT NULL REFERENCES showdowns(id) ON DELETE CASCADE, player_id integer NOT NULL, team text NOT NULL,
    pick_no integer, how text NOT NULL, picked_by integer, created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (showdown_id, player_id))`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS showdown_games (
    id serial PRIMARY KEY, showdown_id integer NOT NULL REFERENCES showdowns(id) ON DELETE CASCADE,
    winner_id integer NOT NULL, loser_id integer NOT NULL, game_type text NOT NULL, pair_key text NOT NULL,
    played_at timestamptz NOT NULL DEFAULT now(), submitted_by integer)`);
  // Pairings used to count once a month; now every game counts.
  await db.execute(sql`ALTER TABLE showdown_games DROP CONSTRAINT IF EXISTS showdown_games_showdown_id_pair_key_key`);
  ready = true;
}

const pairKey = (x: number, y: number) => (x < y ? `${x}-${y}` : `${y}-${x}`);
const names = async (ids: number[]) => {
  if (!ids.length) return new Map<number, string>();
  const r = await rows<{ id: number; name: string }>(sql`SELECT id, name FROM players WHERE id IN (${sql.join(ids.map(i => sql`${i}`), sql`, `)})`);
  return new Map(r.map(x => [Number(x.id), x.name]));
};
const notify = (playerId: number, title: string, body: string, dedupeKey: string) =>
  void createNotification({ playerId, type: "showdown", title, body, data: { url: "/showdown" }, dedupeKey })
    .catch(err => logger.warn({ err }, "showdown notification failed"));

/** Who's in this month's draw by default: active players. */
async function activePlayers(): Promise<number[]> {
  return (await rows<{ id: number }>(sql`SELECT id FROM players WHERE COALESCE(is_active, true) AND status <> 'INACTIVE' ORDER BY id`)).map(r => Number(r.id));
}

async function autoStart(): Promise<boolean> {
  return (await getSetting(await getDefaultLeagueId(), "showdown_auto").catch(() => null)) === "1";
}

/** "2027-01" after "2026-12". */
export function monthAfter(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
}

/** The latest Showdown before this month, as two teams and its two named players. */
async function lastMonthTeams(before: string) {
  const prev = (await rows<SRow>(sql`SELECT * FROM showdowns WHERE month < ${before} ORDER BY month DESC LIMIT 1`))[0];
  if (!prev) return null;
  const mem = await members(prev.id);
  return { a: mem.filter(m => m.team === "a").map(m => Number(m.player_id)), b: mem.filter(m => m.team === "b").map(m => Number(m.player_id)),
    named: [Number(prev.captain_a), Number(prev.captain_b)] };
}

type Draft = { month: string; pool: number[]; a: number[]; b: number[]; captainA: number; captainB: number; rolls: number };
const DRAFT_KEY = "showdown_draft";
async function getDraft(): Promise<Draft | null> {
  try { const v = await getSetting(await getDefaultLeagueId(), DRAFT_KEY); return v ? JSON.parse(v) as Draft : null; } catch { return null; }
}
async function saveDraft(d: Draft | null) { await setSetting(await getDefaultLeagueId(), DRAFT_KEY, d ? JSON.stringify(d) : ""); }

/** Draw two fair, random teams for a month (and pick who each team is named after). */
async function drawTeams(month: string, pool: number[], avoid?: { a: number[]; b: number[] } | null) {
  if (pool.length < 4) throw new Error("Need at least 4 players for a Showdown");
  const last = await lastMonthTeams(month);
  const t = drawFairTeams(pool, await hiddenSkill(), { lastMonth: last, avoid });
  const nameFrom = (xs: number[]) => { const fresh = xs.filter(id => !last?.named.includes(id)); const from = fresh.length ? fresh : xs; return from[Math.floor(Math.random() * from.length)]; };
  return { a: t.a, b: t.b, captainA: nameFrom(t.a), captainB: nameFrom(t.b) };
}

/** Save drawn teams as that month's Showdown: live now if it's this month, otherwise waiting for the 1st. */
async function createDrawn(month: string, pool: number[], t: { a: number[]; b: number[]; captainA: number; captainB: number }): Promise<SRow> {
  const status = month === londonMonth() ? "live" : "scheduled";
  const row = (await rows<SRow>(sql`INSERT INTO showdowns (month, status, captain_a, captain_b, first_pick, pick_deadline, pool)
    VALUES (${month}, ${status}, ${t.captainA}, ${t.captainB}, 'a', now(), ${JSON.stringify(pool)}::jsonb) RETURNING *`))[0];
  for (const [team, ids, named] of [["a", t.a, t.captainA], ["b", t.b, t.captainB]] as const)
    for (const id of ids) await db.execute(sql`INSERT INTO showdown_members (showdown_id, player_id, team, how) VALUES (${row.id}, ${id}, ${team}, ${id === named ? "captain" : "drawn"})`);
  if (status === "live") await announce(row);
  return row;
}

async function announce(s: SRow) {
  const all = await members(s.id);
  const n = await names([Number(s.captain_a), Number(s.captain_b)]);
  const tn = (t: Team) => `Team ${(n.get(Number(t === "a" ? s.captain_a : s.captain_b)) ?? "?").split(" ")[0]}`;
  for (const m of all) notify(Number(m.player_id), `⚔️ ${monthName(s.month)} Showdown teams`, `You're on ${tn(m.team)} v ${tn(m.team === "a" ? "b" : "a")}. Every win v the other team is a point.`, `showdown:${s.id}:set:${m.player_id}`);
}

const current = async () => (await rows<SRow>(sql`SELECT * FROM showdowns WHERE month = ${londonMonth()}`))[0] ?? null;
const members = (id: number) => rows<MRow>(sql`SELECT player_id, team, pick_no, how, picked_by, created_at FROM showdown_members WHERE showdown_id = ${id} ORDER BY CASE how WHEN 'captain' THEN 0 WHEN 'pick' THEN 1 WHEN 'auto' THEN 2 ELSE 3 END, pick_no, created_at`);

/** Draw two captains and open the week of picks. */
async function startShowdown(pool: number[], days = PICK_DAYS): Promise<SRow> {
  const prev = (await rows<SRow>(sql`SELECT * FROM showdowns WHERE month < ${londonMonth()} ORDER BY month DESC LIMIT 1`))[0];
  const rested = new Set(prev ? [Number(prev.captain_a), Number(prev.captain_b)] : []);
  let candidates = pool.filter(id => !rested.has(id));
  if (candidates.length < 2) candidates = [...pool];
  if (candidates.length < 2 || pool.length < 4) throw new Error("Need at least 4 players for a Showdown");
  const shuffle = [...candidates].sort(() => Math.random() - 0.5);
  const [ca, cb] = shuffle;
  const first: Team = Math.random() < 0.5 ? "a" : "b";
  const deadline = new Date(Date.now() + days * 86400_000).toISOString();
  const row = (await rows<SRow>(sql`INSERT INTO showdowns (month, captain_a, captain_b, first_pick, pick_deadline, pool)
    VALUES (${londonMonth()}, ${ca}, ${cb}, ${first}, ${deadline}, ${JSON.stringify(pool)}::jsonb) RETURNING *`))[0];
  await db.execute(sql`INSERT INTO showdown_members (showdown_id, player_id, team, how) VALUES (${row.id}, ${ca}, 'a', 'captain'), (${row.id}, ${cb}, 'b', 'captain')`);
  const n = await names([ca, cb]);
  const m = monthName(row.month);
  notify(ca, `⚔️ You're a ${m} Showdown captain`, `You v ${n.get(cb)}. ${first === "a" ? "You pick first" : `${n.get(cb)} picks first`}. Picks close in ${days} days.`, `showdown:${row.id}:captain:${ca}`);
  notify(cb, `⚔️ You're a ${m} Showdown captain`, `You v ${n.get(ca)}. ${first === "b" ? "You pick first" : `${n.get(ca)} picks first`}. Picks close in ${days} days.`, `showdown:${row.id}:captain:${cb}`);
  return row;
}

/** Share out everyone still unpicked using the hidden skill ranking, and start the month's games. */
async function allocateRest(s: SRow, by: "deadline" | "admin" | "all-picked"): Promise<void> {
  const mem = await members(s.id);
  const inTeam = new Set(mem.map(m => Number(m.player_id)));
  const left = (s.pool as number[]).map(Number).filter(id => !inTeam.has(id));
  if (left.length) {
    const skill = await hiddenSkill();
    const { a } = balanceTeams(mem.filter(m => m.team === "a").map(m => Number(m.player_id)), mem.filter(m => m.team === "b").map(m => Number(m.player_id)), left, skill);
    const toA = new Set(a);
    for (const id of left) await db.execute(sql`INSERT INTO showdown_members (showdown_id, player_id, team, how) VALUES (${s.id}, ${id}, ${toA.has(id) ? "a" : "b"}, 'auto') ON CONFLICT DO NOTHING`);
  }
  await db.execute(sql`UPDATE showdowns SET status = 'live' WHERE id = ${s.id} AND status = 'picking'`);
  const all = await members(s.id);
  const n = await names([s.captain_a, s.captain_b].map(Number));
  for (const m of all) {
    const capt = n.get(Number(m.team === "a" ? s.captain_a : s.captain_b));
    notify(Number(m.player_id), "⚔️ Showdown teams are set", `You're on Team ${capt}${m.how === "auto" ? " (shared out after the pick week)" : ""}. Every win v the other team is a point.`, `showdown:${s.id}:set:${m.player_id}`);
  }
  logger.info({ showdownId: s.id, by, sharedOut: left.length }, "showdown teams set");
}

/** Month rolled over: settle last month. Picks closed: share out the rest. New month: start one if auto is on. */
async function tick(): Promise<SRow | null> {
  await ensureTables();
  const month = londonMonth();
  let settled = false;
  for (const old of await rows<SRow>(sql`SELECT * FROM showdowns WHERE month < ${month} AND status <> 'finished'`)) {
    if (old.status === "picking") await allocateRest(old, "deadline");
    const s = await score(old.id);
    const winner: Team | "tie" = s.a === s.b ? "tie" : s.a > s.b ? "a" : "b";
    await db.execute(sql`UPDATE showdowns SET status = 'finished', winner = ${winner}, finished_at = now() WHERE id = ${old.id}`);
    settled = true;
  }
  if (settled) scheduleSync(); // Showdown achievements for last month
  let s = await current();
  if (s && s.status === "scheduled") {
    // Confirmed teams go live on the 1st.
    const went = (await rows<SRow>(sql`UPDATE showdowns SET status = 'live' WHERE id = ${s.id} AND status = 'scheduled' RETURNING *`))[0];
    if (went) await announce(went);
    s = await current();
  }
  if (!s && (await autoStart())) {
    // Nobody confirmed teams for this month: draw them now and go straight to live.
    try { const pool = await activePlayers(); s = await createDrawn(month, pool, await drawTeams(month, pool)); }
    catch (err) { if (!String(err).includes("duplicate")) logger.warn({ err }, "showdown auto-start skipped"); s = await current(); }
  }
  if (s && s.status === "picking" && new Date(s.pick_deadline).getTime() <= Date.now()) {
    await allocateRest(s, "deadline");
    s = await current();
  }
  return s;
}

type LeagueResult = { kind: "singles" | "doubles" | "shift_wars"; winners: number[]; losers: number[]; team: Team; playedAt: string; gameType: string | null };

/** League results in a Showdown's month that count for it (see the note at the top), plus how many team matches were mixed. */
async function leagueResults(s: { id: number; month: string }, mem?: MRow[]): Promise<{ counted: LeagueResult[]; mixed: number }> {
  const m = mem ?? await members(s.id);
  const teamOf = new Map(m.map(x => [Number(x.player_id), x.team]));
  const start = `${s.month}-01`, end = `${monthAfter(s.month)}-01`;
  const counted: LeagueResult[] = [];
  let mixed = 0;
  const singles = await rows<{ winner_id: number; loser_id: number; played_at: string; game_type: string | null }>(sql`
    SELECT winner_id, loser_id, played_at, game_type FROM matches
    WHERE (played_at AT TIME ZONE 'Europe/London') >= ${start}::timestamp AND (played_at AT TIME ZONE 'Europe/London') < ${end}::timestamp`);
  for (const r of singles) {
    const tw = teamOf.get(Number(r.winner_id)), tl = teamOf.get(Number(r.loser_id));
    if (tw && tl && tw !== tl) counted.push({ kind: "singles", winners: [Number(r.winner_id)], losers: [Number(r.loser_id)], team: tw, playedAt: new Date(r.played_at).toISOString(), gameType: r.game_type });
  }
  // team_match_players.played_at is a plain timestamp written in UTC.
  const team = await rows<{ competition: "doubles" | "shift_wars"; played_at: string; w: number[] | null; l: number[] | null }>(sql`
    SELECT competition, MIN(played_at) AS played_at,
      ARRAY_AGG(player_id) FILTER (WHERE won) AS w, ARRAY_AGG(player_id) FILTER (WHERE NOT won) AS l
    FROM team_match_players
    WHERE ((played_at AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/London') >= ${start}::timestamp
      AND ((played_at AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/London') < ${end}::timestamp
    GROUP BY competition, match_kind, match_id`).catch(() => []);
  for (const r of team) {
    const w = (r.w ?? []).map(Number), l = (r.l ?? []).map(Number);
    if (!w.length || !l.length) continue;
    const wt = new Set(w.map(id => teamOf.get(id))), lt = new Set(l.map(id => teamOf.get(id)));
    if (wt.has(undefined) || lt.has(undefined)) continue; // someone who isn't in the Showdown threw
    const [wTeam] = [...wt] as Team[], [lTeam] = [...lt] as Team[];
    if (wt.size === 1 && lt.size === 1 && wTeam !== lTeam) counted.push({ kind: r.competition, winners: w, losers: l, team: wTeam, playedAt: new Date(`${String(r.played_at).replace(" ", "T")}Z`).toISOString(), gameType: null });
    else if (wt.size > 1 || lt.size > 1) mixed++;
  }
  return { counted, mixed };
}

/**
 * Every game that counted in one month's Showdown, for the season stats tab: Showdown games and the league games
 * between the two teams. Null when there was no Showdown that month.
 */
export async function showdownMonthGames(month: string) {
  await ensureTables();
  const s = (await rows<SRow>(sql`SELECT * FROM showdowns WHERE month = ${month} ORDER BY id DESC LIMIT 1`))[0];
  if (!s) return null;
  const mem = await members(s.id);
  const teamOf = new Map(mem.map(m => [Number(m.player_id), m.team as Team]));
  const own = await rows<GRow>(sql`SELECT * FROM showdown_games WHERE showdown_id = ${s.id}`);
  const lg = await leagueResults(s, mem);
  const games = [
    ...own.map(g => ({ playedAt: new Date(g.played_at).toISOString(), winners: [Number(g.winner_id)], losers: [Number(g.loser_id)],
      team: teamOf.get(Number(g.winner_id)) ?? null, gameType: String(g.game_type ?? "Showdown") })),
    ...lg.counted.map(r => ({ playedAt: r.playedAt, winners: r.winners, losers: r.losers, team: r.team as Team,
      gameType: r.kind === "singles" ? "League singles" : r.kind === "doubles" ? "Doubles" : "Shift Wars" })),
  ];
  return { id: s.id, month: s.month, monthName: monthName(s.month), status: s.status, winner: s.winner,
    captains: { a: Number(s.captain_a), b: Number(s.captain_b) }, teamOf, games };
}

async function score(id: number) {
  const g = await rows<{ team: Team; n: number }>(sql`SELECT m.team, COUNT(*)::int n FROM showdown_games g JOIN showdown_members m ON m.showdown_id = g.showdown_id AND m.player_id = g.winner_id WHERE g.showdown_id = ${id} GROUP BY m.team`);
  const s = (await rows<SRow>(sql`SELECT * FROM showdowns WHERE id = ${id}`))[0];
  const lg = s ? (await leagueResults(s)).counted : [];
  const c = (t: Team) => Number(g.find(x => x.team === t)?.n ?? 0) + lg.filter(r => r.team === t).length;
  return { a: c("a"), b: c("b") };
}

/** Next pick: 1-based number and whose turn. */
function nextPick(s: SRow, mem: MRow[]) {
  const made = mem.filter(m => m.how === "pick").length;
  const no = made + 1;
  return { no, team: snakeTeam(no, s.first_pick) };
}

async function view(s: SRow, viewer: number | null) {
  const mem = await members(s.id);
  const games = await rows<GRow>(sql`SELECT * FROM showdown_games WHERE showdown_id = ${s.id} ORDER BY played_at DESC, id DESC`);
  const pool = (s.pool as number[]).map(Number);
  const lg = await leagueResults(s, mem);
  const n = await names([...new Set([...pool, ...mem.map(m => Number(m.player_id)), Number(s.captain_a), Number(s.captain_b), ...lg.counted.flatMap(r => [...r.winners, ...r.losers])])]);
  const rec = (id: number) => ({
    w: games.filter(g => Number(g.winner_id) === id).length + lg.counted.filter(r => r.winners.includes(id)).length,
    l: games.filter(g => Number(g.loser_id) === id).length + lg.counted.filter(r => r.losers.includes(id)).length });
  const team = (t: Team) => mem.filter(m => m.team === t).map(m => ({ id: Number(m.player_id), name: n.get(Number(m.player_id)) ?? "?", how: m.how, pickNo: m.pick_no, ...rec(Number(m.player_id)) }));
  const A = team("a"), B = team("b");
  const sc = await score(s.id);
  const inTeam = new Set(mem.map(m => Number(m.player_id)));
  const np = nextPick(s, mem);
  const turnCaptain = Number(np.team === "a" ? s.captain_a : s.captain_b);
  const myTeam = viewer ? (mem.find(m => Number(m.player_id) === viewer)?.team ?? null) : null;
  return {
    id: s.id, month: s.month, monthName: monthName(s.month), status: s.status, winner: s.winner,
    captains: { a: { id: Number(s.captain_a), name: n.get(Number(s.captain_a)) ?? "?" }, b: { id: Number(s.captain_b), name: n.get(Number(s.captain_b)) ?? "?" } },
    firstPick: s.first_pick, pickDeadline: s.pick_deadline,
    turn: s.status === "picking" ? { pickNo: np.no, team: np.team, captainId: turnCaptain, captainName: n.get(turnCaptain) ?? "?" } : null,
    available: s.status === "picking" ? pool.filter(id => !inTeam.has(id)).map(id => ({ id, name: n.get(id) ?? "?" })).sort((x, y) => x.name.localeCompare(y.name)) : [],
    teams: { a: A, b: B },
    score: sc,
    gamesPlayed: games.length + lg.counted.length,
    // Where the wins came from, for the team stats.
    sources: { showdown: games.length, singles: lg.counted.filter(r => r.kind === "singles").length, doubles: lg.counted.filter(r => r.kind === "doubles").length,
      shiftWars: lg.counted.filter(r => r.kind === "shift_wars").length, mixed: lg.mixed },
    games: [
      ...games.map(g => ({ id: g.id, source: "showdown" as const, winnerId: Number(g.winner_id), loserId: Number(g.loser_id), winner: n.get(Number(g.winner_id)) ?? "?", loser: n.get(Number(g.loser_id)) ?? "?",
        gameType: g.game_type, playedAt: new Date(g.played_at).toISOString(), team: mem.find(m => Number(m.player_id) === Number(g.winner_id))?.team ?? null })),
      ...lg.counted.map((r, i) => ({ id: -(i + 1), source: r.kind, winnerId: r.winners[0], loserId: r.losers[0],
        winner: r.winners.map(id => (n.get(id) ?? "?").split(" ")[0]).join(" & "), loser: r.losers.map(id => (n.get(id) ?? "?").split(" ")[0]).join(" & "),
        gameType: r.kind === "singles" ? "League" : r.kind === "doubles" ? "Doubles" : "Shift Wars", playedAt: r.playedAt, team: r.team })),
    ].sort((x, y) => y.playedAt.localeCompare(x.playedAt)).slice(0, 30),
    myTeam,
    canPick: s.status === "picking" && (viewer === turnCaptain),
  };
}

async function enabledFor(req: Request) { return isFeatureAvailable(FEATURES.SHOWDOWN, isAdmin(req)); }

router.get("/showdown/current", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!(await enabledFor(req))) { res.json({ enabled: false }); return; }
  try {
    const s = await tick();
    const last = (await rows<SRow>(sql`SELECT * FROM showdowns WHERE status = 'finished' ORDER BY month DESC LIMIT 1`))[0];
    res.json({ enabled: true, isAdmin: isAdmin(req), me: me(req), showdown: s ? await view(s, me(req)) : null, last: last ? await view(last, me(req)) : null });
  } catch (err) { logger.error({ err }, "showdown current failed"); res.status(500).json({ error: "Couldn't load the Showdown" }); }
});

/** A captain (on their turn) or an admin makes a pick. */
router.post("/showdown/pick", async (req, res) => {
  if (!(await enabledFor(req))) { res.status(403).json({ error: "Showdown isn't switched on" }); return; }
  const b = z.object({ playerId: z.number().int().positive() }).safeParse(req.body);
  if (!b.success) { res.status(400).json({ error: "Pick a player" }); return; }
  const who = me(req);
  const s = await tick();
  if (!s || s.status !== "picking") { res.status(409).json({ error: "Picks are closed" }); return; }
  try {
    await db.transaction(async tx => {
      const fresh = ((await tx.execute(sql`SELECT * FROM showdowns WHERE id = ${s.id} FOR UPDATE`)).rows as SRow[])[0];
      if (fresh.status !== "picking") throw new Error("Picks are closed");
      const mem = (await tx.execute(sql`SELECT player_id, team, pick_no, how, picked_by, created_at FROM showdown_members WHERE showdown_id = ${s.id}`)).rows as MRow[];
      const np = nextPick(fresh, mem);
      const captain = Number(np.team === "a" ? fresh.captain_a : fresh.captain_b);
      if (who !== captain && !isAdmin(req)) throw new Error("It's not your pick");
      if (!(fresh.pool as number[]).map(Number).includes(b.data.playerId)) throw new Error("That player isn't in this Showdown");
      if (mem.some(m => Number(m.player_id) === b.data.playerId)) throw new Error("Already picked");
      await tx.execute(sql`INSERT INTO showdown_members (showdown_id, player_id, team, pick_no, how, picked_by) VALUES (${s.id}, ${b.data.playerId}, ${np.team}, ${np.no}, 'pick', ${who})`);
    });
  } catch (e) { res.status(409).json({ error: (e as Error).message }); return; }
  if (isAdmin(req)) await logAdminAction(req, "showdown.pick", "showdown", s.id, { playerId: b.data.playerId }).catch(() => {});
  const after = (await current())!;
  const mem = await members(after.id);
  const left = (after.pool as number[]).map(Number).filter(id => !mem.some(m => Number(m.player_id) === id));
  if (!left.length) await allocateRest(after, "all-picked");
  else {
    const np = nextPick(after, mem);
    const next = Number(np.team === "a" ? after.captain_a : after.captain_b);
    const n = await names([b.data.playerId]);
    notify(next, "⚔️ Your Showdown pick", `${n.get(b.data.playerId)} has been picked. You're up (pick ${np.no}).`, `showdown:${after.id}:turn:${np.no}`);
  }
  res.json({ showdown: await view((await current())!, who) });
});

/** Record a Showdown game. The two players chose the game; it never touches league points. */
router.post("/showdown/games", async (req, res) => {
  if (!(await enabledFor(req))) { res.status(403).json({ error: "Showdown isn't switched on" }); return; }
  const who = me(req);
  if (!who && !isAdmin(req)) { res.status(401).json({ error: "Log in to submit a Showdown game" }); return; }
  const b = z.object({ winnerId: z.number().int().positive(), loserId: z.number().int().positive(), gameType: z.string().trim().min(1).max(40) }).safeParse(req.body);
  if (!b.success || b.data.winnerId === b.data.loserId) { res.status(400).json({ error: "Pick the winner, the loser and the game" }); return; }
  const s = await tick();
  if (!s || s.status !== "live") { res.status(409).json({ error: s?.status === "picking" ? "Teams aren't set yet" : "No Showdown running" }); return; }
  const mem = await members(s.id);
  const tw = mem.find(m => Number(m.player_id) === b.data.winnerId)?.team, tl = mem.find(m => Number(m.player_id) === b.data.loserId)?.team;
  if (!tw || !tl) { res.status(409).json({ error: "Both players need to be in this month's Showdown" }); return; }
  if (tw === tl) { res.status(409).json({ error: "They're on the same team, so it isn't a Showdown game" }); return; }
  await db.execute(sql`INSERT INTO showdown_games (showdown_id, winner_id, loser_id, game_type, pair_key, submitted_by)
    VALUES (${s.id}, ${b.data.winnerId}, ${b.data.loserId}, ${b.data.gameType}, ${pairKey(b.data.winnerId, b.data.loserId)}, ${who})`);
  res.json({ ok: true, showdown: await view(s, who) });
});

/** Is this pairing a Showdown match-up still to play? (For the Submit screen.) */
router.get("/showdown/matchup", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!(await enabledFor(req))) { res.json({ live: false }); return; }
  const s = await tick();
  if (!s || s.status !== "live") { res.json({ live: false }); return; }
  const v = await view(s, me(req));
  res.json({ live: true, teams: v.teams, captains: v.captains });
});

router.get("/showdown/history", async (req, res) => {
  if (!(await enabledFor(req))) { res.json({ showdowns: [] }); return; }
  await ensureTables();
  const list = await rows<SRow>(sql`SELECT * FROM showdowns WHERE status = 'finished' ORDER BY month DESC LIMIT 24`);
  res.json({ showdowns: await Promise.all(list.map(async s => { const v = await view(s, null); return { month: v.month, monthName: v.monthName, captains: v.captains, score: v.score, winner: v.winner, teams: v.teams }; })) });
});

/** A player's Showdown record for their profile: titles (badges), captaincy, games. */
router.get("/showdown/players/:id", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!(await enabledFor(req))) { res.json({ enabled: false }); return; }
  await ensureTables();
  const id = Number(req.params.id);
  const mine = await rows<SRow & { team: Team; how: string; pick_no: number | null }>(sql`SELECT s.*, m.team, m.how, m.pick_no FROM showdown_members m JOIN showdowns s ON s.id = m.showdown_id WHERE m.player_id = ${id} ORDER BY s.month DESC`);
  const g = await rows<{ w: number; l: number }>(sql`SELECT COUNT(*) FILTER (WHERE winner_id = ${id})::int w, COUNT(*) FILTER (WHERE loser_id = ${id})::int l FROM showdown_games`);
  const titles = [];
  for (const s of mine.filter(m => m.status === "finished" && m.winner === m.team)) {
    const sc = await score(s.id);
    const other: Team = s.team === "a" ? "b" : "a";
    const n = await names([Number(s.captain_a), Number(s.captain_b)]);
    titles.push({ month: s.month, monthName: monthName(s.month), captain: s.how === "captain", for: sc[s.team], against: sc[other],
      opponent: `Team ${(n.get(Number(other === "a" ? s.captain_a : s.captain_b)) ?? "?").split(" ")[0]}` });
  }
  const finished = mine.filter(m => m.status === "finished");
  res.json({ enabled: true, played: mine.length, titles, wins: Number(g[0]?.w ?? 0), losses: Number(g[0]?.l ?? 0),
    captained: mine.filter(m => m.how === "captain").length, captainWins: finished.filter(m => m.how === "captain" && m.winner === m.team).length,
    current: mine.find(m => m.status !== "finished") ? { team: mine.find(m => m.status !== "finished")!.team } : null });
});

// ── Admin ────────────────────────────────────────────────────────────────

router.get("/admin/showdown", requireAdminSession, async (req, res) => {
  const s = await tick();
  const players = await rows<{ id: number; name: string; is_active: boolean; status: string }>(sql`SELECT id, name, is_active, status FROM players ORDER BY name`);
  res.set("Cache-Control", "no-store");
  const next = monthAfter(londonMonth());
  const scheduledRow = (await rows<SRow>(sql`SELECT * FROM showdowns WHERE month = ${next}`))[0] ?? null;
  const draft = await getDraft();
  const dn = draft ? await names([...draft.a, ...draft.b]) : new Map<number, string>();
  const skill = draft ? await hiddenSkill() : null;
  res.json({ month: londonMonth(), monthName: monthName(londonMonth()), auto: await autoStart(), showdown: s ? await view(s, me(req)) : null,
    next: { month: next, monthName: monthName(next), scheduled: scheduledRow ? await view(scheduledRow, me(req)) : null },
    draft: draft && (draft.month === next || draft.month === londonMonth()) ? { month: draft.month, monthName: monthName(draft.month), rolls: draft.rolls,
      balance: balanceWord(draft.a, draft.b, skill!),
      teams: { a: draft.a.map(id => ({ id, name: dn.get(id) ?? "?", named: id === draft.captainA })), b: draft.b.map(id => ({ id, name: dn.get(id) ?? "?", named: id === draft.captainB })) } } : null,
    pool: s ? (s.pool as number[]).map(Number) : await activePlayers(),
    players: players.map(p => ({ id: Number(p.id), name: p.name, active: !!p.is_active && p.status !== "INACTIVE" })) });
});

router.put("/admin/showdown/auto", requireAdminSession, async (req, res) => {
  const on = !!(req.body as { on?: boolean })?.on;
  await setSetting(await getDefaultLeagueId(), "showdown_auto", on ? "1" : "0");
  res.json({ auto: on });
});

/** Draw (or reroll) a preview of a month's teams. Nothing goes live until it's confirmed. */
router.post("/admin/showdown/draft", requireAdminSession, async (req, res) => {
  const b = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), pool: z.array(z.number().int().positive()).min(4) }).safeParse(req.body);
  if (!b.success) { res.status(400).json({ error: "Pick at least 4 players" }); return; }
  await tick();
  if (b.data.month !== londonMonth() && b.data.month !== monthAfter(londonMonth())) { res.status(400).json({ error: "This month or next month only" }); return; }
  if ((await rows(sql`SELECT 1 FROM showdowns WHERE month = ${b.data.month}`)).length) { res.status(409).json({ error: `${monthName(b.data.month)} already has teams` }); return; }
  const old = await getDraft();
  const pool = [...new Set(b.data.pool)];
  try {
    const t = await drawTeams(b.data.month, pool, old && old.month === b.data.month ? old : null);
    await saveDraft({ month: b.data.month, pool, ...t, rolls: (old?.month === b.data.month ? old.rolls : 0) + 1 });
    res.json({ ok: true });
  } catch (e) { res.status(409).json({ error: (e as Error).message }); }
});

/** Lock in the previewed teams. Next month's go live on the 1st; this month's go live now. */
router.post("/admin/showdown/confirm", requireAdminSession, async (req, res) => {
  await tick();
  const d = await getDraft();
  if (!d) { res.status(409).json({ error: "Draw the teams first" }); return; }
  if ((await rows(sql`SELECT 1 FROM showdowns WHERE month = ${d.month}`)).length) { res.status(409).json({ error: `${monthName(d.month)} already has teams` }); return; }
  const row = await createDrawn(d.month, d.pool, d);
  await saveDraft(null);
  await logAdminAction(req, "showdown.confirm_teams", "showdown", row.id, { month: d.month, rolls: d.rolls }).catch(() => {});
  res.json({ ok: true, status: row.status });
});

/** Take back next month's confirmed teams (before the 1st) so they can be drawn again. */
router.delete("/admin/showdown/scheduled", requireAdminSession, async (req, res) => {
  await ensureTables();
  const r = await rows<SRow>(sql`DELETE FROM showdowns WHERE month = ${monthAfter(londonMonth())} AND status = 'scheduled' RETURNING id`);
  await logAdminAction(req, "showdown.unschedule", "showdown", r[0]?.id ?? null).catch(() => {});
  res.json({ ok: true });
});

router.post("/admin/showdown/start", requireAdminSession, async (req, res) => {
  const b = z.object({ pool: z.array(z.number().int().positive()).min(4), days: z.number().int().min(1).max(14).optional() }).safeParse(req.body);
  if (!b.success) { res.status(400).json({ error: "Pick at least 4 players" }); return; }
  await tick();
  if (await current()) { res.status(409).json({ error: "This month's Showdown has already started" }); return; }
  try {
    const s = await startShowdown([...new Set(b.data.pool)], b.data.days ?? PICK_DAYS);
    await logAdminAction(req, "showdown.start", "showdown", s.id, { pool: b.data.pool.length }).catch(() => {});
    res.json({ showdown: await view(s, me(req)) });
  } catch (e) { res.status(409).json({ error: (e as Error).message }); }
});

/** Close picks now and share out the rest. */
router.post("/admin/showdown/close-picks", requireAdminSession, async (req, res) => {
  const s = await tick();
  if (!s || s.status !== "picking") { res.status(409).json({ error: "Picks aren't open" }); return; }
  await allocateRest(s, "admin");
  await logAdminAction(req, "showdown.close_picks", "showdown", s.id).catch(() => {});
  res.json({ showdown: await view((await current())!, me(req)) });
});

router.post("/admin/showdown/extend", requireAdminSession, async (req, res) => {
  const days = Math.max(1, Math.min(7, Number((req.body as { days?: number })?.days ?? 1)));
  const s = await tick();
  if (!s || s.status !== "picking") { res.status(409).json({ error: "Picks aren't open" }); return; }
  await db.execute(sql`UPDATE showdowns SET pick_deadline = pick_deadline + make_interval(days => ${days}) WHERE id = ${s.id}`);
  res.json({ showdown: await view((await current())!, me(req)) });
});

/** Add a player after the start: into the pick pool while picking, or onto the team that needs them once live. */
router.post("/admin/showdown/add", requireAdminSession, async (req, res) => {
  const id = Number((req.body as { playerId?: number })?.playerId);
  const s = await tick();
  if (!s || !Number.isInteger(id)) { res.status(409).json({ error: "No Showdown running" }); return; }
  const pool = (s.pool as number[]).map(Number);
  if (!pool.includes(id)) await db.execute(sql`UPDATE showdowns SET pool = ${JSON.stringify([...pool, id])}::jsonb WHERE id = ${s.id}`);
  let team: Team | null = null;
  if (s.status === "live") {
    const mem = await members(s.id);
    if (!mem.some(m => Number(m.player_id) === id)) {
      const skill = await hiddenSkill();
      const { a } = balanceTeams(mem.filter(m => m.team === "a").map(m => Number(m.player_id)), mem.filter(m => m.team === "b").map(m => Number(m.player_id)), [id], skill);
      team = a.includes(id) ? "a" : "b";
      await db.execute(sql`INSERT INTO showdown_members (showdown_id, player_id, team, how) VALUES (${s.id}, ${id}, ${team}, 'late')`);
      const n = await names([Number(team === "a" ? s.captain_a : s.captain_b)]);
      notify(id, "⚔️ You're in the Showdown", `You've joined Team ${[...n.values()][0]}. Every win v the other team is a point.`, `showdown:${s.id}:late:${id}`);
    }
  }
  await logAdminAction(req, "showdown.add_player", "showdown", s.id, { playerId: id, team }).catch(() => {});
  res.json({ showdown: await view((await current())!, me(req)) });
});

router.delete("/admin/showdown/games/:id", requireAdminSession, async (req, res) => {
  await ensureTables();
  await db.execute(sql`DELETE FROM showdown_games WHERE id = ${Number(req.params.id)}`);
  await logAdminAction(req, "showdown.delete_game", "showdown_game", Number(req.params.id)).catch(() => {});
  res.json({ ok: true });
});

/** Scrap this month's Showdown (e.g. a test run) so it can be started again. */
router.delete("/admin/showdown/current", requireAdminSession, async (req, res) => {
  await ensureTables();
  const s = await current();
  if (s) await db.execute(sql`DELETE FROM showdowns WHERE id = ${s.id}`);
  await logAdminAction(req, "showdown.scrap", "showdown", s?.id ?? null).catch(() => {});
  res.json({ ok: true });
});

export default router;
