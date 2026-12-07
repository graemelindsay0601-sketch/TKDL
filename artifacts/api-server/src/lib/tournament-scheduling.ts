export type TournamentSeed = { id: string; seed?: number | null };

export type ScheduledPairing = {
  round: number;
  fixture: number;
  sideA: string;
  sideB: string;
};

export type OpeningFixture = {
  round: 1;
  fixture: number;
  sideA: string | null;
  sideB: string | null;
  byeWinner: string | null;
};

/** Circle-method round robin; each unordered pair appears exactly once. */
export function buildRoundRobinSchedule(entries: readonly TournamentSeed[]): ScheduledPairing[][] {
  if (entries.length < 2) throw new Error("At least two approved entries are required");
  const ids = entries.map(entry => entry.id);
  if (new Set(ids).size !== ids.length) throw new Error("Entry IDs must be unique");

  const ordered = [...entries].sort((a, b) =>
    (a.seed ?? Number.MAX_SAFE_INTEGER) - (b.seed ?? Number.MAX_SAFE_INTEGER),
  ).map(entry => entry.id);
  if (ordered.length % 2 === 1) ordered.push("__BYE__");

  const rounds: ScheduledPairing[][] = [];
  const fixed = ordered[0];
  let rotating = ordered.slice(1);
  let fixture = 1;

  for (let round = 0; round < ordered.length - 1; round += 1) {
    const slots = [fixed, ...rotating];
    const pairings: ScheduledPairing[] = [];
    for (let i = 0; i < slots.length / 2; i += 1) {
      const a = slots[i];
      const b = slots[slots.length - 1 - i];
      if (a !== "__BYE__" && b !== "__BYE__") {
        pairings.push({ round: round + 1, fixture: fixture++, sideA: a, sideB: b });
      }
    }
    rounds.push(pairings);
    rotating = [rotating[rotating.length - 1], ...rotating.slice(0, -1)];
  }
  return rounds;
}

/**
 * Create the first knockout round in standard seeded order. A missing
 * opponent is represented as an explicit bye, never as a fabricated entry.
 * Later rounds are populated only from validated fixture winners.
 */
export function buildSingleEliminationOpeningRound(entries: readonly TournamentSeed[]): OpeningFixture[] {
  if (entries.length < 2) throw new Error("At least two approved entries are required");
  const ids = entries.map(entry => entry.id);
  if (new Set(ids).size !== ids.length) throw new Error("Entry IDs must be unique");

  const seeded = [...entries].sort((a, b) =>
    (a.seed ?? Number.MAX_SAFE_INTEGER) - (b.seed ?? Number.MAX_SAFE_INTEGER),
  );
  const size = 2 ** Math.ceil(Math.log2(seeded.length));
  let positions = [1, 2];
  while (positions.length < size) {
    const nextSize = positions.length * 2 + 1;
    positions = positions.flatMap(seed => [seed, nextSize - seed]);
  }
  const bySeed = new Map(seeded.map((entry, index) => [index + 1, entry.id] as const));
  const slots = positions.map(seed => bySeed.get(seed) ?? null);

  const fixtures: OpeningFixture[] = [];
  for (let i = 0; i < slots.length; i += 2) {
    const sideA = slots[i];
    const sideB = slots[i + 1];
    fixtures.push({
      round: 1,
      fixture: fixtures.length + 1,
      sideA,
      sideB,
      byeWinner: sideA && !sideB ? sideA : sideB && !sideA ? sideB : null,
    });
  }
  return fixtures;
}
