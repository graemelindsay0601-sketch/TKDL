// Season Awards. Rules in shared/darts-rules/season-awards.ts. When a singles season closes, the
// scheduler settles its awards (winners and nominees are kept, so the ceremony on TKDL LIVE always
// shows the same result), grants the exclusive rewards and tells the winners. The first run backfills
// every past season quietly (no notifications). The season in progress shows a live "awards race".
import { whenActive } from "./quiet-db";
import cron from "node-cron";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { logger } from "./logger";
import { createNotification } from "./communityNotify";
import { AWARD_DEFS, SEASON_AWARD_REWARDS, seasonAwards, seasonAwardUnlocks, type Award, type AwardMatch } from "../shared/darts-rules/season-awards";

async function rows(q: ReturnType<typeof sql>): Promise<any[]> { return (await db.execute(q)).rows as any[]; }
const SINGLES = sql`game_type !~* '^(team_|multi_killer$|killer_[0-9]+player$)'`;

let ready: Promise<unknown> | null = null;
export const ensureSeasonAwards = () => (ready ??= (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS season_awards (season_id INTEGER NOT NULL, award_key TEXT NOT NULL, player_id INTEGER NOT NULL,
    is_winner BOOLEAN NOT NULL DEFAULT FALSE, rank INTEGER NOT NULL DEFAULT 1, value DOUBLE PRECISION NOT NULL DEFAULT 0, stat TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (season_id, award_key, player_id))`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS season_awards_settled (season_id INTEGER PRIMARY KEY, settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  for (const c of SEASON_AWARD_REWARDS) await db.execute(sql`INSERT INTO cosmetic_definitions (id, category, name, rarity, price, color, glow, gradient, icon_key, enabled, purchasable, sort_order)
    VALUES (${c.id}, ${c.category}, ${c.name}, ${c.rarity}, 0, ${c.color ?? null}, ${c.glow ?? null}, ${c.gradient ?? null}, ${c.iconKey ?? null}, true, false, 255)
    ON CONFLICT (id) DO UPDATE SET category = EXCLUDED.category, name = EXCLUDED.name, rarity = EXCLUDED.rarity, color = EXCLUDED.color, glow = EXCLUDED.glow,
      gradient = EXCLUDED.gradient, icon_key = EXCLUDED.icon_key, purchasable = false`);
})().catch(e => { ready = null; throw e; }));

type SeasonRow = { id: number; name: string; isActive: boolean; leagueType: string; championId: number | null };
async function seasonRow(id: number): Promise<SeasonRow | null> {
  const r = (await rows(sql`SELECT id, name, is_active, league_type, champion_id FROM seasons WHERE id = ${id}`))[0];
  if (!r) return null;
  let championId = r.champion_id == null ? null : Number(r.champion_id);
  if (championId == null && !r.is_active) {
    const c = (await rows(sql`SELECT player_id FROM season_standings WHERE season_id = ${id} AND is_champion LIMIT 1`))[0];
    championId = c ? Number(c.player_id) : null;
  }
  return { id: Number(r.id), name: String(r.name), isActive: !!r.is_active, leagueType: String(r.league_type ?? "singles"), championId };
}

/** Work the awards out from the season's matches (nothing saved). */
async function compute(s: SeasonRow): Promise<Award[]> {
  const ms = await rows(sql`SELECT winner_id, loser_id, stake, was_upset_win, elo_change, played_at, winner_180s, loser_180s, winner_100s, loser_100s,
    winner_140s, loser_140s, winner_170s, loser_170s, winner_checkout_attempts, winner_checkout_hits, loser_checkout_attempts, loser_checkout_hits
    FROM matches WHERE season_id = ${s.id} AND ${SINGLES}`);
  const n = (v: unknown) => (v == null ? 0 : Number(v));
  const nn = (v: unknown) => (v == null ? null : Number(v));
  const matches: AwardMatch[] = ms.map(m => ({
    winnerId: Number(m.winner_id), loserId: Number(m.loser_id), stake: n(m.stake), upset: !!m.was_upset_win, eloChange: n(m.elo_change),
    playedAt: new Date(m.played_at).toISOString(), w180: n(m.winner_180s), l180: n(m.loser_180s), w100: n(m.winner_100s), l100: n(m.loser_100s),
    w140: n(m.winner_140s), l140: n(m.loser_140s), w170: n(m.winner_170s), l170: n(m.loser_170s),
    wCoA: nn(m.winner_checkout_attempts), wCoH: nn(m.winner_checkout_hits), lCoA: nn(m.loser_checkout_attempts), lCoH: nn(m.loser_checkout_hits),
  }));
  const names: Record<number, string> = Object.fromEntries((await rows(sql`SELECT id, name FROM players`)).map(p => [Number(p.id), String(p.name)]));
  // A live season has no champion yet.
  return seasonAwards({ matches, names, championId: s.isActive ? null : s.championId });
}

/** Saved awards for a settled season, in the award order. */
async function saved(seasonId: number): Promise<Award[]> {
  const list = await rows(sql`SELECT a.award_key, a.player_id, a.is_winner, a.rank, a.value, a.stat, p.name FROM season_awards a
    LEFT JOIN players p ON p.id = a.player_id WHERE a.season_id = ${seasonId} ORDER BY a.rank, a.player_id`);
  return AWARD_DEFS.map(d => {
    const r = list.filter(x => x.award_key === d.key);
    if (!r.length) return null;
    const nom = (x: any) => ({ playerId: Number(x.player_id), name: String(x.name ?? "Former player"), value: Number(x.value), stat: String(x.stat) });
    return { key: d.key, title: d.title, blurb: d.blurb, icon: d.icon, winners: r.filter(x => x.is_winner).map(nom), nominees: r.map(nom) };
  }).filter((a): a is Award => !!a);
}

async function grantFor(pid: number, quiet: boolean, why?: string) {
  const won = (await rows(sql`SELECT award_key FROM season_awards WHERE player_id = ${pid} AND is_winner`)).map(r => String(r.award_key));
  const nominated = (await rows(sql`SELECT 1 FROM season_awards WHERE player_id = ${pid} LIMIT 1`)).length > 0;
  const got: string[] = [];
  for (const id of seasonAwardUnlocks(won, nominated)) {
    const g = await db.execute(sql`INSERT INTO player_cosmetics (player_id, cosmetic_id) SELECT ${pid}, ${id}
      WHERE NOT EXISTS (SELECT 1 FROM player_cosmetics WHERE player_id = ${pid} AND cosmetic_id = ${id}) RETURNING cosmetic_id`);
    if (g.rows.length) got.push(SEASON_AWARD_REWARDS.find(r => r.id === id)?.name ?? id);
  }
  if (!quiet && why) void createNotification({ playerId: pid, type: "achievement_unlocked", message: `${why}${got.length ? ` Unlocked: ${got.join(", ")}.` : ""}` });
}

/** Settle every closed singles season that hasn't been yet. */
export async function settleSeasonAwards() {
  await ensureSeasonAwards();
  const quiet = Number((await rows(sql`SELECT COUNT(*)::int n FROM season_awards_settled`))[0].n) === 0;
  const todo = await rows(sql`SELECT s.id FROM seasons s WHERE NOT s.is_active AND COALESCE(s.league_type, 'singles') = 'singles'
    AND NOT EXISTS (SELECT 1 FROM season_awards_settled x WHERE x.season_id = s.id) ORDER BY s.id`);
  for (const t of todo) {
    const s = await seasonRow(Number(t.id));
    if (!s) continue;
    const awards = await compute(s);
    const players = new Map<number, string[]>();
    for (const a of awards) {
      const winners = new Set(a.winners.map(w => w.playerId));
      for (const [i, n] of a.nominees.entries()) {
        await db.execute(sql`INSERT INTO season_awards (season_id, award_key, player_id, is_winner, rank, value, stat)
          VALUES (${s.id}, ${a.key}, ${n.playerId}, ${winners.has(n.playerId)}, ${i + 1}, ${n.value}, ${n.stat}) ON CONFLICT DO NOTHING`);
        if (!players.has(n.playerId)) players.set(n.playerId, []);
        if (winners.has(n.playerId)) players.get(n.playerId)!.push(a.title);
      }
    }
    await db.execute(sql`INSERT INTO season_awards_settled (season_id) VALUES (${s.id}) ON CONFLICT DO NOTHING`);
    for (const [pid, titles] of players) {
      const why = titles.length ? `Season Awards (${s.name}): you won ${titles.join(", ")}! The ceremony is on TKDL LIVE.`
        : `Season Awards (${s.name}): you were nominated! The ceremony is on TKDL LIVE.`;
      await grantFor(pid, quiet, why);
    }
  }
}

/** One-off: settled seasons keep their winners, but the Winning Machine ("1 wins") and Rivalry ("4–0" with no
 *  name, read wrongly on the losing player's card) lines are rewritten in the current wording. Only the text changes. */
export async function refreshSeasonAwardWording() {
  await ensureSeasonAwards();
  for (const t of await rows(sql`SELECT season_id FROM season_awards_settled ORDER BY season_id`)) {
    const s = await seasonRow(Number(t.season_id));
    if (!s) continue;
    for (const a of (await compute(s)).filter(x => x.key === "wins" || x.key === "rivalry")) {
      for (const n of a.nominees) await db.execute(sql`UPDATE season_awards SET stat = ${n.stat}
        WHERE season_id = ${s.id} AND award_key = ${a.key} AND player_id = ${n.playerId} AND value = ${n.value}`);
    }
  }
}

export function initializeSeasonAwardsScheduler() {
  const tick = async () => { try { await settleSeasonAwards(); } catch (err) { logger.warn({ err }, "Season awards settle failed"); } };
  cron.schedule("23 * * * *", whenActive("season-awards", () => tick()));
  void tick();
}

/** Awards for one season: saved ones once settled, otherwise worked out now (a live "race" for the current season). */
export async function awardsForSeason(id: number) {
  await ensureSeasonAwards();
  const s = await seasonRow(id);
  if (!s) return null;
  const settled = (await rows(sql`SELECT 1 FROM season_awards_settled WHERE season_id = ${id}`)).length > 0;
  const awards = settled ? await saved(id) : s.leagueType === "singles" ? await compute(s) : [];
  return { season: { id: s.id, name: s.name, isActive: s.isActive }, provisional: !settled, awards };
}

/** Closed singles seasons that have awards, newest first, plus the live one. */
export async function awardSeasons() {
  await ensureSeasonAwards();
  return (await rows(sql`SELECT s.id, s.name, s.is_active, (x.season_id IS NOT NULL) settled FROM seasons s LEFT JOIN season_awards_settled x ON x.season_id = s.id
    WHERE COALESCE(s.league_type, 'singles') = 'singles' AND (s.is_active OR EXISTS (SELECT 1 FROM season_awards a WHERE a.season_id = s.id)) ORDER BY s.id DESC`))
    .map(r => ({ id: Number(r.id), name: String(r.name), isActive: !!r.is_active, settled: !!r.settled }));
}

/** One player's awards and nominations. */
export async function playerSeasonAwards(pid: number) {
  await ensureSeasonAwards();
  const list = await rows(sql`SELECT a.season_id, s.name season_name, a.award_key, a.is_winner, a.stat FROM season_awards a JOIN seasons s ON s.id = a.season_id
    WHERE a.player_id = ${pid} ORDER BY a.season_id DESC, a.rank`);
  const def = Object.fromEntries(AWARD_DEFS.map(d => [d.key, d]));
  const items = list.map(r => ({ seasonId: Number(r.season_id), seasonName: String(r.season_name), key: String(r.award_key), title: def[r.award_key]?.title ?? r.award_key,
    icon: def[r.award_key]?.icon ?? "award", color: def[r.award_key]?.color ?? "#ffd24a", won: !!r.is_winner, stat: String(r.stat) }));
  return { won: items.filter(i => i.won), nominations: items.filter(i => !i.won).length, total: items.filter(i => i.won).length };
}
