// Grudge matches (Rivalries part 3): an off-the-books game between two players who've already met
// in the league. It never touches league points, Elo or the matches table: it only moves the
// grudge record between the pair and the season's Rivalry Points table.

export const GRUDGE_GAMES = [
  { id: "501", name: "501" }, { id: "301", name: "301" }, { id: "cricket", name: "Cricket" }, { id: "atw", name: "Around the World" },
] as const;
export type GrudgeGame = (typeof GRUDGE_GAMES)[number]["id"];
export const isGrudgeGame = (g: unknown): g is GrudgeGame => GRUDGE_GAMES.some(x => x.id === g);
export const grudgeGameName = (g: string) => GRUDGE_GAMES.find(x => x.id === g)?.name ?? g;

/** Rivalry Points: turning up counts, winning counts more. */
export const RP_WIN = 3;
export const RP_LOSS = 1;
/** League meetings needed before you can call a grudge match (it's a rivalry thing, not a stranger thing). */
export const GRUDGE_MIN_MEETINGS = 3;
/** An unanswered call lapses after this many days. */
export const GRUDGE_ANSWER_DAYS = 7;
/** An accepted grudge must be reported within this many days. */
export const GRUDGE_PLAY_DAYS = 14;
/** A reported result is confirmed automatically after this many hours unless the other player disputes it. */
export const GRUDGE_CONFIRM_HOURS = 48;

export type GrudgeStatus = "pending" | "accepted" | "reported" | "confirmed" | "declined" | "expired";

export type GrudgeRow = { challengerId: number; rivalId: number; winnerId: number | null; status: GrudgeStatus };

/** Season table: Rivalry Points from confirmed grudge matches, most first (ties: more wins, then fewer games). */
export function rivalryPointsTable(list: GrudgeRow[]) {
  const t = new Map<number, { playerId: number; points: number; wins: number; played: number }>();
  for (const g of list) {
    if (g.status !== "confirmed" || g.winnerId == null) continue;
    for (const pid of [g.challengerId, g.rivalId]) {
      const r = t.get(pid) ?? { playerId: pid, points: 0, wins: 0, played: 0 };
      r.played++;
      if (pid === g.winnerId) { r.wins++; r.points += RP_WIN; } else r.points += RP_LOSS;
      t.set(pid, r);
    }
  }
  return [...t.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || a.played - b.played);
}

/** Who has to act next on a grudge, from one player's side. */
export function grudgeNextStep(g: { status: GrudgeStatus; challengerId: number; rivalId: number; reportedBy: number | null }, me: number):
  "answer" | "waiting-answer" | "report" | "confirm" | "waiting-confirm" | null {
  if (g.status === "pending") return me === g.rivalId ? "answer" : me === g.challengerId ? "waiting-answer" : null;
  if (g.status === "accepted") return me === g.challengerId || me === g.rivalId ? "report" : null;
  if (g.status === "reported") return g.reportedBy === me ? "waiting-confirm" : (me === g.challengerId || me === g.rivalId) ? "confirm" : null;
  return null;
}
