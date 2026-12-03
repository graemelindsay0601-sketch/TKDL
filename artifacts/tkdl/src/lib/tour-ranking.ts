// Tour mode 2.0: ranking points, tour ranks and the Order of Merit. Every trophy (one per event per
// difficulty) is worth points by its tier and difficulty, so a run on Elite at the Majors counts for
// far more than a pub night on Amateur. Worked out from trophies already won, so history counts.

export const TOUR_TIERS = [
  { num: 1, label: "Pub & Local", venue: "The Red Lion", color: "#94a3b8" },
  { num: 2, label: "County Circuit", venue: "County Hall", color: "#4ade80" },
  { num: 3, label: "Regional Circuit", venue: "The Regional Arena", color: "#38bdf8" },
  { num: 4, label: "Q-School", venue: "Q-School, Milton Keynes", color: "#ffd24a" },
  { num: 5, label: "PDC Tour", venue: "The Tour Arena", color: "#ff005c" },
  { num: 6, label: "PDC Majors", venue: "Alexandra Palace", color: "#c084fc" },
] as const;

export const TOUR_DIFFS = [
  { key: "amateur", label: "Amateur", color: "#94a3b8", mult: 1 },
  { key: "club", label: "Club", color: "#4ade80", mult: 1.5 },
  { key: "county", label: "County", color: "#38bdf8", mult: 2 },
  { key: "pro", label: "Pro", color: "#ffd24a", mult: 3 },
  { key: "elite", label: "Elite", color: "#ff005c", mult: 4.5 },
] as const;

const TIER_BASE = [0, 10, 20, 35, 55, 80, 120];
export function rankingPoints(tier: number, difficulty: string): number {
  const m = TOUR_DIFFS.find(d => d.key === difficulty)?.mult ?? 1;
  return Math.round((TIER_BASE[tier] ?? 0) * m);
}

export const TOUR_RANKS = [
  { min: 0, title: "Pub Hopeful" },
  { min: 40, title: "Pub Regular" },
  { min: 150, title: "County Player" },
  { min: 400, title: "Regional Contender" },
  { min: 800, title: "Tour Card Holder" },
  { min: 1500, title: "Tour Pro" },
  { min: 2600, title: "Major Contender" },
  { min: 4200, title: "Major Winner" },
  { min: 6500, title: "Legend of the Oche" },
];
export function tourRank(points: number) {
  let i = 0;
  while (i + 1 < TOUR_RANKS.length && points >= TOUR_RANKS[i + 1].min) i++;
  const next = TOUR_RANKS[i + 1] ?? null;
  return { title: TOUR_RANKS[i].title, index: i, next, toNext: next ? next.min - points : 0,
    progress: next ? (points - TOUR_RANKS[i].min) / (next.min - TOUR_RANKS[i].min) : 1 };
}

export type TrophyRow = { player_id: number; player_name: string; tour_id: number; tier: number; difficulty: string; awarded_at?: string };
export type MeritRow = { playerId: number; name: string; points: number; trophies: number; highestTier: number; elite: number };

/** The Order of Merit: everyone ranked by ranking points (ties: more trophies, then name). */
export function orderOfMerit(rows: TrophyRow[]): MeritRow[] {
  const by = new Map<number, MeritRow>();
  for (const r of rows) {
    const m = by.get(r.player_id) ?? { playerId: r.player_id, name: r.player_name, points: 0, trophies: 0, highestTier: 0, elite: 0 };
    m.points += rankingPoints(Number(r.tier), r.difficulty); m.trophies++;
    m.highestTier = Math.max(m.highestTier, Number(r.tier)); if (r.difficulty === "elite") m.elite++;
    by.set(r.player_id, m);
  }
  return [...by.values()].sort((a, b) => b.points - a.points || b.trophies - a.trophies || a.name.localeCompare(b.name));
}

/** Round name for a knockout: Final, Semi-final, Quarter-final, then Round N. */
export function koRoundName(bracketSize: number, round: number) {
  const total = Math.round(Math.log2(Math.max(2, bracketSize)));
  const left = total - round + 1;
  return left === 1 ? "The Final" : left === 2 ? "Semi-final" : left === 3 ? "Quarter-final" : `Round ${round}`;
}
