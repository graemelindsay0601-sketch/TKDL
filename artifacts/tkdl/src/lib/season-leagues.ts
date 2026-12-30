/**
 * The three leagues on the Seasons pages (Graeme, 30 Dec 2026: it only had Singles). Each runs its own monthly seasons with
 * its own ids, so a month in one league is found in another by its dates.
 */
export type League = "singles" | "doubles" | "shift_wars";
export const LEAGUES: { key: League; label: string; colour: string }[] = [
  { key: "singles", label: "Singles", colour: "#ffd24a" }, { key: "doubles", label: "Doubles", colour: "#5aa2ff" }, { key: "shift_wars", label: "Shift Wars", colour: "#4ade80" },
];
export const isLeague = (x: unknown): x is League => LEAGUES.some(l => l.key === x);
export type SeasonLite = { id: number; name: string; startDate: string; endDate: string | null; isActive: boolean };

const day = (d: string) => Math.floor(Date.parse(d.slice(0, 10)) / 86_400_000);
/** The season in another league that covers the same month: the one that shares the most days with it (more than just a changeover day or two). */
export function sameTime<T extends SeasonLite>(season: SeasonLite, others: T[], today = new Date().toISOString()): T | null {
  const span = (s: SeasonLite) => [day(s.startDate), day(s.endDate ?? today)] as const;
  const [a, b] = span(season);
  let best: T | null = null, most = 0;
  for (const o of others) {
    const [c, d] = span(o), shared = Math.min(b, d) - Math.max(a, c) + 1;
    if ((shared > 3 || (season.isActive && o.isActive)) && shared > most) { best = o; most = shared; }
  }
  return best;
}
/** A month nobody played in still gets closed with whoever was top on paper: don't call that a champion. */
export const championOf = (s: { championName?: string | null; isActive: boolean; totalMatches?: number }, league: League): string | null =>
  !s.championName || (league !== "singles" && (s.isActive || !s.totalMatches)) ? null : s.championName;
