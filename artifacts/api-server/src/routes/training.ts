/**
 * Training: Daily Coach tasks, the Practice Ladder and Monthly Challenges (rules in lib/training-plan.ts).
 * Everything comes from solo practice games with a personal-best number; the only thing stored is each player's
 * tasks for a day (so they don't change once set) and which of them got done. Behind the "training" switch.
 */
import { Router, type Request } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { isFeatureAvailable, FEATURES } from "../services/feature-flags-service";
import { ALL_DONE_BONUS, CHALLENGE_POOL, LADDER, board, boardPoints, challengesFor, coachStreak, coachTasks, dayXp, ladderProgress, level, londonDay, londonMonth, taskDone, yearTable, type Sess, type Task } from "../lib/training-plan";

const router = Router();
const isAdmin = (req: Request) => (req.session as unknown as { isAdmin?: boolean })?.isAdmin === true;
const on = (req: Request) => isFeatureAvailable(FEATURES.TRAINING, isAdmin(req)).catch(() => false);

let ready: Promise<unknown> | null = null;
const ensure = () => ready ??= db.execute(sql`CREATE TABLE IF NOT EXISTS coach_days (
  player_id INTEGER NOT NULL, day TEXT NOT NULL, tasks JSONB NOT NULL, done JSONB NOT NULL DEFAULT '[]', xp INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (player_id, day))`).catch(e => { ready = null; throw e; });

const toSess = (r: Record<string, unknown>): Sess | null => {
  const v = Number(r.value), better = r.better === "low" ? "low" : r.better === "high" ? "high" : null;
  if (!Number.isFinite(v) || !better) return null;
  return { playerId: Number(r.player_id), name: String(r.name ?? ""), gameKey: String(r.game_type_key), value: v, better, unit: String(r.unit ?? ""), at: new Date(String(r.created_at)) };
};

/** Solo games with a personal-best number. */
async function sessions(where: ReturnType<typeof sql>): Promise<Sess[]> {
  const rows = (await db.execute(sql`SELECT s.player1_id player_id, p.name, s.game_type_key, s.session_data->'pb'->>'value' value,
      s.session_data->'pb'->>'better' better, s.session_data->'pb'->>'unit' unit, s.created_at
    FROM practice_sessions s JOIN players p ON p.id = s.player1_id
    WHERE s.player2_id IS NULL AND s.session_data ? 'pb' AND s.game_type_key IS NOT NULL AND ${where}`)).rows as Record<string, unknown>[];
  return rows.map(toSess).filter((x): x is Sess => !!x);
}

