// Database side of the weekly Master 501 Cup (rules in m501-cup.ts). Behind m501_cup.
import { whenActive } from "./quiet-db";
import cron from "node-cron";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { logger } from "./logger";
import { londonMidnightUtc } from "./londonDate";
import { mondayOf } from "./community-roundup";
import { createNotification } from "./communityNotify";
import { postHighlight } from "./community-highlights-db";
import { isFeatureAvailable, FEATURES } from "../services/feature-flags-service";
import { rankCup, M501_CUP_UNLOCK, type CupRow } from "./m501-cup";
import { M501_TIERS } from "./m501-ladder";
export { M501_CUP_EARNED_BY } from "./m501-cup";

async function rows(q: ReturnType<typeof sql>): Promise<any[]> { return (await db.execute(q)).rows as any[]; }
const addDays = (ymd: string, n: number) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + n)).toISOString().slice(0, 10);

/** Points scored in one Cup week (Monday to Sunday, London). */
export async function weekRows(week: string): Promise<CupRow[]> {
  const from = londonMidnightUtc(week), to = londonMidnightUtc(addDays(week, 7));
  const r = await rows(sql`SELECT r.player_id, p.name, SUM(r.points)::int AS points, COUNT(*)::int AS wins, MAX(r.completed_at) AS last_at
    FROM master501_runs r JOIN players p ON p.id = r.player_id
    WHERE r.result = 'win' AND r.points > 0 AND r.completed_at >= ${from.toISOString()} AND r.completed_at < ${to.toISOString()}
    GROUP BY r.player_id, p.name`);
  return r.map(x => ({ playerId: Number(x.player_id), name: String(x.name), points: Number(x.points), wins: Number(x.wins), lastAt: new Date(x.last_at).toISOString() }));
}

/** This week's table, plus last week's winner. */
export async function cupTable(now = new Date()) {
  const week = mondayOf(now);
  const last = (await rows(sql`SELECT c.week, c.champion_id, c.points, p.name FROM m501_cup c LEFT JOIN players p ON p.id = c.champion_id
    WHERE c.week < ${week} ORDER BY c.week DESC LIMIT 1`))[0];
  return {
    week, endsAt: londonMidnightUtc(addDays(week, 7)).toISOString(),
    standings: rankCup(await weekRows(week)).slice(0, 20),
    lastWinner: last?.champion_id ? { week: String(last.week), playerId: Number(last.champion_id), name: String(last.name ?? ""), points: Number(last.points) } : null,
  };
}

/** After a week ends: record its winner and grant the tag. Only once the Cup is on for everyone. */
export async function settleM501Cups(now = new Date()): Promise<void> {
  if (!(await isFeatureAvailable(FEATURES.M501_CUP, false))) return;
  const thisWeek = mondayOf(now);
  // Only weeks that have Cup points and no result yet (cheap: points are only set while the Cup is on).
  const weeks = await rows(sql`SELECT DISTINCT to_char(date_trunc('week', completed_at AT TIME ZONE 'Europe/London'), 'YYYY-MM-DD') AS week
    FROM master501_runs WHERE points > 0 AND completed_at IS NOT NULL`);
  for (const { week } of weeks) {
    if (week >= thisWeek) continue;
    if ((await rows(sql`SELECT 1 FROM m501_cup WHERE week = ${week}`)).length) continue;
    const champ = rankCup(await weekRows(week))[0];
    const done = await db.execute(sql`INSERT INTO m501_cup (week, champion_id, points) VALUES (${week}, ${champ?.playerId ?? null}, ${champ?.points ?? null})
      ON CONFLICT (week) DO NOTHING RETURNING week`);
    if (!done.rows.length || !champ) continue;
    await postHighlight({ key: `m501-cup:${week}`, kind: "m501_cup", playerId: champ.playerId, players: [champ.playerId], link: "/master501",
      title: "MASTER 501 CUP WINNER", line: `${champ.name} won this week's Master 501 Cup with ${champ.points} points.`, stat: "🏆", statLabel: "Master 501 Cup" }).catch(() => {});
    const g = await db.execute(sql`INSERT INTO player_cosmetics (player_id, cosmetic_id) SELECT ${champ.playerId}, ${M501_CUP_UNLOCK.id}
      WHERE NOT EXISTS (SELECT 1 FROM player_cosmetics WHERE player_id = ${champ.playerId} AND cosmetic_id = ${M501_CUP_UNLOCK.id}) RETURNING cosmetic_id`);
    void createNotification({ playerId: champ.playerId, type: "achievement_unlocked",
      message: `You won the Master 501 Cup!${g.rows.length ? " Unlocked: the Master 501 Cup Winner tag." : ""}` });
  }
}

/** Profile shelf: best tier reached, bosses beaten, Cup wins. */
export async function m501Shelf(playerId: number) {
  const [best] = await rows(sql`SELECT MAX(tier)::int AS tier FROM master501_runs WHERE player_id = ${playerId} AND result = 'win'`);
  const bosses = await rows(sql`SELECT DISTINCT tier FROM master501_runs WHERE player_id = ${playerId} AND result = 'win' AND round = 4 ORDER BY tier`);
  const cups = await rows(sql`SELECT week FROM m501_cup WHERE champion_id = ${playerId} ORDER BY week DESC`);
  const t = best?.tier ? Number(best.tier) : 0;
  return {
    bestTier: t ? { tier: t, name: M501_TIERS.find(x => x.tier === t)?.name ?? `Tier ${t}`, color: M501_TIERS.find(x => x.tier === t)?.color ?? "#ffd24a" } : null,
    bossesBeaten: bosses.map(b => Number(b.tier)),
    cupWins: cups.map(c => String(c.week)),
  };
}

export function initializeM501CupScheduler() {
  const tick = async () => { try { await settleM501Cups(); } catch (err) { logger.warn({ err }, "Master 501 Cup tick failed"); } };
  cron.schedule("25 * * * *", whenActive("m501-cup", () => tick()));
  setTimeout(whenActive("m501-cup", () => tick()), 60_000);
}
