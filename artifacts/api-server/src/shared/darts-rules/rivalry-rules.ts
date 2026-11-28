// Rivalries: how hot a pairing is and what level it has reached. Worked out only from singles
// league matches between the two (team games don't count: the stored ids there are captains).

export type RivalryLevelId = "sparring" | "rivals" | "bitter" | "arch";
export const RIVALRY_LEVELS: { id: RivalryLevelId; name: string; how: string }[] = [
  { id: "sparring", name: "Sparring", how: "3 or more meetings" },
  { id: "rivals", name: "Rivals", how: "5+ meetings and neither side wins more than 70%" },
  { id: "bitter", name: "Bitter Rivals", how: "12+ meetings, close (neither side above 65%) and still hot" },
  { id: "arch", name: "Arch Rivals", how: "25+ meetings, neck and neck (neither side above 60%) and red hot" },
];

/** One pairing. `results` is newest first: "a" if player A won that meeting, "b" if B did. */
export type PairFacts = { aWins: number; bWins: number; results: ("a" | "b")[]; daysSinceLast: number };
export type Rivalry = { heat: number; level: RivalryLevelId; streak: { who: "a" | "b"; length: number } | null; leadChanges: number };

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Times the overall lead swapped hands across the last 20 meetings (oldest to newest). */
function leadChanges(results: ("a" | "b")[]): number {
  const seq = results.slice(0, 20).reverse();
  let diff = 0, leader: "a" | "b" | null = null, changes = 0;
  for (const r of seq) {
    diff += r === "a" ? 1 : -1;
    const now: "a" | "b" | null = diff > 0 ? "a" : diff < 0 ? "b" : leader;
    if (leader && now && now !== leader) changes++;
    leader = now;
  }
  return changes;
}

/**
 * Heat, 0–100: how many times they've met (up to 40), how close it is (up to 30, full weight from
 * 10 meetings), how recently
 * (up to 20, fading out over two months) and how often the lead has swapped (up to 10).
 */
export function rivalryOf(f: PairFacts): Rivalry | null {
  const total = f.aWins + f.bWins;
  if (total < 3) return null;
  const share = Math.max(f.aWins, f.bWins) / total;
  const meetings = clamp(Math.log2(total) / Math.log2(32), 0, 1) * 40;
  // Closeness only counts fully once there's a real sample: 2–2 after four games isn't a rivalry yet.
  const closeness = clamp((1 - share) / 0.5, 0, 1) * 30 * clamp(total / 10, 0.3, 1);
  const recency = f.daysSinceLast <= 7 ? 20 : clamp(1 - (f.daysSinceLast - 7) / 53, 0, 1) * 20;
  const lc = leadChanges(f.results);
  const heat = Math.round(meetings + closeness + recency + Math.min(lc, 5) * 2);
  let level: RivalryLevelId = "sparring";
  if (total >= 25 && share <= 0.6 && heat >= 70) level = "arch";
  else if (total >= 12 && share <= 0.65 && heat >= 55) level = "bitter";
  else if (total >= 5 && share <= 0.7) level = "rivals";
  let streak: Rivalry["streak"] = null;
  if (f.results.length) {
    let n = 0;
    while (n < f.results.length && f.results[n] === f.results[0]) n++;
    streak = { who: f.results[0], length: n };
  }
  return { heat: clamp(heat, 0, 100), level, streak, leadChanges: lc };
}

export const levelName = (id: RivalryLevelId) => RIVALRY_LEVELS.find(l => l.id === id)!.name;