router.get("/training/player/:playerId", async (req, res): Promise<void> => {
  if (!(await on(req))) { res.status(404).json({ error: "Not found" }); return; }
  const pid = Number(req.params.playerId);
  if (!Number.isInteger(pid) || pid <= 0) { res.status(400).json({ error: "Bad player" }); return; }
  const player = (await db.execute(sql`SELECT id, name FROM players WHERE id = ${pid}`)).rows[0] as { id: number; name: string } | undefined;
  if (!player) { res.status(404).json({ error: "No such player" }); return; }
  await ensure();
  const now = new Date(), today = londonDay(now);
  const mine = await sessions(sql`s.player1_id = ${pid}`);

  // Today's tasks: set once, from the games before today.
  let row = (await db.execute(sql`SELECT tasks, done FROM coach_days WHERE player_id = ${pid} AND day = ${today}`)).rows[0] as { tasks: Task[]; done: boolean[] } | undefined;
  if (!row) {
    const tasks = coachTasks(pid, today, mine.filter(s => now.getTime() - s.at.getTime() < 61 * 86400000));
    await db.execute(sql`INSERT INTO coach_days (player_id, day, tasks) VALUES (${pid}, ${today}, ${JSON.stringify(tasks)}::jsonb) ON CONFLICT DO NOTHING`);
    row = (await db.execute(sql`SELECT tasks, done FROM coach_days WHERE player_id = ${pid} AND day = ${today}`)).rows[0] as { tasks: Task[]; done: boolean[] };
  }

  // Mark off tasks on the last week's days (a game played late still counts for its own day).
  const recent = (await db.execute(sql`SELECT day, tasks, done, xp FROM coach_days WHERE player_id = ${pid} AND day >= ${londonDay(new Date(now.getTime() - 7 * 86400000))}`)).rows as { day: string; tasks: Task[]; done: boolean[]; xp: number }[];
  for (const r of recent) {
    const games = mine.filter(s => londonDay(s.at) === r.day);
    const done = r.tasks.map((t, k) => !!r.done[k] || taskDone(t, games));
    const xp = dayXp(r.tasks, done);
    if (xp !== r.xp || done.some((d, k) => d !== !!r.done[k])) {
      await db.execute(sql`UPDATE coach_days SET done = ${JSON.stringify(done)}::jsonb, xp = ${xp} WHERE player_id = ${pid} AND day = ${r.day}`);
      r.done = done; r.xp = xp;
    }
    if (r.day === today) row = { tasks: r.tasks, done };
  }
  const all = (await db.execute(sql`SELECT day, xp FROM coach_days WHERE player_id = ${pid}`)).rows as { day: string; xp: number }[];
  const totalXp = all.reduce((n, r) => n + Number(r.xp), 0);
  const streak = coachStreak(new Set(all.filter(r => Number(r.xp) > 0).map(r => r.day)), today);

  const lp = ladderProgress(mine);
  res.set("Cache-Control", "private, no-store");
  res.json({
    player,
    coach: { day: today, tasks: row.tasks.map((t, k) => ({ ...t, done: !!row!.done[k] })), bonus: ALL_DONE_BONUS, xp: totalXp, ...level(totalXp), streak },
    ladder: { steps: LADDER.map((s, k) => ({ ...s, done: k < lp.steps, at: lp.done[k]?.at ?? null, value: lp.done[k]?.value ?? null })), at: lp.steps, bestOnCurrent: lp.bestOnCurrent, finished: lp.finished },
  });
});

let boardCache: { key: string; at: number; body: unknown } | null = null;
router.get("/training/challenges", async (req, res): Promise<void> => {
  if (!(await on(req))) { res.status(404).json({ error: "Not found" }); return; }
  const now = new Date(), current = londonMonth(now);
  const month = typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month) && req.query.month <= current ? req.query.month : current;
  if (boardCache && boardCache.key === month && Date.now() - boardCache.at < 60_000) { res.set("Cache-Control", "private, no-store"); res.json(boardCache.body); return; }
  const year = month.slice(0, 4);
  const keys = CHALLENGE_POOL.map(c => c.gameKey);
  // The year so far, a few days either side so London months line up.
  const from = new Date(Date.parse(`${year}-01-01T00:00:00Z`) - 2 * 86400000), to = new Date(Date.parse(`${Number(year) + 1}-01-01T00:00:00Z`) + 2 * 86400000);
  const rows = await sessions(sql`s.created_at >= ${from.toISOString()} AND s.created_at < ${to.toISOString()} AND s.game_type_key IN (${sql.join(keys.map(k => sql`${k}`), sql`, `)})`);
  const byMonth = new Map<string, Sess[]>();
  for (const s of rows) { const m = londonMonth(s.at); if (m.slice(0, 4) !== year || m > month) continue; const a = byMonth.get(m) ?? []; a.push(s); byMonth.set(m, a); }
  const these = byMonth.get(month) ?? [];
  const [y, m] = month.split("-").map(Number);
  const ends = new Date(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1));
  const body = {
    month, current: month === current, endsAt: ends.toISOString(),
    challenges: challengesFor(month).map(c => { const b = board(c, these); const pts = boardPoints(b); return { ...c, board: b.map(e => ({ ...e, points: pts.get(e.playerId) ?? 0 })) }; }),
    year: { year, table: yearTable(byMonth), months: [...byMonth.keys()].sort() },
  };
  boardCache = { key: month, at: Date.now(), body };
  res.set("Cache-Control", "private, no-store");
  res.json(body);
});

export default router;
