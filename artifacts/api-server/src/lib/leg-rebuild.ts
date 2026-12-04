/**
 * Legs of an X01 match (pure, unit-tested).
 *
 * A league match row stores each player's total darts, not how many legs were played, so a 3-0 in
 * 67 darts looked like one 67-dart leg to the player card. From now on the scorer sends the legs with
 * the match (LegsDetail). For older live-scored matches, rebuildLegs() replays both players' saved
 * darts as the match must have gone: legs alternate who throws first, a visit is three darts unless
 * it busts or checks out, and a leg ends at a checkout on a double. It tries both possible first
 * throwers and only answers when the result is unambiguous and the recorded winner won the most legs.
 */

export type LegsDetail = {
  winner: { legs: number; legDarts: number[] };
  loser: { legs: number; legDarts: number[] };
  /** "scorer": sent by the scorer when the match was played; "rebuilt": worked out from the saved darts. */
  source: "scorer" | "rebuilt";
};

export type LogDart = { seg: number; mult: number; val: number; typed?: boolean };

type Sim = { legs: [number, number]; legDarts: [number[], number[]] };

function simulate(logs: [LogDart[], LogDart[]], start: number, firstThrower: 0 | 1): Sim | null {
  const ptr: [number, number] = [0, 0];
  const legs: [number, number] = [0, 0];
  const legDarts: [number[], number[]] = [[], []];
  let starter = firstThrower;
  for (let guard = 0; guard < 99; guard++) {
    if (ptr[0] >= logs[0].length && ptr[1] >= logs[1].length) break;
    const rem: [number, number] = [start, start], thrown: [number, number] = [0, 0];
    let turn = starter, over = false;
    while (!over) {
      if (ptr[turn] >= logs[turn].length) return null; // ran out of darts mid-leg: not how the match went
      for (let k = 0; k < 3; k++) {
        if (ptr[turn] >= logs[turn].length) break; // a short final visit can't happen mid-leg; caught next loop
        const d = logs[turn][ptr[turn]++]; thrown[turn]++;
        const after = rem[turn] - d.val;
        if (after < 0 || after === 1 || (after === 0 && d.mult !== 2)) break; // bust: visit over, score stays
        rem[turn] = after;
        if (after === 0) { legs[turn]++; legDarts[turn].push(thrown[turn]); over = true; break; }
      }
      if (!over) turn = (1 - turn) as 0 | 1;
    }
    starter = (1 - starter) as 0 | 1;
  }
  if (ptr[0] !== logs[0].length || ptr[1] !== logs[1].length) return null;
  return { legs, legDarts };
}

/** Rebuild the legs of a finished X01 double-out match from each player's darts, in throw order. */
export function rebuildLegs(winnerDarts: LogDart[], loserDarts: LogDart[], start: number): LegsDetail | null {
  if (!winnerDarts.length || winnerDarts.some(d => d.typed) || loserDarts.some(d => d.typed)) return null;
  const results = ([0, 1] as const).map(f => simulate([winnerDarts, loserDarts], start, f))
    .filter((s): s is Sim => !!s && s.legs[0] > s.legs[1]);
  if (!results.length) return null;
  const key = (s: Sim) => JSON.stringify(s);
  if (results.length === 2 && key(results[0]) !== key(results[1])) return null; // ambiguous: leave it out
  const s = results[0];
  return { winner: { legs: s.legs[0], legDarts: s.legDarts[0] }, loser: { legs: s.legs[1], legDarts: s.legDarts[1] }, source: "rebuilt" };
}

/** The starting score for a match's game type, if it's an X01 double-out game we can rebuild. */
export function x01Start(gameType: string): number | null {
  const m = /^(301|501|701)(?:_double_out)?$/.exec(gameType);
  return m ? Number(m[1]) : null;
}

/** Check a LegsDetail sent by the scorer is sane before storing it. */
export function validLegsDetail(x: unknown, winnerDarts: number | null | undefined): LegsDetail | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, any>;
  const side = (v: any) => v && Number.isInteger(v.legs) && v.legs >= 0 && v.legs <= 25 && Array.isArray(v.legDarts)
    && v.legDarts.length === v.legs && v.legDarts.every((n: unknown) => Number.isInteger(n) && (n as number) >= 3 && (n as number) <= 300);
  if (!side(o.winner) || !side(o.loser) || o.winner.legs <= o.loser.legs) return null;
  // Darts in the legs the winner won can't be more than all the darts they threw.
  if (typeof winnerDarts === "number" && o.winner.legDarts.reduce((a: number, b: number) => a + b, 0) > winnerDarts) return null;
  return { winner: { legs: o.winner.legs, legDarts: o.winner.legDarts }, loser: { legs: o.loser.legs, legDarts: o.loser.legDarts }, source: "scorer" };
}

/** The match length chosen before the match started. */
export type MatchFormat = { unit: "legs"; bestOf: number } | { unit: "sets"; bestOfSets: number; bestOfLegsPerSet: number };

export function validFormat(x: unknown): MatchFormat | null {
  const o = x as Record<string, unknown> | null;
  const odd = (n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 25 && (n as number) % 2 === 1;
  if (o?.unit === "legs" && odd(o.bestOf)) return { unit: "legs", bestOf: o.bestOf as number };
  if (o?.unit === "sets" && odd(o.bestOfSets) && odd(o.bestOfLegsPerSet)) return { unit: "sets", bestOfSets: o.bestOfSets as number, bestOfLegsPerSet: o.bestOfLegsPerSet as number };
  return null;
}

