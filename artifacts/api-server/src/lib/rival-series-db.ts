// Declared rivals + season series (Rivalries part 2). Rules in shared/darts-rules/rival-series.ts.
// The score is never stored: it's counted from singles league matches between the pair since the
// rival accepted, inside the season. Settling (grants, moment, notifications) happens once.
import { whenActive } from "./quiet-db";
import cron from "node-cron";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { logger } from "./logger";
import { createNotification } from "./communityNotify";
import { postHighlight } from "./community-highlights-db";
import { PENDING_DAYS, RIVAL_REWARDS, SERIES_TARGET, rivalRewardsFor, seriesOutcome, type SeriesStatus } from "../shared/darts-rules/rival-series";

async function rows(q: ReturnType<typeof sql>): Promise<any[]> { return (await db.execute(q)).rows as any[]; }

let ready: Promise<unknown> | null = null;
export const ensureRivalSeries = () => (ready ??= (async () => {
  for (const c of RIVAL_REWARDS) await db.execute(sql`INSERT INTO cosmetic_definitions (id, category, name, rarity, price, color, glow, gradient, icon_key, enabled, purchasable, sort_order)
    VALUES (${c.id}, ${c.category}, ${c.name}, ${c.rarity}, 0, ${c.color ?? null}, ${c.glow ?? null}, ${c.gradient ?? null}, ${c.iconKey ?? null}, true, false, 245)
    ON CONFLICT (id) DO UPDATE SET category = EXCLUDED.category, name = EXCLUDED.name, rarity = EXCLUDED.rarity, color = EXCLUDED.color, glow = EXCLUDED.glow,
      gradient = EXCLUDED.gradient, icon_key = EXCLUDED.icon_key, purchasable = false`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS rival_series (id SERIAL PRIMARY KEY, season_id INTEGER NOT NULL, challenger_id INTEGER NOT NULL, rival_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', message TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), accepted_at TIMESTAMPTZ, settled_at TIMESTAMPTZ, winner_id INTEGER,
    challenger_wins INTEGER, rival_wins INTEGER)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS rival_series_season ON rival_series (season_id, status)`);
})().catch(e => { ready = null; throw e; }));

const currentSeason = async () => (await rows(sql`SELECT id, name FROM seasons WHERE is_active = true AND COALESCE(league_type, 'singles') = 'singles' ORDER BY id DESC LIMIT 1`))[0] ?? null;
const nameOf = async (id: number) => String((await rows(sql`SELECT name FROM players WHERE id = ${id}`))[0]?.name ?? "Someone");

/** Live score from matches (singles only, from acceptance, in that season). */
async function scoreOf(s: any) {
  const r = (await rows(sql`SELECT
      COUNT(*) FILTER (WHERE winner_id = ${s.challenger_id})::int cw, COUNT(*) FILTER (WHERE winner_id = ${s.rival_id})::int rw,
      json_agg(json_build_object('id', id, 'w', winner_id, 'at', played_at) ORDER BY played_at) games
    FROM matches WHERE season_id = ${s.season_id} AND game_type !~* '^(team_|multi_killer$|killer_[0-9]+player$)' AND played_at >= ${s.accepted_at}
      AND ((winner_id = ${s.challenger_id} AND loser_id = ${s.rival_id}) OR (winner_id = ${s.rival_id} AND loser_id = ${s.challenger_id}))`))[0];
  return { challengerWins: Number(r?.cw ?? 0), rivalWins: Number(r?.rw ?? 0), games: (r?.games ?? []) as { id: number; w: number; at: string }[] };
}

/** Give a rivalry unlock once (never twice, never taken back) and tell the player. */
export async function grantRivalReward(pid: number, id: string) {
  await ensureRivalSeries();
  const g = await db.execute(sql`INSERT INTO player_cosmetics (player_id, cosmetic_id) SELECT ${pid}, ${id}
    WHERE NOT EXISTS (SELECT 1 FROM player_cosmetics WHERE player_id = ${pid} AND cosmetic_id = ${id}) RETURNING cosmetic_id`);
  if (g.rows.length) void createNotification({ playerId: pid, type: "achievement_unlocked", message: `Rivalry unlock: ${RIVAL_REWARDS.find(r => r.id === id)?.name ?? id}.` });
}

/** Settle any series that's been decided (or whose season has ended); lapse old pending ones. */
export async function settleSeries() {
  await ensureRivalSeries();
  await db.execute(sql`UPDATE rival_series SET status = 'expired', settled_at = NOW() WHERE status = 'pending'
    AND (created_at < NOW() - ${PENDING_DAYS} * INTERVAL '1 day' OR season_id NOT IN (SELECT id FROM seasons WHERE is_active = true))`);
  const live = await rows(sql`SELECT r.*, s.is_active season_live FROM rival_series r JOIN seasons s ON s.id = r.season_id WHERE r.status = 'active'`);
  for (const s of live) {
    const sc = await scoreOf(s);
    const out = seriesOutcome(sc, !s.season_live);
    if (!out.done) continue;
    const winnerId = out.winner === "challenger" ? Number(s.challenger_id) : out.winner === "rival" ? Number(s.rival_id) : null;
    // Claim the settle so two runs can't both pay out.
    const claim = await db.execute(sql`UPDATE rival_series SET status = ${winnerId ? "won" : "drawn"}, settled_at = NOW(), winner_id = ${winnerId},
      challenger_wins = ${sc.challengerWins}, rival_wins = ${sc.rivalWins} WHERE id = ${s.id} AND status = 'active' RETURNING id`);
    if (!claim.rows.length) continue;
    const [cn, rn] = await Promise.all([nameOf(Number(s.challenger_id)), nameOf(Number(s.rival_id))]);
    const score = `${Math.max(sc.challengerWins, sc.rivalWins)}–${Math.min(sc.challengerWins, sc.rivalWins)}`;
    try {
      if (winnerId) {
        const loserId = winnerId === Number(s.challenger_id) ? Number(s.rival_id) : Number(s.challenger_id);
        const [wn, ln] = winnerId === Number(s.challenger_id) ? [cn, rn] : [rn, cn];
        const won = Number((await rows(sql`SELECT COUNT(*)::int n FROM rival_series WHERE winner_id = ${winnerId}`))[0].n);
        for (const id of rivalRewardsFor(won)) await grantRivalReward(winnerId, id);
        void createNotification({ playerId: winnerId, type: "callout", actorId: loserId, message: `You won the season series against ${ln}, ${score}.` });
        void createNotification({ playerId: loserId, type: "callout", actorId: winnerId, message: `${wn} won your season series, ${score}. There's always next season.` });
        await postHighlight({ key: `rival-series:${s.id}`, kind: "rival_series", playerId: winnerId, players: [winnerId, loserId], link: `/rivalries`,
          title: "RIVALRY SETTLED", line: `${wn} won the season series against declared rival ${ln}, ${score}.`, stat: Math.max(sc.challengerWins, sc.rivalWins), statLabel: "series wins" });
      } else {
        for (const [a, b] of [[Number(s.challenger_id), rn], [Number(s.rival_id), cn]] as [number, string][])
          void createNotification({ playerId: a, type: "callout", message: `Your season series with ${b} finished level, ${sc.challengerWins}–${sc.rivalWins}.` });
      }
    } catch (err) { logger.warn({ err }, "Rival series settle extras failed (non-fatal)"); }
  }
}

