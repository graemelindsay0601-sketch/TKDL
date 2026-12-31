/**
 * Deleting a Practice game (Graeme, 30 Dec 2026: a mock game had darts that were tapped in, not thrown). Every practice stat is
 * worked out from practice_sessions, so taking the row out takes it out of averages, 180s, records and the Shadow's darts.
 * A copy is kept in practice_sessions_deleted. practice-undo.ts then takes back the coins and trophies it gave.
 */
import { sql } from "drizzle-orm";
import type { db as mainDb } from "@workspace/db";
import { ensureAwardTables } from "./practice-undo.ts";

type Row = { player1_id: unknown; player2_id: unknown; session_data: unknown };
export type Viewer = { playerId: number | null; isAdmin: boolean };
/** The admin can delete any. A player can delete a game that's theirs alone (solo, a bot or guests), not one that is on somebody else's record too. */
export function canDeleteSession(r: Row, v: Viewer): boolean {
  // A Master-501 round or Tour match is also a step on that ladder, which deleting the darts wouldn't undo.
  if (/^(master501|tour)$/.test(String((r.session_data as { mode?: unknown } | null)?.mode ?? ""))) return false;
  if (v.isAdmin) return true;
  if (!v.playerId) return false;
  const group = (r.session_data as { group?: { id?: unknown }[] } | null)?.group;
  const people = new Set([r.player1_id, r.player2_id, ...(Array.isArray(group) ? group.map(g => g?.id) : [])].map(Number).filter(n => Number.isSafeInteger(n) && n > 0));
  return people.size === 1 && people.has(v.playerId);
}

const EVIDENCE = ["shadow_practice_x01_confirmations", "shadow_practice_x01_exclusions", "shadow_practice_x01_quarantine"];
export async function deleteSession(db: typeof mainDb, id: number, v: Viewer): Promise<"deleted" | "missing" | "refused"> {
  return db.transaction(async tx => {
    const [r] = (await tx.execute(sql`SELECT player1_id, player2_id, session_data FROM practice_sessions WHERE id = ${id} FOR UPDATE`)).rows as Row[];
    if (!r) return "missing";
    if (!canDeleteSession(r, v)) return "refused";
    await ensureAwardTables(tx as never);
    await tx.execute(sql`INSERT INTO practice_sessions_deleted (id, session, deleted_by) SELECT ps.id, to_jsonb(ps), ${v.playerId}::int FROM practice_sessions ps WHERE ps.id = ${id} ON CONFLICT (id) DO NOTHING`);
    for (const t of EVIDENCE) if (((await tx.execute(sql`SELECT to_regclass(${`public.${t}`}) r`)).rows[0] as { r: unknown }).r) await tx.execute(sql`DELETE FROM ${sql.identifier(t)} WHERE practice_session_id = ${id}`);
    await tx.execute(sql`DELETE FROM practice_sessions WHERE id = ${id}`);
    return "deleted";
  });
}
