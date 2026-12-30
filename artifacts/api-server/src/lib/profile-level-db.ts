// Profile Level and prestige (Profile rewards, part B). Rules in shared/darts-rules/profile-level.ts.
// XP is worked out from each player's records, so the full history counts. Every 30 minutes levels
// are refreshed, level rewards granted and level-ups announced. The very first run is quiet (no
// notifications), so switching it on doesn't flood everyone's bell.
import { whenActive } from "./quiet-db";
import cron from "node-cron";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { logger } from "./logger";
import { createNotification } from "./communityNotify";
import { bandRank, peakBand } from "../shared/darts-rules/card-mastery";
import { practiceSeats } from "./practice-seats";
import {
  ACHIEVEMENT_XP, ALL_LEVEL_REWARDS, LEVEL_REWARDS, MASTERY_XP, MAX_LEVEL, PRESTIGE_REWARDS, XP_PER_PRESTIGE,
  levelState, levelUnlocks, roman, xpBreakdown, xpForLevel, type XpCounts,
} from "../shared/darts-rules/profile-level";

async function rows(q: ReturnType<typeof sql>): Promise<any[]> { return (await db.execute(q)).rows as any[]; }
/** A source whose table doesn't exist yet (created lazily by its feature) just counts nothing. */
async function safe(q: ReturnType<typeof sql>): Promise<any[]> { try { return await rows(q); } catch { return []; } }

