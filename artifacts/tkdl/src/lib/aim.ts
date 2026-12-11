// Aim recording: what a dart was thrown at. Filled in automatically (the next dart of the
// checkout route when on a finish, otherwise T20); the player taps to change it for the visit.
// Stored on each per-dart entry as `aim` ("T20", "D16", "S5", "25", "DB"), with `aimSet` when the
// player picked it rather than taking the automatic one.

export type AimTarget = { seg: number; mult: 1 | 2 | 3 };

/** "T20" → {20,3}, "D16" → {16,2}, "S5"/"5" → {5,1}, "25" → {25,1}, "DB"/"BULL" → {25,2}. */
export function parseAim(token: string): AimTarget | null {
  const t = token.trim().toUpperCase();
  if (t === "DB" || t === "BULL" || t === "D25") return { seg: 25, mult: 2 };
  if (t === "25" || t === "SB" || t === "S25") return { seg: 25, mult: 1 };
  const m = /^([SDT]?)(\d{1,2})$/.exec(t);
  if (!m) return null;
  const seg = Number(m[2]);
  if (seg < 1 || seg > 20) return null;
  return { seg, mult: m[1] === "T" ? 3 : m[1] === "D" ? 2 : 1 };
}

export function aimLabel(a: AimTarget): string {
  if (a.seg === 25) return a.mult === 2 ? "DB" : "25";
  return `${a.mult === 3 ? "T" : a.mult === 2 ? "D" : "S"}${a.seg}`;
}

/**
 * The automatic aim for the next dart: on a finish with a known route (double out), the route's
 * first dart; otherwise T20. `routes` is the scorer's checkout table (CHECKOUTS in dartboard.tsx).
 */
export function autoAim(remaining: number, doubleOut: boolean, routes: Record<number, string>): string {
  if (doubleOut && remaining >= 2 && remaining <= 170) {
    const route = routes[remaining];
    const first = route?.split(" ")[0];
    const a = first ? parseAim(first) : null;
    if (a) return aimLabel(a);
  }
  return "T20";
}

/** The quick choices on the aim bar. */
export const AIM_CHOICES = ["T20", "T19", "T18", "T17", "DB"];
/** Everything else, for the "Other" list. */
export const ALL_AIMS: string[] = [
  ...Array.from({ length: 20 }, (_, i) => `T${20 - i}`),
  ...Array.from({ length: 20 }, (_, i) => `D${20 - i}`),
  ...Array.from({ length: 20 }, (_, i) => `S${20 - i}`),
  "25", "DB",
];

/**
 * Cricket: the automatic aim (a number, 25 = bull). The first number in play the thrower hasn't
 * closed; once they've closed everything, the highest closed number they can still score on (open
 * for the opponent); otherwise the bull. Cut-throat scores the other way, but closing comes first
 * there too, so the same order works.
 */
export function cricketAutoAim(mine: readonly number[], theirs: readonly number[], nums: readonly number[], solo = false): number {
  const open = nums.findIndex((_, k) => (mine[k] ?? 0) < 3);
  if (open >= 0) return nums[open];
  if (!solo) { const scoring = nums.findIndex((_, k) => (theirs[k] ?? 0) < 3); if (scoring >= 0) return nums[scoring]; }
  return 25;
}

/** One aimed Cricket dart as stored: [aimed number, segment hit (0 = miss), multiplier, picked by the player 1/0]. */
export type CricketAimEntry = [number, number, number, 0 | 1];
