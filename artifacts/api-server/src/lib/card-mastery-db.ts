// Card Mastery (Profile rewards, part A). Rules in shared/darts-rules/card-mastery.ts.
// Every 30 minutes the peak overall for each player's four Player Cards is kept (it only goes up)
// and any mastery unlocks it has earned are granted. The very first run grants quietly (no
// notifications), so switching it on doesn't flood everyone's bell.
import { whenActive } from "./quiet-db";
import cron from "node-cron";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { logger } from "./logger";
import { createNotification } from "./communityNotify";
import { allPlayerCards } from "./player-card-db";
import { CARD_GAMES, type CardGame } from "../shared/darts-rules/player-ratings";
import { MASTERY_REWARDS, masteryUnlocks, peakBand } from "../shared/darts-rules/card-mastery";

async function rows(q: ReturnType<typeof sql>): Promise<any[]> { return (await db.execute(q)).rows as any[]; }

let ready: Promise<unknown> | null = null;
export const ensureCardMastery = () => (ready ??= (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS card_mastery (player_id INTEGER NOT NULL, game TEXT NOT NULL, peak_overall INTEGER NOT NULL,
    reached_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (player_id, game))`);
  for (const c of MASTERY_REWARDS) await db.execute(sql`INSERT INTO cosmetic_definitions (id, category, name, rarity, price, color, glow, gradient, enabled, purchasable, sort_order)
    VALUES (${c.id}, ${c.category}, ${c.name}, ${c.rarity}, 0, ${c.color ?? null}, ${c.glow ?? null}, ${c.gradient ?? null}, true, false, 250)
    ON CONFLICT (id) DO UPDATE SET category = EXCLUDED.category, name = EXCLUDED.name, rarity = EXCLUDED.rarity, color = EXCLUDED.color, glow = EXCLUDED.glow,
      gradient = EXCLUDED.gradient, purchasable = false`);
})().catch(e => { ready = null; throw e; }));

type Peaks = Partial<Record<CardGame, number>>;
async function peaksOf(pid?: number): Promise<Map<number, Peaks>> {
  const list = await rows(pid == null ? sql`SELECT player_id, game, peak_overall FROM card_mastery` : sql`SELECT player_id, game, peak_overall FROM card_mastery WHERE player_id = ${pid}`);
  const m = new Map<number, Peaks>();
  for (const r of list) { const p = m.get(Number(r.player_id)) ?? {}; p[r.game as CardGame] = Number(r.peak_overall); m.set(Number(r.player_id), p); }
  return m;
}

export async function syncCardMastery() {
  await ensureCardMastery();
  const quiet = Number((await rows(sql`SELECT COUNT(*)::int n FROM card_mastery`))[0].n) === 0;
  for (const p of await allPlayerCards()) {
    for (const g of CARD_GAMES) {
      const c = p.cards[g];
      if (!c) continue;
      await db.execute(sql`INSERT INTO card_mastery (player_id, game, peak_overall) VALUES (${p.playerId}, ${g}, ${c.overall})
        ON CONFLICT (player_id, game) DO UPDATE SET peak_overall = EXCLUDED.peak_overall, reached_at = NOW() WHERE card_mastery.peak_overall < EXCLUDED.peak_overall`);
    }
  }
  const peaks = await peaksOf();
  for (const [pid, pk] of peaks) {
    for (const id of masteryUnlocks(pk)) {
      const g = await db.execute(sql`INSERT INTO player_cosmetics (player_id, cosmetic_id) SELECT ${pid}, ${id}
        WHERE NOT EXISTS (SELECT 1 FROM player_cosmetics WHERE player_id = ${pid} AND cosmetic_id = ${id}) RETURNING cosmetic_id`);
      if (g.rows.length && !quiet) {
        const r = MASTERY_REWARDS.find(x => x.id === id);
        void createNotification({ playerId: pid, type: "achievement_unlocked", message: `Card Mastery: ${r?.name ?? id} unlocked. ${r?.category === "PLAYER_CARD_FINISH" ? "Your card wears it automatically." : "Equip it from your cosmetics."}` });
      }
    }
  }
}

export function initializeCardMasteryScheduler() {
  const tick = async () => { try { await syncCardMastery(); } catch (err) { logger.warn({ err }, "Card mastery sync failed"); } };
  cron.schedule("11,41 * * * *", whenActive("card-mastery", () => tick()));
  void tick();
}

/** One player's mastery: peak per card and the band it earned. */
export async function masteryFor(pid: number) {
  await ensureCardMastery();
  const pk = (await peaksOf(pid)).get(pid) ?? {};
  return {
    peaks: Object.fromEntries(CARD_GAMES.map(g => [g, pk[g] == null ? null : { overall: pk[g]!, band: peakBand(pk[g]!) }])),
    unlocked: masteryUnlocks(pk),
  };
}
