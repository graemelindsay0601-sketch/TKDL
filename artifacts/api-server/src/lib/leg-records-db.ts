// Loads recorded legs (match_legs) as per-leg facts for records. Rules in leg-records.ts.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { legFacts, type LegFact } from "./leg-records";

const SINGLES = sql`m.game_type NOT LIKE 'team_%' AND m.game_type <> 'multi_killer'`;
export type NamedLegFact = LegFact & { name: string; opponent: string };

/** Every finished leg of every singles match with recorded legs; optionally one player's, or only matches before one. */
export async function loadLegFacts(opts: { playerId?: number; before?: { at: string; id: number } } = {}): Promise<NamedLegFact[]> {
  const rows = (await db.execute(sql`SELECT m.id, m.winner_id, m.loser_id, m.winner_name, m.loser_name, m.played_at, ml.legs
    FROM match_legs ml JOIN matches m ON m.id = ml.match_id
    WHERE ${SINGLES}
      ${opts.playerId != null ? sql`AND (m.winner_id = ${opts.playerId} OR m.loser_id = ${opts.playerId})` : sql``}
      ${opts.before ? sql`AND (m.played_at < ${opts.before.at} OR (m.played_at = ${opts.before.at} AND m.id < ${opts.before.id}))` : sql``}`).catch(() => ({ rows: [] }))).rows as any[];
  const out: NamedLegFact[] = [];
  for (const r of rows) {
    const names = new Map([[Number(r.winner_id), String(r.winner_name)], [Number(r.loser_id), String(r.loser_name)]]);
    for (const f of legFacts({ matchId: Number(r.id), winnerId: Number(r.winner_id), loserId: Number(r.loser_id), at: new Date(r.played_at).toISOString() }, r.legs ?? [])) {
      if (opts.playerId != null && f.playerId !== opts.playerId) continue;
      out.push({ ...f, name: names.get(f.playerId) ?? "?", opponent: names.get(f.opponentId) ?? "?" });
    }
  }
  return out;
}
