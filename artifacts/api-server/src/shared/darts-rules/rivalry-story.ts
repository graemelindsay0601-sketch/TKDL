// Rivalries part 3: the story of one pairing (tale of the tape extras, biggest wins, streaks) and
// the "moments" worth posting when a rivalry changes (lead flips, a long streak snaps, a level up).
import type { RivalryLevelId } from "./rivalry-rules.ts";

export type Meeting = { id: number; playedAt: string; winnerId: number; loserId: number; winnerDarts: number | null; stake: number; upset: boolean; eloChange: number; gameType: string };
export type BigWin = { matchId: number; playedAt: string; value: number; gameType: string };
export type SideStory = { wins: number; longestRun: number; quickestWin: BigWin | null; biggestStake: BigWin | null; biggestSwing: BigWin | null; upsets: number };
export type PairStory = {
  a: SideStory; b: SideStory;
  current: { id: number; length: number } | null;
  leadChanges: number;
  /** Biggest lead either side has held, and who. */
  biggestLead: { id: number; by: number } | null;
  byGame: { gameType: string; a: number; b: number }[];
  first: { matchId: number; playedAt: string; winnerId: number } | null;
};

const better = (cur: BigWin | null, next: BigWin, lowerWins = false) =>
  !cur ? next : (lowerWins ? next.value < cur.value : next.value > cur.value) ? next : cur;

/** Everything is counted from the meetings given (any order). */
export function pairStory(meetings: Meeting[], aId: number, bId: number): PairStory {
  const ms = [...meetings].sort((x, y) => new Date(x.playedAt).getTime() - new Date(y.playedAt).getTime() || x.id - y.id);
  const side = (): SideStory => ({ wins: 0, longestRun: 0, quickestWin: null, biggestStake: null, biggestSwing: null, upsets: 0 });
  const s = { [aId]: side(), [bId]: side() } as Record<number, SideStory>;
  let runId = 0, run = 0, diff = 0, leader = 0, changes = 0, bigLead: PairStory["biggestLead"] = null;
  const games = new Map<string, { a: number; b: number }>();
  for (const m of ms) {
    const w = s[m.winnerId];
    if (!w) continue;
    w.wins++;
    run = runId === m.winnerId ? run + 1 : 1; runId = m.winnerId;
    w.longestRun = Math.max(w.longestRun, run);
    if (m.winnerDarts != null && m.winnerDarts > 0) w.quickestWin = better(w.quickestWin, { matchId: m.id, playedAt: m.playedAt, value: m.winnerDarts, gameType: m.gameType }, true);
    if (m.stake > 0) w.biggestStake = better(w.biggestStake, { matchId: m.id, playedAt: m.playedAt, value: m.stake, gameType: m.gameType });
    if (m.eloChange > 0) w.biggestSwing = better(w.biggestSwing, { matchId: m.id, playedAt: m.playedAt, value: m.eloChange, gameType: m.gameType });
    if (m.upset) w.upsets++;
    diff += m.winnerId === aId ? 1 : -1;
    const now = diff > 0 ? aId : diff < 0 ? bId : leader;
    if (leader && now && now !== leader) changes++;
    leader = now;
    if (diff !== 0 && (!bigLead || Math.abs(diff) > bigLead.by)) bigLead = { id: diff > 0 ? aId : bId, by: Math.abs(diff) };
    const g = games.get(m.gameType) ?? { a: 0, b: 0 };
    if (m.winnerId === aId) g.a++; else g.b++;
    games.set(m.gameType, g);
  }
  const last = ms[ms.length - 1];
  return {
    a: s[aId], b: s[bId], current: last ? { id: runId, length: run } : null, leadChanges: changes, biggestLead: bigLead,
    byGame: [...games.entries()].map(([gameType, v]) => ({ gameType, ...v })).sort((x, y) => (y.a + y.b) - (x.a + x.b)),
    first: ms[0] ? { matchId: ms[0].id, playedAt: ms[0].playedAt, winnerId: ms[0].winnerId } : null,
  };
}

/** What the moments job remembers about a pairing between runs. leader 0 = level. */
export type PairSnap = { leader: number; aWins: number; bWins: number; streakId: number | null; streak: number; level: RivalryLevelId; meetings: number };
export type Moment =
  | { kind: "flip"; newLeader: number; was: number }
  | { kind: "snap"; breaker: number; victim: number; ended: number }
  | { kind: "level"; level: RivalryLevelId };

const RANK: Record<RivalryLevelId, number> = { sparring: 0, rivals: 1, bitter: 2, arch: 3 };
export const levelRank = (l: RivalryLevelId) => RANK[l];
/** Shortest streak worth a "snapped" moment. */
export const SNAP_MIN = 3;

/** Moments between two snapshots of the same pair. No previous snapshot = nothing to say (first sighting). */
export function rivalryMoments(prev: PairSnap | undefined, now: PairSnap): Moment[] {
  if (!prev || now.meetings <= prev.meetings) return [];
  const out: Moment[] = [];
  if (prev.leader && now.leader && now.leader !== prev.leader)
    out.push({ kind: "flip", newLeader: now.leader, was: prev.leader });
  if (prev.streakId != null && prev.streak >= SNAP_MIN && now.streakId != null && now.streakId !== prev.streakId)
    out.push({ kind: "snap", breaker: now.streakId, victim: prev.streakId, ended: prev.streak });
  if (RANK[now.level] > RANK[prev.level] && now.level !== "sparring") out.push({ kind: "level", level: now.level });
  return out;
}
