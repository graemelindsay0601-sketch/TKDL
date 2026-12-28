/**
 * "Call it here" (Graeme, 28 Dec 2026): a tournament match that's running too long can be ended where it stands.
 * Whoever is ahead wins with the score as it is (sets first, then legs). If it's level, the players say who takes it,
 * and no score is saved, only that it was called. The darts thrown so far still count.
 */
export type Standing = { setPlay: boolean; sets: [number, number]; legs: [number, number] } | null;
export type CallItCall = { leader: 0 | 1 | null; unit: "sets" | "legs" | null; a: number; b: number };

export function standingOf(st: Standing): CallItCall {
  if (!st) return { leader: null, unit: null, a: 0, b: 0 };
  if (st.setPlay) {
    const [a, b] = st.sets;
    // Level on sets: the one ahead in this set takes it, the sets score saved as it is.
    const leader = a !== b ? (a > b ? 0 : 1) : st.legs[0] !== st.legs[1] ? (st.legs[0] > st.legs[1] ? 0 : 1) : null;
    return { leader, unit: "sets", a, b };
  }
  const [a, b] = st.legs;
  return { leader: a !== b ? (a > b ? 0 : 1) : null, unit: "legs", a, b };
}

/** What's saved for a call: the score winner-first when the winner is ahead on it, otherwise no score. */
export function callResult(c: CallItCall, winnerIdx: 0 | 1): { detail: string; legsA: number | null; legsB: number | null } {
  if (!c.unit) return { detail: "Called early", legsA: null, legsB: null };
  const w = winnerIdx === 0 ? c.a : c.b, l = winnerIdx === 0 ? c.b : c.a;
  if (w > l) return { detail: `${w}–${l} ${c.unit} · called early`, legsA: c.a, legsB: c.b };
  return { detail: `Called early at ${c.a}–${c.b} ${c.unit}`, legsA: null, legsB: null };
}

/**
 * "Resume match" (Graeme, 28 Dec 2026): carry on a match from a score already played, at the start of the next leg.
 * Later legs still alternate the usual way (by set in set play), so work out who would have thrown first in the
 * match for the chosen player to start this leg.
 */
export function firstThrowerFor(starter: 0 | 1, setPlay: boolean, sets: [number, number], legs: [number, number]): 0 | 1 {
  const legInSet = legs[0] + legs[1] + 1, setNo = sets[0] + sets[1] + 1;
  const flips = (legInSet - 1) + (setPlay ? setNo - 1 : 0);
  return (flips % 2 === 0 ? starter : 1 - starter) as 0 | 1;
}

/** Why a resume score can't be played on (someone would already have won), or null if it's fine. */
export function resumeProblem(setPlay: boolean, sets: [number, number], legs: [number, number], setsToWin: number, legsToWin: number): string | null {
  if ([...sets, ...legs].some(n => !Number.isInteger(n) || n < 0)) return "Scores must be whole numbers.";
  if (legs.some(n => n >= legsToWin)) return setPlay ? `Legs are for this set only: under ${legsToWin} each.` : `That's already a win (first to ${legsToWin}).`;
  if (setPlay && sets.some(n => n >= setsToWin)) return `That's already a win (first to ${setsToWin} sets).`;
  return null;
}
