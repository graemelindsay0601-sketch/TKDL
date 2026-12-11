// Master 501 ladder: tiers, rounds, the tier bosses (round 4, behind m501_bosses) and how a win moves you on. Pure.

export const M501_TIERS = [
  { tier: 1, name: "Challenger",         color: "#94a3b8", dartLimits: [60, 55, 50] },
  { tier: 2, name: "Pro Circuit",        color: "#4ade80", dartLimits: [48, 45, 42] },
  { tier: 3, name: "Premier",            color: "#38bdf8", dartLimits: [39, 36, 33] },
  { tier: 4, name: "Grand Prix",         color: "#ffd24a", dartLimits: [30, 27, 24] },
  { tier: 5, name: "World Championship", color: "#ff005c", dartLimits: [21, 18, 15] },
] as const;

export const M501_ROUNDS = [
  { round: 1, legs: 5,  legsNeeded: 3, label: "Best of 5"  },
  { round: 2, legs: 9,  legsNeeded: 5, label: "Best of 9"  },
  { round: 3, legs: 11, legsNeeded: 6, label: "Best of 11" },
] as const;

/**
 * Tier bosses (behind m501_bosses): after round 3 of each tier, round 4 is a 501 match against the
 * tier's Master, an ordinary bot at a set level. Beat it to move up. Names are invented.
 */
export const M501_BOSSES = [
  { tier: 1, name: "The Gatekeeper",  level: "amateur", legs: 5, blurb: "Nobody leaves the Challenger tier without getting past him." },
  { tier: 2, name: "The Grinder",     level: "club",    legs: 5, blurb: "Never pretty, never quick, never beaten easily." },
  { tier: 3, name: "The Surgeon",     level: "county",  legs: 7, blurb: "Clean scoring, cold finishing. One mistake and you're done." },
  { tier: 4, name: "The Machine",     level: "pro",     legs: 7, blurb: "Ton after ton after ton. Keep up or fall away." },
  { tier: 5, name: "The Grandmaster", level: "elite",   legs: 9, blurb: "The last Master. Beat him and the ladder is yours." },
] as const;

export function getM501Config(tier: number, round: number) {
  const t = M501_TIERS[tier - 1 as 0|1|2|3|4];
  if (!t) return null;
  if (round === 4) {
    const b = M501_BOSSES[tier - 1 as 0|1|2|3|4];
    return { ...t, round: 4, legs: b.legs, legsNeeded: Math.ceil(b.legs / 2), label: `Boss · best of ${b.legs}`, dartLimit: 0,
      boss: { name: b.name, level: b.level, blurb: b.blurb } };
  }
  const r = M501_ROUNDS[round - 1 as 0|1|2];
  if (!r) return null;
  return { ...t, ...r, dartLimit: t.dartLimits[round - 1 as 0|1|2] };
}

/** Ladder position (bosses count as a fourth round in each tier). */
export const m501Pos = (tier: number, round: number) => (tier - 1) * 4 + round;

export function nextTierRound(tier: number, round: number, bosses = false): { tier: number; round: number } {
  if (round < 3) return { tier, round: round + 1 };
  if (round === 3 && bosses) return { tier, round: 4 };
  if (tier < 5)  return { tier: tier + 1, round: 1 };
  return { tier: 5, round: bosses ? 4 : 3 };
}


/**
 * Run modifiers (behind m501_cup): optional twists on a ladder round (not a boss) that multiply the
 * Cup points a win earns. The two dart-by-dart ones are scored per dart, since a typed visit
 * total can't show them.
 */
export const M501_MODIFIERS = [
  { key: "short", name: "Fewer darts", blurb: "3 darts fewer per leg", mult: 1.25, perDart: false },
  { key: "bigDoubles", name: "Big doubles", blurb: "Finish on D10 to D20 or the bull", mult: 1.25, perDart: true },
  { key: "noT20", name: "No treble 20", blurb: "Treble 20 scores nothing", mult: 1.5, perDart: true },
] as const;
export type M501Modifier = (typeof M501_MODIFIERS)[number]["key"];
export const isM501Modifier = (k: unknown): k is M501Modifier => M501_MODIFIERS.some(m => m.key === k);

/** Cup points for a won run: 10 per tier plus 5 a round, a boss is 25 per tier; times each twist. */
export function m501Points(tier: number, round: number, modifiers: readonly string[] = []): number {
  const base = round === 4 ? 25 * tier : 10 * tier + 5 * (round - 1);
  const mult = M501_MODIFIERS.filter(m => modifiers.includes(m.key)).reduce((x, m) => x * m.mult, 1);
  return Math.round(base * mult);
}
