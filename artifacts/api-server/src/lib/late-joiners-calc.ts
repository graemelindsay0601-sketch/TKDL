/** Pure part of late joiners (no database), so it can be tested on its own. */
export type SingleRow = { winnerId: number; loserId: number; stake: number };
export type TeamRow = { matchId: number; playerId: number; team: "winner" | "loser"; pointsDelta: number };

/**
 * How much of each player's points came from games against late joiners (to take off for the title race).
 * 1v1: the winner gained the stake and the loser lost it. Team matches: each player's own points change,
 * when a late joiner was on the other side. Late joiners themselves aren't in the result (they can't win).
 */
export function pointsFromLateJoiners(late: Set<number>, singles: SingleRow[], team: TeamRow[]): Map<number, number> {
  const adj = new Map<number, number>();
  const add = (pid: number, v: number) => { if (!late.has(pid) && v) adj.set(pid, (adj.get(pid) ?? 0) + v); };
  for (const m of singles) {
    if (late.has(m.winnerId) || late.has(m.loserId)) { add(m.winnerId, m.stake); add(m.loserId, -m.stake); }
  }
  const byMatch = new Map<number, TeamRow[]>();
  for (const r of team) { const l = byMatch.get(r.matchId) ?? []; l.push(r); byMatch.set(r.matchId, l); }
  for (const rows of byMatch.values()) {
    for (const r of rows) {
      const lateAgainst = rows.some(o => o.team !== r.team && late.has(o.playerId));
      if (lateAgainst) add(r.playerId, r.pointsDelta);
    }
  }
  return adj;
}

