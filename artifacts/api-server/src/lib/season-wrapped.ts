// Season Wrapped (Profile 2.0): a player's season as a set of story slides. Pure: takes the
// player's matches in that season and works out the highlights. Unit-tested.
export type WrappedMatch = {
  id: number; winnerId: number; loserId: number; winnerName: string; loserName: string; gameType: string; playedAt: string | Date;
  eloChange: number; stake: number; winner180s: number | null; loser180s: number | null; winnerDarts: number | null; wasUpsetWin: boolean;
};
export type Wrapped = {
  played: number; wins: number; losses: number; winPct: number; eloChange: number;
  bestNight: { date: string; wins: number; losses: number } | null;
  mostPlayed: { name: string; id: number; played: number; wins: number; losses: number } | null;
  bunny: { name: string; id: number; wins: number } | null;
  nemesis: { name: string; id: number; losses: number } | null;
  t180s: number; bestLeg: { darts: number; opponent: string; matchId: number } | null;
  biggestScalp: { elo: number; opponent: string; matchId: number } | null;
  longestRun: number; upsets: number;
  games: { game: string; played: number }[];
  persona: { title: string; why: string };
};

const gameLabel = (g: string) => {
  const s = g.toLowerCase();
  if (s.startsWith("team_") || s.includes("doubles")) return "Team games";
  if (s.includes("handicap")) return "Handicap";
  if (/^501/.test(s)) return "501";
  if (/^301/.test(s)) return "301";
  if (s.includes("cricket") || s === "tactics") return "Cricket";
  if (s.includes("around") || s === "atw") return "Around the World";
  return g.replace(/_/g, " ");
};

/** `matches` oldest first; only this season's. */
export function seasonWrapped(id: number, matches: WrappedMatch[]): Wrapped | null {
  if (!matches.length) return null;
  let wins = 0, losses = 0, elo = 0, t180s = 0, run = 0, longestRun = 0, upsets = 0;
  const nights = new Map<string, { wins: number; losses: number }>();
  const opps = new Map<number, { name: string; played: number; wins: number; losses: number }>();
  const games = new Map<string, number>();
  let bestLeg: Wrapped["bestLeg"] = null, biggestScalp: Wrapped["biggestScalp"] = null;
  for (const m of matches) {
    const won = m.winnerId === id;
    const oppId = won ? m.loserId : m.winnerId, oppName = won ? m.loserName : m.winnerName;
    const day = new Date(m.playedAt).toISOString().slice(0, 10);
    const n = nights.get(day) ?? { wins: 0, losses: 0 };
    const o = opps.get(oppId) ?? { name: oppName, played: 0, wins: 0, losses: 0 };
    o.played++;
    if (won) {
      wins++; n.wins++; o.wins++; elo += m.eloChange; run++; longestRun = Math.max(longestRun, run);
      if (m.wasUpsetWin) upsets++;
      if (/^501/i.test(m.gameType) && m.winnerDarts && (!bestLeg || m.winnerDarts < bestLeg.darts)) bestLeg = { darts: m.winnerDarts, opponent: oppName, matchId: m.id };
      if (m.eloChange > 16 && (!biggestScalp || m.eloChange > biggestScalp.elo)) biggestScalp = { elo: m.eloChange, opponent: oppName, matchId: m.id };
    } else { losses++; n.losses++; o.losses++; elo -= m.eloChange; run = 0; }
    t180s += (won ? m.winner180s : m.loser180s) ?? 0;
    nights.set(day, n); opps.set(oppId, o);
    const g = gameLabel(m.gameType); games.set(g, (games.get(g) ?? 0) + 1);
  }
  const played = wins + losses, winPct = Math.round((wins / played) * 100);
  const night = [...nights.entries()].sort((a, b) => (b[1].wins - a[1].wins) || (a[1].losses - b[1].losses))[0];
  const os = [...opps.entries()].map(([oid, o]) => ({ id: oid, ...o }));
  const mostPlayed = os.sort((a, b) => b.played - a.played)[0] ?? null;
  const bunnyO = [...os].sort((a, b) => b.wins - a.wins).find(o => o.wins >= 2 && o.wins > o.losses);
  const nemO = [...os].sort((a, b) => b.losses - a.losses).find(o => o.losses >= 2 && o.losses > o.wins);

  // One title for the season, first rule that fits.
  const rules: [boolean, string, string][] = [
    [played >= 8 && winPct >= 70, "The Dominator", `Won ${winPct}% of ${played} games`],
    [t180s >= 5, "The Maximum Machine", `${t180s} league 180s`],
    [upsets >= 3, "The Giant Killer", `${upsets} upset wins over higher-rated players`],
    [longestRun >= 5, "The Streaker", `A ${longestRun}-game winning run`],
    [elo >= 60, "The Climber", `+${elo} ELO across the season`],
    [played >= 25, "The Ever-Present", `${played} games played`],
    [winPct < 35, "The Battler", `Kept turning up: ${played} games, never ducked one`],
  ];
  const hit = rules.find(r => r[0]);
  return {
    played, wins, losses, winPct, eloChange: elo,
    bestNight: night && night[1].wins > 0 ? { date: night[0], ...night[1] } : null,
    mostPlayed: mostPlayed ? { name: mostPlayed.name, id: mostPlayed.id, played: mostPlayed.played, wins: mostPlayed.wins, losses: mostPlayed.losses } : null,
    bunny: bunnyO ? { name: bunnyO.name, id: bunnyO.id, wins: bunnyO.wins } : null,
    nemesis: nemO ? { name: nemO.name, id: nemO.id, losses: nemO.losses } : null,
    t180s, bestLeg, biggestScalp, longestRun, upsets,
    games: [...games.entries()].map(([game, n]) => ({ game, played: n })).sort((a, b) => b.played - a.played),
    persona: hit ? { title: hit[1], why: hit[2] } : { title: "The Contender", why: `${wins} wins from ${played} games` },
  };
}