export function initializeRivalSeriesScheduler() {
  const tick = async () => { try { await settleSeries(); } catch (err) { logger.warn({ err }, "Rival series settle failed"); } };
  cron.schedule("*/15 * * * *", whenActive("rival-series", () => tick()));
  void tick();
}

const seriesOut = async (s: any) => {
  const [cn, rn] = await Promise.all([nameOf(Number(s.challenger_id)), nameOf(Number(s.rival_id))]);
  const sc = s.status === "active" ? await scoreOf(s) : { challengerWins: Number(s.challenger_wins ?? 0), rivalWins: Number(s.rival_wins ?? 0), games: [] };
  return { id: Number(s.id), status: s.status as SeriesStatus, challengerId: Number(s.challenger_id), challenger: cn, rivalId: Number(s.rival_id), rival: rn,
    message: s.message ?? null, createdAt: s.created_at, acceptedAt: s.accepted_at, winnerId: s.winner_id == null ? null : Number(s.winner_id),
    challengerWins: sc.challengerWins, rivalWins: sc.rivalWins, games: sc.games, target: SERIES_TARGET };
};

/** This season's series for the hub: live and settled. */
export async function seasonSeries() {
  await ensureRivalSeries();
  await settleSeries();
  const season = await currentSeason();
  if (!season) return { season: null, series: [] };
  const list = await rows(sql`SELECT * FROM rival_series WHERE season_id = ${season.id} AND status IN ('active', 'won', 'drawn') ORDER BY status = 'active' DESC, accepted_at DESC`);
  return { season: { id: Number(season.id), name: String(season.name) }, series: await Promise.all(list.map(seriesOut)) };
}

