// Rehearsal storage: who you can rehearse against, today's Shadow leg for an opponent, your takes, and
// the look back once the real match is played. Rules live in shadow-rehearsal.ts.
import { shadowForPlay } from "../shadow/live-switch-db";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { buildProfile, UNLOCK_DARTS } from "./shadow-profile";
import { loggedDarts, unlockDarts } from "./shadow-profile-db";
import { matchLog } from "./match-legs-db";
import { checkRun, compare, legDartsFromLog, londonDay, REHEARSAL_LINK_DAYS, simulateRehearsalLeg, verdict, type Comparison } from "./shadow-rehearsal";
import type { GhostLeg, GhostVerdict } from "./shadow-ghost-run";

let ready: Promise<void> | null = null;
export const ensureRehearsals = () => (ready ??= (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_rehearsals (
    id SERIAL PRIMARY KEY,
    player_id INTEGER NOT NULL,
    opponent_id INTEGER NOT NULL,
    day DATE NOT NULL,
    shadow_darts INTEGER NOT NULL,
    shadow_finished BOOLEAN NOT NULL,
    your_darts INTEGER NOT NULL,
    visits JSONB NOT NULL,
    verdict TEXT NOT NULL CHECK (verdict IN ('BEAT', 'TIED', 'LOST')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS shadow_rehearsals_player ON shadow_rehearsals (player_id, created_at DESC)`);
})().catch(e => { ready = null; throw e; }));

const rows = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rows as any[];

/** Active players (not you) whose Shadow is unlocked, most recent real opponents first. */
export async function rehearsalOpponents(playerId: number): Promise<{ id: number; name: string; lastMet: string | null }[]> {
  const list = await rows(sql`
    SELECT p.id, p.name, MAX(m.played_at) last_met
    FROM players p
    LEFT JOIN matches m ON (m.winner_id = p.id AND m.loser_id = ${playerId}) OR (m.loser_id = p.id AND m.winner_id = ${playerId})
    WHERE p.id <> ${playerId} AND COALESCE(p.status, '') <> 'INACTIVE' AND p.is_active IS NOT FALSE AND p.shadow_bot_enabled IS NOT FALSE
    GROUP BY p.id, p.name
    ORDER BY MAX(m.played_at) DESC NULLS LAST, p.name`);
  const out: { id: number; name: string; lastMet: string | null }[] = [];
  for (const r of list) {
    if ((await unlockDarts(Number(r.id))).total < UNLOCK_DARTS) continue;
    out.push({ id: Number(r.id), name: String(r.name), lastMet: r.last_met ? new Date(r.last_met).toISOString() : null });
  }
  return out;
}

// The same leg all day for you against this opponent; kept so every attempt and the result check agree.
const cache = new Map<string, GhostLeg>();

export async function rehearsalShadow(playerId: number, opponentId: number, now = new Date())
  : Promise<{ day: string; name: string; shadow: GhostLeg } | { error: string; status: number }> {
  if (!Number.isInteger(opponentId) || opponentId === playerId) return { error: "Pick someone to rehearse against", status: 400 };
  if ((await unlockDarts(playerId)).total < UNLOCK_DARTS) return { error: "Unlock your Shadow first", status: 403 };
  const opp = (await rows(sql`SELECT id, name, status, is_active, shadow_bot_enabled FROM players WHERE id = ${opponentId}`))[0];
  if (!opp || opp.status === "INACTIVE" || opp.is_active === false || opp.shadow_bot_enabled === false) return { error: "That player isn't available", status: 404 };
  const counts = await unlockDarts(opponentId);
  if (counts.total < UNLOCK_DARTS) return { error: `${opp.name}'s Shadow isn't unlocked yet`, status: 403 };
  const day = londonDay(now), key = `rehearsal:${playerId}:${opponentId}:${day}`;
  let shadow = cache.get(key);
  if (!shadow) {
    // Same profile the Shadow Cup and Ghost Run use: recent darts, falling back to the practice average when thin.
    const prof = buildProfile(await loggedDarts(opponentId), "current");
    const thin = prof.scoringDist.reduce((n, x) => n + x.n, 0) < 60;
    const avg = thin ? (counts.practiceAvg ?? prof.computedAvg) : prof.computedAvg;
    shadow = simulateRehearsalLeg(await shadowForPlay(opponentId, { ...prof, computedAvg: avg, thin }), key);
    if (cache.size > 500) cache.clear();
    cache.set(key, shadow);
  }
  return { day, name: String(opp.name), shadow };
}

export async function recordRehearsal(playerId: number, opponentId: number, visits: number[], lastDarts: number, now = new Date())
  : Promise<{ verdict: GhostVerdict; yourDarts: number; shadowDarts: number } | { error: string; status: number }> {
  const t = await rehearsalShadow(playerId, opponentId, now);
  if ("error" in t) return t;
  const check = checkRun(visits, lastDarts);
  if (!check.ok) return { error: check.error, status: 400 };
  await ensureRehearsals();
  const v = verdict(check.darts, t.shadow);
  await db.execute(sql`INSERT INTO shadow_rehearsals (player_id, opponent_id, day, shadow_darts, shadow_finished, your_darts, visits, verdict)
    VALUES (${playerId}, ${opponentId}, ${t.day}, ${t.shadow.darts}, ${t.shadow.finished}, ${check.darts}, ${JSON.stringify(visits)}::jsonb, ${v})`);
  return { verdict: v, yourDarts: check.darts, shadowDarts: t.shadow.darts };
}

export type RehearsalEntry = {
  opponentId: number; opponentName: string; day: string; tries: number;
  best: { verdict: GhostVerdict; yourDarts: number; shadowDarts: number; shadowFinished: boolean };
  real: null | { matchId: number; playedAt: string; youWon: boolean; comparison: Comparison };
};

/** Your recent rehearsals (best take per opponent per day), each with its real match once played. */
export async function rehearsalHistory(playerId: number, limit = 6): Promise<RehearsalEntry[]> {
  await ensureRehearsals();
  const takes = await rows(sql`
    SELECT DISTINCT ON (r.opponent_id, r.day) r.opponent_id, p.name, r.day::text AS day_s, r.verdict, r.your_darts, r.shadow_darts, r.shadow_finished,
      COUNT(*) OVER (PARTITION BY r.opponent_id, r.day)::int tries,
      MIN(r.created_at) OVER (PARTITION BY r.opponent_id, r.day) first_at
    FROM shadow_rehearsals r JOIN players p ON p.id = r.opponent_id
    WHERE r.player_id = ${playerId}
    ORDER BY r.opponent_id, r.day, r.your_darts ASC, r.created_at ASC`);
  takes.sort((a, b) => String(b.day_s).localeCompare(String(a.day_s)) || +new Date(b.first_at) - +new Date(a.first_at));
  const out: RehearsalEntry[] = [];
  for (const t of takes.slice(0, limit)) {
    const best = { verdict: t.verdict as GhostVerdict, yourDarts: Number(t.your_darts), shadowDarts: Number(t.shadow_darts), shadowFinished: t.shadow_finished === true };
    const m = (await rows(sql`
      SELECT id, played_at, winner_id FROM matches
      WHERE ((winner_id = ${playerId} AND loser_id = ${t.opponent_id}) OR (loser_id = ${playerId} AND winner_id = ${t.opponent_id}))
        AND played_at > ${t.first_at} AND played_at <= ${t.first_at}::timestamptz + make_interval(days => ${REHEARSAL_LINK_DAYS})
      ORDER BY played_at ASC LIMIT 1`))[0];
    let real: RehearsalEntry["real"] = null;
    if (m) {
      const youWon = Number(m.winner_id) === playerId;
      const log = await matchLog(Number(m.id)).catch(() => null);
      const side = youWon ? "W" : "L";
      const ld = log ? legDartsFromLog(log.legs, side) : { mine: [], theirs: [] };
      const legs = log ? { you: ld.mine.length, them: ld.theirs.length } : null;
      real = { matchId: Number(m.id), playedAt: new Date(m.played_at).toISOString(), youWon,
        comparison: compare(best, { youWon, legs, yourLegDarts: ld.mine, theirLegDarts: ld.theirs }, String(t.name)) };
    }
    out.push({ opponentId: Number(t.opponent_id), opponentName: String(t.name), day: String(t.day_s), tries: Number(t.tries), best, real });
  }
  return out;
}
