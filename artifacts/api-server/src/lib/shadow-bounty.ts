/**
 * Shadow Bounty (pure, unit-tested): each week the strongest Shadow carries a bounty. Race it over one
 * leg of 501 (same planner and checks as Ghost Run); the first player to finish in fewer darts claims
 * it, takes the earned-only Bounty Hunter tag, and their name stays on the bounty until next week.
 */
export { simulateGhostLeg as simulateBountyLeg, checkRun, verdict, londonDay } from "./shadow-ghost-run.ts";

export const BOUNTY_UNLOCK = { id: "tag-sh-bounty-hunter", category: "LEADERBOARD_TAG", name: "BOUNTY HUNTER", rarity: "EPIC", color: "#f59e0b", sortOrder: 223 };
export const BOUNTY_EARNED_BY: Record<string, string> = { [BOUNTY_UNLOCK.id]: "First to beat the week's Shadow Bounty" };

/** The week's target: the Shadow with the highest average (ties: the longest-standing player). */
export function pickTarget<T extends { playerId: number; avg: number }>(entrants: T[]): T | null {
  let best: T | null = null;
  for (const e of entrants) {
    if (!Number.isFinite(e.avg)) continue;
    if (!best || e.avg > best.avg || (e.avg === best.avg && e.playerId < best.playerId)) best = e;
  }
  return best;
}

export type HuntBlock = "OWN_SHADOW" | "CLAIMED" | null;
/** Why this player can't hunt the bounty right now, if they can't. */
export function huntBlock(playerId: number, bounty: { targetId: number; claimedBy: number | null }): HuntBlock {
  if (bounty.targetId === playerId) return "OWN_SHADOW";
  if (bounty.claimedBy != null) return "CLAIMED";
  return null;
}
