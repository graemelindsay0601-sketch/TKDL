/**
 * Scouting Reports: loads a player's league matches, the league baseline and their logged darts, then hands
 * them to the pure rules in shared/darts-rules/scouting.ts. Uses current player names (not the name saved at
 * match time). The league baseline is cached briefly: it reads every match and only moves when results come in.
 */
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { buildScoutingReport, scoutLeague, scoutNumbers, type ScoutLeague, type ScoutMatch, type ScoutReport, type ScoutCell } from "../shared/darts-rules/scouting.ts";
import { ensureMatchDartLogs } from "../routes/match-darts";
import { practiceSeats } from "./practice-seats";

type Row = { winner_id: number; loser_id: number; game_type: string; played_at: string | Date; was_upset_win: boolean | null;
  winner_darts: number | null; winner_100s: number | null; winner_140s: number | null; winner_170s: number | null; winner_180s: number | null; winner_checkout_attempts: number | null; winner_checkout_hits: number | null;
  loser_darts: number | null; loser_100s: number | null; loser_140s: number | null; loser_170s: number | null; loser_180s: number | null; loser_checkout_attempts: number | null; loser_checkout_hits: number | null };

const num = (v: unknown) => (v == null ? 0 : Number(v));
const opt = (v: unknown) => (v == null ? null : Number(v));

/** One match seen from one side. */
function side(r: Row, pid: number, names: Map<number, string>): ScoutMatch {
  const w = r.winner_id === pid, p = w ? "winner" : "loser", oid = w ? r.loser_id : r.winner_id;
  const g = (k: string) => (r as any)[`${p}_${k}`];
  return {
    won: w, opponentId: oid, opponent: names.get(oid) ?? "Unknown", gameType: String(r.game_type ?? ""),
    playedAt: new Date(r.played_at as any).toISOString(),
    darts: opt(g("darts")), tons: num(g("100s")) + num(g("140s")) + num(g("170s")) + num(g("180s")), t180: num(g("180s")),
    coAttempts: opt(g("checkout_attempts")), coHits: opt(g("checkout_hits")),
    upsetWin: w && r.was_upset_win === true, upsetLoss: !w && r.was_upset_win === true,
  };
}

let cache: { at: number; rows: Row[]; names: Map<number, string>; league: ScoutLeague } | null = null;
const TTL = 10 * 60_000;

async function load() {
  if (cache && Date.now() - cache.at < TTL) return cache;
  const rows = (await db.execute(sql`SELECT winner_id, loser_id, game_type, played_at, was_upset_win,
      winner_darts, winner_100s, winner_140s, winner_170s, winner_180s, winner_checkout_attempts, winner_checkout_hits,
      loser_darts, loser_100s, loser_140s, loser_170s, loser_180s, loser_checkout_attempts, loser_checkout_hits
    FROM matches WHERE winner_id IS NOT NULL AND loser_id IS NOT NULL`)).rows as Row[];
  const names = new Map(((await db.execute(sql`SELECT id, name FROM players`)).rows as { id: number; name: string }[]).map(p => [Number(p.id), String(p.name)]));
  const ids = new Set<number>(); for (const r of rows) { ids.add(r.winner_id); ids.add(r.loser_id); }
  const league = scoutLeague([...ids].map(id => scoutNumbers(rows.filter(r => r.winner_id === id || r.loser_id === id).map(r => side(r, id, names)))));
  cache = { at: Date.now(), rows, names, league };
  return cache;
}

/** Drop the cached baseline (after a result is recorded, or in tests). */
export const resetScoutingCache = () => { cache = null; };

async function cellsFor(id: number): Promise<ScoutCell[]> {
  await ensureMatchDartLogs().catch(() => {});
  const rows = (await db.execute(sql`SELECT (d->>'seg')::int seg, COALESCE((d->>'mult')::int, 1) mult, COUNT(*)::int n
    FROM (SELECT jsonb_array_elements(session_data->'dartLog') d FROM ${practiceSeats} ps WHERE player1_id = ${id} AND session_data ? 'dartLog'
      UNION ALL SELECT jsonb_array_elements(CASE WHEN m.winner_id = ${id} THEN l.winner_darts ELSE l.loser_darts END) d
      FROM match_dart_logs l JOIN matches m ON m.id = l.match_id WHERE m.winner_id = ${id} OR m.loser_id = ${id}) t
    WHERE NOT (d ? 'typed') AND (d->>'seg') IS NOT NULL GROUP BY 1, 2`).catch(() => ({ rows: [] }))).rows as any[];
  return rows.map(r => ({ seg: Number(r.seg), mult: Number(r.mult), n: Number(r.n) }));
}

export async function scoutingReport(id: number, viewerId: number | null): Promise<ScoutReport | null> {
  const c = await load();
  const name = c.names.get(id);
  if (!name) return null;
  const matches = c.rows.filter(r => r.winner_id === id || r.loser_id === id).map(r => side(r, id, c.names));
  const viewer = viewerId && viewerId !== id && c.names.has(viewerId) ? { id: viewerId, name: c.names.get(viewerId)! } : null;
  return buildScoutingReport({ player: { id, name }, matches, league: c.league, cells: await cellsFor(id), viewer });
}
