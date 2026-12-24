/**
 * Personal bests per practice drill (Graeme, 20 Dec 2026). Each solo practice game is boiled down to one
 * number that can be compared across goes, saved with the session as sessionData.pb, and the best of
 * them is the player's PB for that game.
 *
 * Only solo games count (no opponent, no bot), and only games with a clear measure:
 * - Round the Clock family: darts to finish, fewer is better
 * - Halve-It, Bob's 27, Bermuda Triangle, High Score: score
 * - Count Up and other race-to-a-target games: visits to get there, fewer is better
 * - 99 Darts: points
 * - X01: 3-dart average
 * - Cricket: marks per round
 * Pure, so it can be tested on its own.
 */
export type PB = { value: number; better: "high" | "low"; unit: "darts" | "visits" | "pts" | "avg" | "MPR" | "doubles" | "locked" | "finishes" };

type Stats = { p1Darts?: number; p1Score?: number; sessionData?: Record<string, unknown> } | null | undefined;

export function drillScore(engine: string, stats: Stats, detail: string | undefined): PB | null {
  const sd = (stats?.sessionData ?? {}) as Record<string, any>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  switch (engine) {
    case "Sequence": {
      const m = /Finished in (\d+) darts/i.exec(detail ?? "");
      return m ? { value: Number(m[1]), better: "low", unit: "darts" } : null;
    }
    case "CountUp": {
      // Race-to-a-target games: visits to get there (fewer is better); the others: score.
      const visits = num(sd.visits);
      if (visits !== null) return { value: visits, better: "low", unit: "visits" };
      const v = num(sd.p1Score);
      return v === null ? null : { value: v, better: "high", unit: "pts" };
    }
    case "Training": {
      // Two Thirds, Big Fish, Doubles Lock, Catch 40, 121, Matchplay Checkouts: the game's score.
      const v = num(sd.p1Score);
      const unit = sd.mode === "big_fish" || sd.mode === "catch_40" || sd.mode === "matchplay_checkouts" ? "pts" : sd.mode === "nine_dart_121" ? "finishes" : sd.mode === "doubles_lock" ? "locked" : "doubles";
      return v === null ? null : { value: v, better: "high", unit };
    }
    case "HalveIt": {
      const v = num(sd.p1Score);
      return v === null ? null : { value: v, better: "high", unit: "pts" };
    }
    case "NinetyNine": {
      const v = num(sd.p1Score) ?? (() => { const m = /^(\d+)\//.exec(detail ?? ""); return m ? Number(m[1]) : null; })();
      return v === null ? null : { value: v, better: "high", unit: "pts" };
    }
    case "X01": {
      const d = num(stats?.p1Darts), s = num(stats?.p1Score);
      return d && s !== null && d >= 9 ? { value: Math.round((s / d) * 3 * 100) / 100, better: "high", unit: "avg" } : null;
    }
    case "Cricket": {
      const g = Array.isArray(sd.gameStats) ? sd.gameStats[0] : null;
      return g && g.visits >= 3 ? { value: Math.round((g.marks / g.visits) * 100) / 100, better: "high", unit: "MPR" } : null;
    }
    default: return null;
  }
}

/** Is `next` better than the current best? (No best yet counts as better.) */
export function beats(next: PB, best: { value: number } | null | undefined): boolean {
  if (!best) return true;
  return next.better === "low" ? next.value < best.value : next.value > best.value;
}

/** "34 darts", "412 pts", "58.33 avg", "2.4 MPR". */
export function pbText(p: { value: number; unit: PB["unit"] }): string {
  const v = p.unit === "avg" || p.unit === "MPR" ? p.value.toFixed(p.unit === "MPR" ? 2 : 1) : String(p.value);
  return `${v} ${p.unit === "avg" ? "avg" : p.unit}`;
}
