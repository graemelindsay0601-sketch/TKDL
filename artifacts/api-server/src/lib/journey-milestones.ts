// Profile 2.0 "Story": match milestones for the Career journey timeline (first win, first 180,
// 50th match, first cricket win, giant-killings…). Pure, so it's unit-tested.
import { cardGameOf, CARD_GAME_NAME } from "../shared/darts-rules/player-ratings.ts";

export type MilestoneMatch = {
  winnerId: number; loserId: number; winnerName: string; loserName: string; gameType: string; playedAt: Date | string;
  eloChange: number; winner180s: number | null; loser180s: number | null; winnerDarts: number | null;
};
export type Milestone = { date: Date | string; type: "milestone"; title: string; description?: string; icon: string };

const MATCH_COUNTS = [10, 50, 100, 250, 500, 1000];
const WIN_COUNTS = [10, 25, 50, 100, 250, 500];
const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 10 > 3 || [11, 12, 13].includes(n % 100) ? 0 : n % 10]}`;

/** `matches` oldest first. */
export function matchMilestones(id: number, matches: MilestoneMatch[]): Milestone[] {
  const out: Milestone[] = [];
  let played = 0, wins = 0, total180 = 0, run = 0, bestRun = 0;
  const firstWinIn = new Set<string>();
  let first180 = false, firstGiant = false, firstFast = false;
  for (const m of matches) {
    const won = m.winnerId === id;
    const opp = won ? m.loserName : m.winnerName;
    played++;
    if (MATCH_COUNTS.includes(played)) out.push({ date: m.playedAt, type: "milestone", icon: "🎯", title: `${ordinal(played)} league match`, description: `vs ${opp}` });
    if (won) {
      wins++;
      if (wins === 1) out.push({ date: m.playedAt, type: "milestone", icon: "🩸", title: "First league win", description: `Beat ${opp}` });
      else if (WIN_COUNTS.includes(wins)) out.push({ date: m.playedAt, type: "milestone", icon: "🏅", title: `${wins} league wins`, description: `Number ${wins} came against ${opp}` });
      const g = cardGameOf(m.gameType);
      if (g && g !== "501" && !firstWinIn.has(g) && wins > 1) out.push({ date: m.playedAt, type: "milestone", icon: "✨", title: `First ${CARD_GAME_NAME[g]} win`, description: `Beat ${opp}` });
      if (g) firstWinIn.add(g);
      if (!firstGiant && m.eloChange >= 24) { firstGiant = true; out.push({ date: m.playedAt, type: "milestone", icon: "⚔️", title: "First giant-killing", description: `Beat ${opp} for +${m.eloChange} ELO` }); }
      if (!firstFast && cardGameOf(m.gameType) === "501" && m.winnerDarts && m.winnerDarts <= 21) { firstFast = true; out.push({ date: m.playedAt, type: "milestone", icon: "⚡", title: "First 501 in 21 darts or fewer", description: `${m.winnerDarts} darts vs ${opp}` }); }
      run++;
      if (run > bestRun && [5, 10, 15, 20].includes(run)) out.push({ date: m.playedAt, type: "milestone", icon: "🔥", title: `${run}-match winning run`, description: `Kept going against ${opp}` });
      bestRun = Math.max(bestRun, run);
    } else run = 0;
    const my180 = (won ? m.winner180s : m.loser180s) ?? 0;
    if (my180 > 0) {
      if (!first180) { first180 = true; out.push({ date: m.playedAt, type: "milestone", icon: "💯", title: "First 180", description: `vs ${opp}` }); }
      const before = total180; total180 += my180;
      for (const n of [10, 25, 50, 100]) if (before < n && total180 >= n) out.push({ date: m.playedAt, type: "milestone", icon: "💯", title: `${n} league 180s`, description: `Reached against ${opp}` });
    }
  }
  return out;
}
