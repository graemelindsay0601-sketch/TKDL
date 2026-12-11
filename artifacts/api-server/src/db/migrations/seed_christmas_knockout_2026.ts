// One-off setup (Graeme, Dec 2026): the Christmas knockout, created on the next deploy so it
// doesn't have to be set up by hand. Graeme v Ryan and Sean v Richard, each over 4 nights
// (most nights won, a deciding leg if level), then a one-night final. Each night's length is
// picked when it starts. Results stay in the tournament (no league matches, Elo or stats).
// Also switches tournaments on for everyone. Both can still be done or changed in the app.
// Runs once (migration ledger); if it already exists by name, or a player can't be found, it
// creates nothing.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { createTournament, startTournament } from "../../lib/tournament-service";
import { logger } from "../../lib/logger";

export const CHRISTMAS_KNOCKOUT = {
  name: "Christmas Knockout 2026",
  trophyName: "Christmas Trophy 2026",
  /** Pairing order: 1st v 2nd, 3rd v 4th. */
  players: ["Graeme", "Ryan", "Sean", "Richard"],
};

export async function seedChristmasKnockout2026(): Promise<void> {
  await db.execute(sql`INSERT INTO feature_flags (feature_name, enabled, admin_test_mode, description)
    VALUES ('tournament_creator', true, true, 'Tournaments: knockouts and groups, results kept in the tournament')
    ON CONFLICT (feature_name) DO UPDATE SET enabled = true`);

  const c = CHRISTMAS_KNOCKOUT;
  if ((await db.execute(sql`SELECT 1 FROM tournaments WHERE name = ${c.name}`)).rows.length) return;
  const rows = (await db.execute(sql`SELECT id, name FROM players WHERE lower(name) = ANY(${`{${c.players.map(n => n.toLowerCase()).join(",")}}`}::text[])`)).rows as { id: number; name: string }[];
  const ids: number[] = [];
  for (const n of c.players) {
    const m = rows.filter(r => r.name.toLowerCase() === n.toLowerCase());
    if (m.length !== 1) { logger.warn({ player: n, matches: m.length }, "Christmas knockout not created: player not found exactly once"); return; }
    ids.push(Number(m[0].id));
  }
  const id = await createTournament({
    name: c.name,
    description: "Two semi-finals over 4 nights, then a one-night final.",
    gameTypeKey: "501_double_out",
    format: "single_elimination",
    settings: { legs: 9, nightsPerTie: 4, finalNights: 1, pairing: "own", trophyName: c.trophyName },
    playerIds: ids,
    seedOrder: ids,
  }, null);
  await startTournament(id);
  logger.info({ tournamentId: id }, "Christmas knockout created");
}