let ready: Promise<unknown> | null = null;
export const ensureProfileLevel = () => (ready ??= (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS profile_prestige (player_id INTEGER PRIMARY KEY, prestige INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS profile_level_snap (player_id INTEGER PRIMARY KEY, level INTEGER NOT NULL, prestige INTEGER NOT NULL DEFAULT 0,
    xp INTEGER NOT NULL DEFAULT 0, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  for (const c of ALL_LEVEL_REWARDS) await db.execute(sql`INSERT INTO cosmetic_definitions (id, category, name, rarity, price, color, glow, gradient, icon_key, enabled, purchasable, sort_order)
    VALUES (${c.id}, ${c.category}, ${c.name}, ${c.rarity}, 0, ${c.color ?? null}, ${c.glow ?? null}, ${c.gradient ?? null}, ${c.iconKey ?? null}, true, false, 260)
    ON CONFLICT (id) DO UPDATE SET category = EXCLUDED.category, name = EXCLUDED.name, rarity = EXCLUDED.rarity, color = EXCLUDED.color, glow = EXCLUDED.glow,
      gradient = EXCLUDED.gradient, icon_key = EXCLUDED.icon_key, purchasable = false`);
})().catch(e => { ready = null; throw e; }));

const ACH = `ARRAY[${ACHIEVEMENT_XP.slice(1).join(",")}]`;

/** XP counts for every player (or one). Map of player id → counts per source. */
export async function xpCounts(pid?: number): Promise<Map<number, XpCounts>> {
  const only = (col: string) => (pid == null ? sql`TRUE` : sql`${sql.raw(col)} = ${pid}`);
  const out = new Map<number, XpCounts>();
  const add = (list: any[], key: string) => { for (const r of list) { const id = Number(r.pid); if (!id) continue; const c = out.get(id) ?? {}; c[key] = (c[key] ?? 0) + Number(r.n ?? 0); out.set(id, c); } };

  const singles = sql`game_type !~* '^(team_|multi_killer$|killer_[0-9]+player$)'`;
  add(await safe(sql`SELECT pid, COUNT(*)::int n FROM (SELECT winner_id pid FROM matches WHERE ${singles} UNION ALL SELECT loser_id FROM matches WHERE ${singles}) x WHERE ${only("pid")} GROUP BY pid`), "league");
  add(await safe(sql`SELECT winner_id pid, COUNT(*)::int n FROM matches WHERE ${singles} AND ${only("winner_id")} GROUP BY 1`), "wins");
  add(await safe(sql`SELECT winner_id pid, COUNT(*)::int n FROM matches WHERE ${singles} AND was_upset_win AND ${only("winner_id")} GROUP BY 1`), "upsets");
  add(await safe(sql`SELECT player_id pid, SUM(20 + CASE WHEN won THEN 10 ELSE 0 END)::int n FROM team_match_players WHERE ${only("player_id")} GROUP BY 1`), "team");
  add(await safe(sql`SELECT pid, SUM(LEAST(n, 6))::int n FROM (SELECT player1_id pid, created_at::date d, COUNT(*) n FROM ${practiceSeats} ps WHERE ${only("player1_id")} GROUP BY 1, 2) x GROUP BY 1`), "practice");
  add(await safe(sql`SELECT pid, SUM(LEAST(n, 5))::int n FROM (SELECT player_id pid, completed_at::date d, COUNT(*) n FROM drill_completions WHERE ${only("player_id")} GROUP BY 1, 2) x GROUP BY 1`), "drills");
  add(await safe(sql`SELECT player_id pid, COUNT(*)::int n FROM player_daily_challenges WHERE is_completed AND ${only("player_id")} GROUP BY 1`), "daily");
  add(await safe(sql`SELECT player_id pid, COUNT(*)::int n FROM player_weekly_challenges WHERE is_completed AND ${only("player_id")} GROUP BY 1`), "weekly");
  add(await safe(sql`SELECT player_id pid, SUM((${sql.raw(ACH)})[LEAST(GREATEST(level, 1), 7)])::int n FROM achievement_v2_unlocks WHERE ${only("player_id")} GROUP BY 1`), "achievements");
  add(await safe(sql`SELECT player_id pid, SUM(wins)::int n FROM boss_battle_stats WHERE ${only("player_id")} GROUP BY 1`), "bosses");
  add(await safe(sql`SELECT player_id pid, COUNT(*)::int n FROM board_curse_runs WHERE ${only("player_id")} GROUP BY 1`), "curses");
  add(await safe(sql`SELECT winner_id pid, (COUNT(*) * 100)::int n FROM rival_series WHERE winner_id IS NOT NULL AND settled_at IS NOT NULL AND ${only("winner_id")} GROUP BY 1`), "rivals");
  add(await safe(sql`SELECT winner_id pid, (COUNT(*) * 50)::int n FROM grudge_matches WHERE status = 'confirmed' AND winner_id IS NOT NULL AND ${only("winner_id")} GROUP BY 1`), "rivals");
  add(await safe(sql`SELECT player_id pid, COUNT(*)::int n FROM season_awards WHERE is_winner AND ${only("player_id")} GROUP BY 1`), "awards");
  // Card Mastery: each band reached on each card (cumulative: an Elite card has also earned Silver and Gold).
  const bands = ["silver", "gold", "elite"];
  add((await safe(sql`SELECT player_id pid, peak_overall FROM card_mastery WHERE ${only("player_id")}`)).map(r => {
    const b = peakBand(Number(r.peak_overall));
    return { pid: r.pid, n: b ? bands.filter(m => bandRank(b) >= bandRank(m)).reduce((t, m) => t + MASTERY_XP[m], 0) : 0 };
  }), "mastery");
  return out;
}

async function prestigeOf(pid?: number): Promise<Map<number, number>> {
  const list = await rows(pid == null ? sql`SELECT player_id, prestige FROM profile_prestige` : sql`SELECT player_id, prestige FROM profile_prestige WHERE player_id = ${pid}`);
  return new Map(list.map(r => [Number(r.player_id), Number(r.prestige)]));
}

async function grant(pid: number, ids: string[]): Promise<string[]> {
  const got: string[] = [];
  for (const id of ids) {
    const g = await db.execute(sql`INSERT INTO player_cosmetics (player_id, cosmetic_id) SELECT ${pid}, ${id}
      WHERE NOT EXISTS (SELECT 1 FROM player_cosmetics WHERE player_id = ${pid} AND cosmetic_id = ${id}) RETURNING cosmetic_id`);
    if (g.rows.length) got.push(id);
  }
  return got;
}
const rewardNames = (ids: string[]) => ids.map(id => ALL_LEVEL_REWARDS.find(r => r.id === id)?.name ?? id);

export async function syncProfileLevels() {
  await ensureProfileLevel();
  const quiet = Number((await rows(sql`SELECT COUNT(*)::int n FROM profile_level_snap`))[0].n) === 0;
  const counts = await xpCounts();
  const prestige = await prestigeOf();
  const snaps = new Map((await rows(sql`SELECT player_id, level, prestige FROM profile_level_snap`)).map(r => [Number(r.player_id), { level: Number(r.level), prestige: Number(r.prestige) }]));
  for (const [pid, c] of counts) {
    const exists = (await rows(sql`SELECT 1 FROM players WHERE id = ${pid}`)).length > 0;
    if (!exists) continue;
    const xp = xpBreakdown(c).total;
    const st = levelState(xp, prestige.get(pid) ?? 0);
    const got = await grant(pid, levelUnlocks(st.level, st.prestige));
    const before = snaps.get(pid);
    if (!quiet && before && before.prestige === st.prestige && st.level > before.level) {
      const extra = got.length ? ` Unlocked: ${rewardNames(got).join(", ")}.` : "";
      const msg = st.level === MAX_LEVEL ? `Level ${MAX_LEVEL}! You can now prestige from your profile.${extra}` : `Level up! You're now Profile Level ${st.level}.${extra}`;
      void createNotification({ playerId: pid, type: "achievement_unlocked", message: msg });
    }
    await db.execute(sql`INSERT INTO profile_level_snap (player_id, level, prestige, xp) VALUES (${pid}, ${st.level}, ${st.prestige}, ${xp})
      ON CONFLICT (player_id) DO UPDATE SET level = EXCLUDED.level, prestige = EXCLUDED.prestige, xp = EXCLUDED.xp, updated_at = NOW()`);
  }
}

export function initializeProfileLevelScheduler() {
  const tick = async () => { try { await syncProfileLevels(); } catch (err) { logger.warn({ err }, "Profile level sync failed"); } };
  cron.schedule("17,47 * * * *", whenActive("profile-level", () => tick()));
  void tick();
}

/** One player's level: XP by source, level and prestige, and both reward ladders. */
export async function levelFor(pid: number) {
  await ensureProfileLevel();
  const c = (await xpCounts(pid)).get(pid) ?? {};
  const b = xpBreakdown(c);
  const st = levelState(b.total, (await prestigeOf(pid)).get(pid) ?? 0);
  const owned = new Set(levelUnlocks(st.level, st.prestige));
  const card = (r: typeof ALL_LEVEL_REWARDS[number]) => ({ id: r.id, name: r.name, category: r.category, rarity: r.rarity, color: r.color ?? null, glow: r.glow ?? null,
    gradient: r.gradient ?? null, iconKey: r.iconKey ?? null, level: r.level ?? null, prestige: r.prestige ?? null, owned: owned.has(r.id) });
  const next = st.prestige > 0 ? PRESTIGE_REWARDS.find(r => !owned.has(r.id)) : LEVEL_REWARDS.find(r => !owned.has(r.id));
  return {
    ...st, prestigeLabel: st.prestige ? roman(st.prestige) : null, xpPerPrestige: XP_PER_PRESTIGE,
    levelStartXp: st.prestige * XP_PER_PRESTIGE + xpForLevel(st.level),
    sources: b.rows.filter(r => r.xp > 0 || r.count > 0),
    allSources: b.rows.map(r => ({ key: r.key, label: r.label, each: r.each })),
    levelRewards: LEVEL_REWARDS.map(card), prestigeRewards: PRESTIGE_REWARDS.map(card),
    next: next ? card(next) : null,
  };
}

/** Prestige: only at Level 50, one step at a time. */
export async function prestigeUp(pid: number): Promise<{ error: string } | Awaited<ReturnType<typeof levelFor>>> {
  const cur = await levelFor(pid);
  if (!cur.canPrestige) return { error: cur.maxed ? "You're already at the top prestige." : `Reach Level ${MAX_LEVEL} to prestige.` };
  const r = await db.execute(sql`INSERT INTO profile_prestige (player_id, prestige) VALUES (${pid}, 1)
    ON CONFLICT (player_id) DO UPDATE SET prestige = profile_prestige.prestige + 1, updated_at = NOW() WHERE profile_prestige.prestige = ${cur.prestige}
    RETURNING prestige`);
  if (!r.rows.length) return { error: "Already done. Refresh to see it." };
  const now = Number((r.rows[0] as any).prestige);
  const got = await grant(pid, levelUnlocks(MAX_LEVEL, now));
  void createNotification({ playerId: pid, type: "achievement_unlocked",
    message: `Prestige ${roman(now)}! Back to Level 1 with a new star.${got.length ? ` Unlocked: ${rewardNames(got).join(", ")}.` : ""}` });
  const after = await levelFor(pid);
  await db.execute(sql`INSERT INTO profile_level_snap (player_id, level, prestige, xp) VALUES (${pid}, ${after.level}, ${after.prestige}, ${after.xp})
    ON CONFLICT (player_id) DO UPDATE SET level = EXCLUDED.level, prestige = EXCLUDED.prestige, xp = EXCLUDED.xp, updated_at = NOW()`);
  return after;
}

/** Level and prestige for many players at once (for chips on lists). */
export async function levelsOf(): Promise<Record<number, { level: number; prestige: number }>> {
  await ensureProfileLevel();
  return Object.fromEntries((await rows(sql`SELECT player_id, level, prestige FROM profile_level_snap`)).map(r => [Number(r.player_id), { level: Number(r.level), prestige: Number(r.prestige) }]));
}
