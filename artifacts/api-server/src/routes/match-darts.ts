/**
 * Dart-by-dart logs for league matches played on the scorer (X01 for now). Saved straight after the match is
 * recorded; used by the dart map and the automatic match report.
 */
import { logger } from "../lib/logger";
import { Router } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { fromScorerLog, x01Start } from "../lib/leg-rebuild";
import { rebuildMatchLegs, saveMatchLog } from "../lib/match-legs-db";

const router = Router();
export type LoggedDart = { seg: number; mult: number; val: number; phase?: string; typed?: boolean };

let ready: Promise<unknown> | null = null;
export const ensureMatchDartLogs = () => (ready ??= db.execute(sql`CREATE TABLE IF NOT EXISTS match_dart_logs (
  match_id INTEGER PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
  winner_darts JSONB NOT NULL, loser_darts JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`).catch(e => { ready = null; throw e; }));

const clean = (list: unknown): LoggedDart[] | null => {
  if (!Array.isArray(list) || list.length > 3000) return null;
  const out: LoggedDart[] = [];
  for (const d of list) {
    if (!d || typeof d !== "object") return null;
    const x = d as Record<string, unknown>, seg = Number(x.seg), mult = Number(x.mult), val = Number(x.val);
    if (!Number.isInteger(seg) || seg < 0 || seg > 25 || ![1, 2, 3].includes(mult) || !Number.isFinite(val) || val < 0 || val > 60) return null;
    out.push({ seg, mult, val, ...(typeof x.phase === "string" ? { phase: x.phase.slice(0, 12) } : {}), ...(x.typed ? { typed: true } : {}) });
  }
  return out;
};

router.post("/matches/:id/darts", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const w = clean(req.body?.winnerDarts), l = clean(req.body?.loserDarts);
  if (!Number.isInteger(id) || id <= 0 || !w || !l || (!w.length && !l.length)) { res.status(400).json({ error: "Bad dart log" }); return; }
  // Only for a match recorded in the last three days (a phone with no signal sends them late), and only once.
  const m = (await db.execute(sql`SELECT id, game_type FROM matches WHERE id = ${id} AND played_at >= NOW() - INTERVAL '3 days'`)).rows[0] as any;
  if (!m) { res.status(404).json({ error: "Match not found or too old" }); return; }
  await ensureMatchDartLogs();
  const saved = await db.execute(sql`INSERT INTO match_dart_logs (match_id, winner_darts, loser_darts) VALUES (${id}, ${JSON.stringify(w)}::jsonb, ${JSON.stringify(l)}::jsonb) ON CONFLICT (match_id) DO NOTHING RETURNING match_id`);
  res.json({ ok: true });
  // The match's full story (format, sets, legs, visits) as the scorer recorded it; if that's missing
  // or doesn't add up, rebuilt from these darts instead.
  if (saved.rows.length) {
    const start = x01Start(String(m.game_type)) ?? 501;
    const winnerIdx = req.body?.winnerIdx === 1 ? 1 : 0;
    const log = fromScorerLog(req.body?.legLog, winnerIdx, req.body?.format, start);
    // Then any leg records this match broke (fewest darts in a leg, highest checkout). New matches only: the
    // backfill of old matches never runs this, so it can't fire a burst of old "records".
    void (log ? saveMatchLog(id, log) : rebuildMatchLegs(id))
      .then(async () => {
        const { detectLegRecords } = await import("../lib/league-records-db");
        const broken = await detectLegRecords(id);
        if (broken.length) await (await import("../lib/community-highlights-db")).postRecordHighlights(id, broken);
      })
      .catch(e => logger.warn({ err: e, matchId: id }, "Saving match legs failed"));
  }
  // A ton-plus winning finish is an Off the Oche "league moment" (once per match).
  if (saved.rows.length) void import("../lib/community-highlights-db").then(m => m.postFinishHighlight(id, w.filter(d => !d.typed))).catch(() => {});
});

export default router;
