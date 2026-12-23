// Rivalry moments (Rivalries part 3): every 15 minutes, compare each rivalry with how it looked last
// time and post to Off the Oche when the overall lead flips, a 3+ win streak snaps, or the pairing
// reaches a new level. Only pairings at Rivals or above count. The very first run just takes a
// snapshot (posts nothing), so switching it on is silent. Also grants the level and flip unlocks.
import { whenActive } from "./quiet-db";
import cron from "node-cron";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { logger } from "./logger";
import { createNotification } from "./communityNotify";
import { postHighlight } from "./community-highlights-db";
import { allRivalries, clearRivalryCache, type RivalryRow } from "./rivalries-db";
import { grantRivalReward } from "./rival-series-db";
import { rivalryMoments, levelRank, type PairSnap } from "../shared/darts-rules/rivalry-story";
import { levelName } from "../shared/darts-rules/rivalry-rules";
import { rivalRewardsOn } from "../shared/darts-rules/rival-series";

async function rows(q: ReturnType<typeof sql>): Promise<any[]> { return (await db.execute(q)).rows as any[]; }

let ready: Promise<unknown> | null = null;
const ensure = () => (ready ??= db.execute(sql`CREATE TABLE IF NOT EXISTS rivalry_snapshots (pair TEXT PRIMARY KEY, snap JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`).catch(e => { ready = null; throw e; }));

export const snapOf = (r: RivalryRow): PairSnap => ({
  leader: r.aWins > r.bWins ? r.aId : r.bWins > r.aWins ? r.bId : 0, aWins: r.aWins, bWins: r.bWins,
  streakId: r.streak?.id ?? null, streak: r.streak?.length ?? 0, level: r.level, meetings: r.meetings,
});

/** Keep the previous leader through a level score, so "flip" means the lead really changed hands. */
const carryLeader = (prev: PairSnap | undefined, now: PairSnap): PairSnap => (now.leader === 0 && prev?.leader ? { ...now, leader: prev.leader } : now);

export async function scanRivalryMoments() {
  await ensure();
  clearRivalryCache();
  const list = await allRivalries();
  const prevRows = await rows(sql`SELECT pair, snap FROM rivalry_snapshots`);
  const first = prevRows.length === 0;
  const prev = new Map(prevRows.map(r => [String(r.pair), r.snap as PairSnap]));
  for (const r of list) {
    const pair = `${r.aId}:${r.bId}`, before = prev.get(pair), now = carryLeader(before, snapOf(r));
    if (!first && r.level !== "sparring") {
      const name = (id: number) => (id === r.aId ? r.aName : r.bName);
      const other = (id: number) => (id === r.aId ? r.bId : r.aId);
      const score = (id: number) => `${id === r.aId ? r.aWins : r.bWins}–${id === r.aId ? r.bWins : r.aWins}`;
      for (const m of rivalryMoments(before, now)) {
        try {
          if (m.kind === "flip") {
            const lead = m.newLeader, lost = other(lead);
            for (const id of rivalRewardsOn("flip", 1)) await grantRivalReward(lead, id);
            await postHighlight({ key: `rv-flip:${pair}:${r.meetings}`, kind: "rivalry_moment", playerId: lead, players: [lead, lost], matchId: r.lastMatchId,
              link: `/h2h?p1=${lead}&p2=${lost}`, title: "LEAD CHANGES HANDS", line: `${name(lead)} now leads ${name(lost)} ${score(lead)} in their rivalry.`,
              stat: score(lead), statLabel: "head to head" });
            void createNotification({ playerId: lost, type: "callout", actorId: lead, message: `${name(lead)} has taken the lead in your rivalry, ${score(lead)}. Time to answer back.` });
          } else if (m.kind === "snap") {
            await postHighlight({ key: `rv-snap:${pair}:${r.meetings}`, kind: "rivalry_moment", playerId: m.breaker, players: [m.breaker, m.victim], matchId: r.lastMatchId,
              link: `/h2h?p1=${m.breaker}&p2=${m.victim}`, title: "STREAK SNAPPED", line: `${name(m.breaker)} ended ${name(m.victim)}'s ${m.ended}-game winning run in their rivalry.`,
              stat: m.ended, statLabel: "run ended" });
          } else {
            for (const id of [r.aId, r.bId]) for (const c of rivalRewardsOn("level", levelRank(m.level))) await grantRivalReward(id, c);
            await postHighlight({ key: `rv-level:${pair}:${m.level}`, kind: "rivalry_moment", playerId: r.aId, players: [r.aId, r.bId],
              link: `/h2h?p1=${r.aId}&p2=${r.bId}`, title: levelName(m.level).toUpperCase(), line: `${r.aName} and ${r.bName} are now ${levelName(m.level)} after ${r.meetings} meetings.`,
              stat: r.heat, statLabel: "heat" });
          }
        } catch (err) { logger.warn({ err, pair }, "Rivalry moment failed (non-fatal)"); }
      }
    }
    await db.execute(sql`INSERT INTO rivalry_snapshots (pair, snap) VALUES (${pair}, ${JSON.stringify(now)}::jsonb)
      ON CONFLICT (pair) DO UPDATE SET snap = EXCLUDED.snap, updated_at = NOW()`);
  }
}

/** Level unlocks for rivalries that were already Bitter/Arch before this shipped (the scan only sees new level-ups). */
export async function backfillLevelUnlocks() {
  for (const r of await allRivalries()) {
    const ids = rivalRewardsOn("level", levelRank(r.level));
    for (const pid of [r.aId, r.bId]) for (const id of ids) await grantRivalReward(pid, id);
  }
}

export function initializeRivalryMomentsScheduler() {
  const tick = async () => { try { await scanRivalryMoments(); } catch (err) { logger.warn({ err }, "Rivalry moments scan failed"); } };
  cron.schedule("3,18,33,48 * * * *", whenActive("rivalry-moments", () => tick()));
  void (async () => { try { await backfillLevelUnlocks(); } catch (err) { logger.warn({ err }, "Rivalry level backfill failed"); } await tick(); })();
}
