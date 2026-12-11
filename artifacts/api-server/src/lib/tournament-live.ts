// Tournament spectator mode (behind tournament_live): what TKDL LIVE and the tournament page show.
// The live match itself comes from the scorer's normal live heartbeat (routes/live-match.ts), tagged by
// the tournament play page with which tournament, round and night it is; nothing here writes anything.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { currentLiveMatch } from "../routes/live-match";

export type TournamentTag = { id: string; fixtureId: string; name: string; round: string; night: string | null; tie: [number, number]; nights: number; final: boolean };
const isTag = (t: any): t is TournamentTag => t && typeof t.id === "string" && typeof t.name === "string" && Array.isArray(t.tie);

/** A champion is shown for a day and a half after the final. */
const CHAMPION_HOURS = 36;

export async function tournamentLive(now = new Date()) {
  const m = currentLiveMatch();
  const tag = (m?.presentation as any)?.tournament;
  const live = m && isTag(tag) ? {
    tournament: { id: tag.id, name: tag.name.slice(0, 80), round: String(tag.round).slice(0, 40), night: tag.night ? String(tag.night).slice(0, 40) : null,
      tie: [Number(tag.tie[0]) || 0, Number(tag.tie[1]) || 0] as [number, number], nights: Number(tag.nights) || 1, final: !!tag.final },
    sides: m.sides, status: m.status, score: m.score, winnerSide: m.winnerSide ?? null, updatedAt: m.updatedAt,
  } : null;
  const since = new Date(now.getTime() - CHAMPION_HOURS * 3600_000).toISOString();
  const c = ((await db.execute(sql`SELECT t.id, t.name, t.settings, t.ends_at, e.display_name AS champion,
      (SELECT e2.display_name FROM tournament_fixtures fx JOIN tournament_entries e2 ON e2.id = CASE WHEN fx.winner_entry_id = fx.side_a_entry_id THEN fx.side_b_entry_id ELSE fx.side_a_entry_id END
        WHERE fx.tournament_id = t.id AND fx.stage = 'knockout' AND fx.next_fixture_number IS NULL LIMIT 1) AS runner_up,
      (SELECT fx.legs_a || '-' || fx.legs_b FROM tournament_fixtures fx WHERE fx.tournament_id = t.id AND fx.stage = 'knockout' AND fx.next_fixture_number IS NULL LIMIT 1) AS final_score
    FROM tournaments t JOIN tournament_entries e ON e.id = t.champion_entry_id
    WHERE t.lifecycle = 'completed' AND t.ends_at >= ${since} ORDER BY t.ends_at DESC LIMIT 1`)).rows as any[])[0];
  const champion = c ? { tournamentId: String(c.id), tournament: String(c.name), trophy: (c.settings?.trophyName as string | undefined) || String(c.name),
    name: String(c.champion), runnerUp: c.runner_up ? String(c.runner_up) : null, score: c.final_score ? String(c.final_score) : null, wonAt: new Date(c.ends_at).toISOString() } : null;
  return { live, champion };
}