/** A player's own declared-rival state for this season. */
export async function mySeries(pid: number) {
  await ensureRivalSeries();
  await settleSeries();
  const season = await currentSeason();
  if (!season) return { season: null, mine: null, incoming: [], outgoing: [], busy: [] as number[] };
  const all = await rows(sql`SELECT * FROM rival_series WHERE season_id = ${season.id} AND (challenger_id = ${pid} OR rival_id = ${pid}) ORDER BY created_at DESC`);
  const mine = all.find(s => ["active", "won", "drawn"].includes(s.status));
  // Players already in a series this season can't take another.
  const busy = (await rows(sql`SELECT challenger_id a, rival_id b FROM rival_series WHERE season_id = ${season.id} AND status IN ('active', 'won', 'drawn')`))
    .flatMap(r => [Number(r.a), Number(r.b)]);
  return {
    season: { id: Number(season.id), name: String(season.name) },
    mine: mine ? await seriesOut(mine) : null,
    incoming: await Promise.all(all.filter(s => s.status === "pending" && Number(s.rival_id) === pid).map(seriesOut)),
    outgoing: await Promise.all(all.filter(s => s.status === "pending" && Number(s.challenger_id) === pid).map(seriesOut)),
    busy: [...new Set(busy)],
  };
}

export async function declareRival(pid: number, b: any) {
  await ensureRivalSeries();
  const season = await currentSeason();
  if (!season) return { error: "There's no singles season running" };
  const rivalId = Number(b?.rivalId);
  if (!Number.isInteger(rivalId) || rivalId === pid) return { error: "Pick someone else" };
  const target = (await rows(sql`SELECT status, is_active FROM players WHERE id = ${rivalId}`))[0];
  if (!target || target.status === "INACTIVE" || target.is_active === false) return { error: "That player isn't active" };
  const taken = await rows(sql`SELECT challenger_id, rival_id FROM rival_series WHERE season_id = ${season.id} AND status IN ('active', 'won', 'drawn')
    AND (challenger_id IN (${pid}, ${rivalId}) OR rival_id IN (${pid}, ${rivalId}))`);
  if (taken.some(t => Number(t.challenger_id) === pid || Number(t.rival_id) === pid)) return { error: "You've already got a rival this season" };
  if (taken.length) return { error: "They've already got a rival this season" };
  const pending = await rows(sql`SELECT 1 FROM rival_series WHERE season_id = ${season.id} AND status = 'pending' AND challenger_id = ${pid}`);
  if (pending.length) return { error: "You're already waiting on an answer" };
  const msg = typeof b?.message === "string" ? b.message.trim().slice(0, 100) || null : null;
  const id = Number((await rows(sql`INSERT INTO rival_series (season_id, challenger_id, rival_id, message) VALUES (${season.id}, ${pid}, ${rivalId}, ${msg}) RETURNING id`))[0].id);
  void createNotification({ playerId: rivalId, type: "callout", actorId: pid, entityId: id, entityType: "rival_series",
    message: `${await nameOf(pid)} has named you their rival for ${season.name}: first to ${SERIES_TARGET} wins between you.${msg ? ` "${msg}"` : ""} Accept it on the Rivalries page.` });
  return { id };
}

export async function answerRival(pid: number, id: number, accept: boolean) {
  await ensureRivalSeries();
  const s = (await rows(sql`SELECT * FROM rival_series WHERE id = ${id}`))[0];
  if (!s || Number(s.rival_id) !== pid) return { error: "Not yours to answer" };
  if (s.status !== "pending") return { error: "That's already been answered" };
  if (accept) {
    const taken = await rows(sql`SELECT 1 FROM rival_series WHERE season_id = ${s.season_id} AND status IN ('active', 'won', 'drawn')
      AND (challenger_id IN (${pid}, ${s.challenger_id}) OR rival_id IN (${pid}, ${s.challenger_id}))`);
    if (taken.length) return { error: "One of you already has a rival this season" };
  }
  const upd = await db.execute(sql`UPDATE rival_series SET status = ${accept ? "active" : "declined"}, accepted_at = ${accept ? sql`NOW()` : null}
    ${accept ? sql`` : sql`, settled_at = NOW()`} WHERE id = ${id} AND status = 'pending' RETURNING id`);
  if (!upd.rows.length) return { error: "That's already been answered" };
  if (accept) {
    // Any other declarations involving either of them lapse.
    await db.execute(sql`UPDATE rival_series SET status = 'cancelled', settled_at = NOW() WHERE season_id = ${s.season_id} AND status = 'pending'
      AND id <> ${id} AND (challenger_id IN (${pid}, ${s.challenger_id}) OR rival_id IN (${pid}, ${s.challenger_id}))`);
  }
  void createNotification({ playerId: Number(s.challenger_id), type: "callout", actorId: pid, entityId: id, entityType: "rival_series",
    message: accept ? `${await nameOf(pid)} accepted. Your season series is on: first to ${SERIES_TARGET} wins.` : `${await nameOf(pid)} turned down your rivalry. Pick someone else.` });
  return { ok: true };
}
