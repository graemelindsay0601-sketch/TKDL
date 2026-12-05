// Ghost Run storage: today's ghost leg for a player, and their results. Rules live in shadow-ghost-run.ts.
import { shadowForPlay } from "../shadow/live-switch-db";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { buildProfile, UNLOCK_DARTS } from "./shadow-profile";
import { loggedDarts, unlockDarts } from "./shadow-profile-db";
import { checkRun, londonDay, simulateGhostLeg, verdict, type GhostLeg, type GhostVerdict } from "./shadow-ghost-run";

let ready: Promise<void> | null = null;
export const ensureGhostRuns = () => (ready ??= (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_ghost_runs (
    id SERIAL PRIMARY KEY,
    player_id INTEGER NOT NULL,
    day DATE NOT NULL,
    ghost_darts INTEGER NOT NULL,
    ghost_finished BOOLEAN NOT NULL,
    your_darts INTEGER NOT NULL,
    visits JSONB NOT NULL,
    verdict TEXT NOT NULL CHECK (verdict IN ('BEAT', 'TIED', 'LOST')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS shadow_ghost_runs_player_day ON shadow_ghost_runs (player_id, day)`);
})().catch(e => { ready = null; throw e; }));

// Today's ghost is the same all day; keep it so every attempt (and the result check) sees the same leg.
const cache = new Map<string, GhostLeg>();

/** Today's ghost for this player, or why there isn't one yet. */
export async function todaysGhost(playerId: number, now = new Date()): Promise<{ day: string; ghost: GhostLeg } | { locked: true; darts: number; needed: number }> {
  const counts = await unlockDarts(playerId);
  if (counts.total < UNLOCK_DARTS) return { locked: true, darts: counts.total, needed: UNLOCK_DARTS };
  const day = londonDay(now), key = `${playerId}:${day}`;
  let ghost = cache.get(key);
  if (!ghost) {
    // Same profile the Shadow Cup uses: recent darts, falling back to the practice average when thin.
    const prof = buildProfile(await loggedDarts(playerId), "current");
    const thin = prof.scoringDist.reduce((n, x) => n + x.n, 0) < 60;
    const avg = thin ? (counts.practiceAvg ?? prof.computedAvg) : prof.computedAvg;
    ghost = simulateGhostLeg(await shadowForPlay(playerId, { ...prof, computedAvg: avg, thin }), key);
    if (cache.size > 500) cache.clear();
    cache.set(key, ghost);
  }
  return { day, ghost };
}

export async function ghostRecord(playerId: number, day: string) {
  await ensureGhostRuns();
  const r = (await db.execute(sql`SELECT
      COUNT(*)::int played,
      COUNT(*) FILTER (WHERE verdict = 'BEAT')::int beaten,
      MIN(your_darts)::int best,
      COUNT(*) FILTER (WHERE day = ${day})::int today_played,
      MIN(your_darts) FILTER (WHERE day = ${day})::int today_best,
      BOOL_OR(verdict = 'BEAT') FILTER (WHERE day = ${day}) today_beaten
    FROM shadow_ghost_runs WHERE player_id = ${playerId}`)).rows[0] as any;
  return { played: Number(r?.played ?? 0), beaten: Number(r?.beaten ?? 0), best: r?.best == null ? null : Number(r.best),
    today: { played: Number(r?.today_played ?? 0), best: r?.today_best == null ? null : Number(r.today_best), beaten: r?.today_beaten === true } };
}

export async function recordGhostRun(playerId: number, visits: number[], lastDarts: number, now = new Date())
  : Promise<{ verdict: GhostVerdict; yourDarts: number; ghostDarts: number; record: Awaited<ReturnType<typeof ghostRecord>> } | { error: string; status: number }> {
  const t = await todaysGhost(playerId, now);
  if ("locked" in t) return { error: "Your Shadow isn't unlocked yet", status: 403 };
  const check = checkRun(visits, lastDarts);
  if (!check.ok) return { error: check.error, status: 400 };
  await ensureGhostRuns();
  const v = verdict(check.darts, t.ghost);
  await db.execute(sql`INSERT INTO shadow_ghost_runs (player_id, day, ghost_darts, ghost_finished, your_darts, visits, verdict)
    VALUES (${playerId}, ${t.day}, ${t.ghost.darts}, ${t.ghost.finished}, ${check.darts}, ${JSON.stringify(visits)}::jsonb, ${v})`);
  return { verdict: v, yourDarts: check.darts, ghostDarts: t.ghost.darts, record: await ghostRecord(playerId, t.day) };
}
