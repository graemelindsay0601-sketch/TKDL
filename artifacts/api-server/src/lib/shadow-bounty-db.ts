// Shadow Bounty storage: this week's target (fixed once picked), hunts, the claim, past winners.
// Rules live in shadow-bounty.ts.
import { shadowForPlay } from "../shadow/live-switch-db";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { buildProfile, UNLOCK_DARTS } from "./shadow-profile";
import { loggedDarts, unlockDarts } from "./shadow-profile-db";
import { entrants } from "./shadow-cup-db";
import { mondayOf } from "./community-roundup";
import { createNotification } from "./communityNotify";
import { BOUNTY_UNLOCK, checkRun, huntBlock, londonDay, pickTarget, simulateBountyLeg, verdict, type HuntBlock } from "./shadow-bounty";
import type { GhostLeg, GhostVerdict } from "./shadow-ghost-run";

let ready: Promise<void> | null = null;
export const ensureBounties = () => (ready ??= (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_bounties (
    week TEXT PRIMARY KEY,
    target_id INTEGER NOT NULL,
    target_name TEXT NOT NULL,
    target_avg REAL NOT NULL,
    claimed_by INTEGER,
    claimed_name TEXT,
    claim_darts INTEGER,
    target_darts INTEGER,
    claimed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_bounty_hunts (
    id SERIAL PRIMARY KEY,
    week TEXT NOT NULL,
    player_id INTEGER NOT NULL,
    day DATE NOT NULL,
    your_darts INTEGER NOT NULL,
    target_darts INTEGER NOT NULL,
    visits JSONB NOT NULL,
    verdict TEXT NOT NULL CHECK (verdict IN ('BEAT', 'TIED', 'LOST')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS shadow_bounty_hunts_week ON shadow_bounty_hunts (week, player_id)`);
  await db.execute(sql`INSERT INTO cosmetic_definitions (id, category, name, rarity, price, color, enabled, purchasable, sort_order)
    VALUES (${BOUNTY_UNLOCK.id}, ${BOUNTY_UNLOCK.category}, ${BOUNTY_UNLOCK.name}, ${BOUNTY_UNLOCK.rarity}, 0, ${BOUNTY_UNLOCK.color}, true, false, ${BOUNTY_UNLOCK.sortOrder})
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, rarity = EXCLUDED.rarity, color = EXCLUDED.color, purchasable = false`);
})().catch(e => { ready = null; throw e; }));

const rows = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rows as any[];
type Bounty = { week: string; targetId: number; targetName: string; targetAvg: number; claimedBy: number | null; claimedName: string | null; claimDarts: number | null; targetDarts: number | null; claimedAt: string | null };
const toBounty = (r: any): Bounty => ({ week: String(r.week), targetId: Number(r.target_id), targetName: String(r.target_name), targetAvg: Number(r.target_avg),
  claimedBy: r.claimed_by == null ? null : Number(r.claimed_by), claimedName: r.claimed_name ?? null, claimDarts: r.claim_darts == null ? null : Number(r.claim_darts),
  targetDarts: r.target_darts == null ? null : Number(r.target_darts), claimedAt: r.claimed_at ? new Date(r.claimed_at).toISOString() : null });

/** This week's bounty, picked the first time anyone looks and fixed for the week. Null if no Shadow is unlocked. */
export async function currentBounty(now = new Date()): Promise<Bounty | null> {
  await ensureBounties();
  const week = mondayOf(now);
  const have = (await rows(sql`SELECT * FROM shadow_bounties WHERE week = ${week}`))[0];
  if (have) return toBounty(have);
  const t = pickTarget(await entrants());
  if (!t) return null;
  await db.execute(sql`INSERT INTO shadow_bounties (week, target_id, target_name, target_avg) VALUES (${week}, ${t.playerId}, ${t.name}, ${Math.round(t.avg * 10) / 10}) ON CONFLICT (week) DO NOTHING`);
  return toBounty((await rows(sql`SELECT * FROM shadow_bounties WHERE week = ${week}`))[0]);
}

// The target's leg for a hunter: fixed per hunter per day, so a retry the same day faces the same leg.
const cache = new Map<string, GhostLeg>();
async function huntLeg(b: Bounty, hunterId: number, now: Date): Promise<GhostLeg> {
  const key = `bounty:${b.week}:${hunterId}:${londonDay(now)}`;
  let leg = cache.get(key);
  if (!leg) {
    const counts = await unlockDarts(b.targetId);
    const prof = buildProfile(await loggedDarts(b.targetId), "current");
    const thin = prof.scoringDist.reduce((n, x) => n + x.n, 0) < 60;
    const avg = thin ? (counts.practiceAvg ?? prof.computedAvg) : prof.computedAvg;
    leg = simulateBountyLeg(await shadowForPlay(b.targetId, { ...prof, computedAvg: avg, thin }), key);
    if (cache.size > 500) cache.clear();
    cache.set(key, leg);
  }
  return leg;
}

export async function bountyView(playerId: number, now = new Date()) {
  const counts = await unlockDarts(playerId);
  if (counts.total < UNLOCK_DARTS) return { locked: true as const, darts: counts.total, needed: UNLOCK_DARTS };
  const b = await currentBounty(now);
  if (!b) return { locked: false as const, bounty: null, block: null, hunters: 0, yourTries: 0, past: [] };
  const h = (await rows(sql`SELECT COUNT(DISTINCT player_id)::int hunters, COUNT(*) FILTER (WHERE player_id = ${playerId})::int mine, MIN(your_darts) FILTER (WHERE player_id = ${playerId})::int best
    FROM shadow_bounty_hunts WHERE week = ${b.week}`))[0];
  const past = (await rows(sql`SELECT * FROM shadow_bounties WHERE week < ${b.week} ORDER BY week DESC LIMIT 4`)).map(toBounty);
  return { locked: false as const, bounty: b, block: huntBlock(playerId, b), hunters: Number(h?.hunters ?? 0), yourTries: Number(h?.mine ?? 0),
    yourBest: h?.best == null ? null : Number(h.best), past };
}

export async function bountyLeg(playerId: number, now = new Date()): Promise<{ leg: GhostLeg; targetName: string } | { error: string; status: number }> {
  if ((await unlockDarts(playerId)).total < UNLOCK_DARTS) return { error: "Unlock your Shadow first", status: 403 };
  const b = await currentBounty(now);
  if (!b) return { error: "No bounty this week", status: 404 };
  const block = huntBlock(playerId, b);
  if (block) return { error: block === "OWN_SHADOW" ? "Your Shadow carries this week's bounty" : `${b.claimedName} has already claimed it`, status: 409 };
  return { leg: await huntLeg(b, playerId, now), targetName: b.targetName };
}

export async function recordHunt(playerId: number, visits: number[], lastDarts: number, now = new Date())
  : Promise<{ verdict: GhostVerdict; yourDarts: number; targetDarts: number; claimed: boolean; block?: HuntBlock } | { error: string; status: number }> {
  const t = await bountyLeg(playerId, now);
  if ("error" in t) return t;
  const check = checkRun(visits, lastDarts);
  if (!check.ok) return { error: check.error, status: 400 };
  const b = (await currentBounty(now))!;
  const v = verdict(check.darts, t.leg);
  await db.execute(sql`INSERT INTO shadow_bounty_hunts (week, player_id, day, your_darts, target_darts, visits, verdict)
    VALUES (${b.week}, ${playerId}, ${londonDay(now)}, ${check.darts}, ${t.leg.darts}, ${JSON.stringify(visits)}::jsonb, ${v})`);
  let claimed = false;
  if (v === "BEAT") {
    const name = String((await rows(sql`SELECT name FROM players WHERE id = ${playerId}`))[0]?.name ?? "Someone");
    // Only the first beat claims it: the update succeeds once.
    const won = await db.execute(sql`UPDATE shadow_bounties SET claimed_by = ${playerId}, claimed_name = ${name}, claim_darts = ${check.darts},
      target_darts = ${t.leg.finished ? t.leg.darts : null}, claimed_at = NOW() WHERE week = ${b.week} AND claimed_by IS NULL RETURNING week`);
    claimed = won.rows.length > 0;
    if (claimed) {
      await db.execute(sql`INSERT INTO player_cosmetics (player_id, cosmetic_id) SELECT ${playerId}, ${BOUNTY_UNLOCK.id}
        WHERE NOT EXISTS (SELECT 1 FROM player_cosmetics WHERE player_id = ${playerId} AND cosmetic_id = ${BOUNTY_UNLOCK.id})`);
      void createNotification({ playerId, type: "achievement_unlocked", message: `You claimed the Shadow Bounty on ${b.targetName}! Unlocked: the Bounty Hunter tag.` }).catch(() => {});
      void createNotification({ playerId: b.targetId, type: "shadow_duel", actorId: playerId, message: `${name} claimed the bounty on your Shadow in ${check.darts} darts.` }).catch(() => {});
    }
  }
  return { verdict: v, yourDarts: check.darts, targetDarts: t.leg.darts, claimed, ...(v === "BEAT" && !claimed ? { block: "CLAIMED" as const } : {}) };
}

/** Admin: remove a claim (hunts are entered on a keypad, so a claim can be wrong). The bounty opens again; the
 * Bounty Hunter tag goes too, unless that player claimed another bounty. Returns who lost it, if anyone. */
export async function voidClaim(week: string): Promise<{ removed: string | null }> {
  await ensureBounties();
  const b = (await rows(sql`SELECT * FROM shadow_bounties WHERE week = ${week}`))[0];
  if (!b || b.claimed_by == null) return { removed: null };
  const who = Number(b.claimed_by);
  await db.execute(sql`UPDATE shadow_bounties SET claimed_by = NULL, claimed_name = NULL, claim_darts = NULL, target_darts = NULL, claimed_at = NULL WHERE week = ${week}`);
  await db.execute(sql`DELETE FROM shadow_bounty_hunts WHERE week = ${week} AND player_id = ${who} AND verdict = 'BEAT'`);
  const other = (await rows(sql`SELECT 1 FROM shadow_bounties WHERE claimed_by = ${who} LIMIT 1`)).length > 0;
  if (!other) await db.execute(sql`DELETE FROM player_cosmetics WHERE player_id = ${who} AND cosmetic_id = ${BOUNTY_UNLOCK.id}`);
  return { removed: String(b.claimed_name) };
}
