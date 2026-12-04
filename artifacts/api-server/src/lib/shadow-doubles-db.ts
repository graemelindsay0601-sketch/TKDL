// Shadow Doubles storage: who can play, your results, your record. Rules live in shadow-doubles.ts.
// Results are kept on their own and never feed anyone's Shadow.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { rehearsalOpponents } from "./shadow-rehearsal-db";
import { checkDoublesResult, type DoublesResult } from "./shadow-doubles";

let ready: Promise<void> | null = null;
const ensure = () => (ready ??= (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_doubles (
    id SERIAL PRIMARY KEY,
    player_id INTEGER NOT NULL,
    partner_id INTEGER NOT NULL,
    opp1_id INTEGER NOT NULL,
    opp2_id INTEGER NOT NULL,
    best_of INTEGER NOT NULL,
    legs_for INTEGER NOT NULL,
    legs_against INTEGER NOT NULL,
    won BOOLEAN NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS shadow_doubles_player ON shadow_doubles (player_id, created_at DESC)`);
})().catch(e => { ready = null; throw e; }));

const rows = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rows as any[];

export async function doublesView(playerId: number) {
  await ensure();
  const players = await rehearsalOpponents(playerId);
  const rec = (await rows(sql`SELECT COUNT(*)::int played, COUNT(*) FILTER (WHERE won)::int won FROM shadow_doubles WHERE player_id = ${playerId}`))[0];
  const recent = (await rows(sql`
    SELECT d.legs_for, d.legs_against, d.won, d.created_at, pp.name partner, o1.name opp1, o2.name opp2
    FROM shadow_doubles d JOIN players pp ON pp.id = d.partner_id JOIN players o1 ON o1.id = d.opp1_id JOIN players o2 ON o2.id = d.opp2_id
    WHERE d.player_id = ${playerId} ORDER BY d.created_at DESC LIMIT 3`)).map(r => ({
      partner: String(r.partner), opponents: [String(r.opp1), String(r.opp2)], legsFor: Number(r.legs_for), legsAgainst: Number(r.legs_against),
      won: r.won === true, at: new Date(r.created_at).toISOString() }));
  return { players: players.map(p => ({ id: p.id, name: p.name })), record: { played: Number(rec?.played ?? 0), won: Number(rec?.won ?? 0) }, recent };
}

export async function saveDoubles(playerId: number, r: Partial<DoublesResult>): Promise<{ ok: true } | { error: string }> {
  await ensure();
  const eligible = new Set((await rehearsalOpponents(playerId)).map(p => p.id));
  const err = checkDoublesResult(playerId, r, eligible);
  if (err) return { error: err };
  const [o1, o2] = r.opponentIds!;
  await db.execute(sql`INSERT INTO shadow_doubles (player_id, partner_id, opp1_id, opp2_id, best_of, legs_for, legs_against, won)
    VALUES (${playerId}, ${r.partnerId}, ${o1}, ${o2}, ${r.bestOf}, ${r.legsFor}, ${r.legsAgainst}, ${r.legsFor! > r.legsAgainst!})`);
  return { ok: true };
}
