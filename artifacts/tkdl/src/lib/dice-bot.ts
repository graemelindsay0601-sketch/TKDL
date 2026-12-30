/**
 * The Dice Darts bot (Graeme, 30 Dec 2026: play on your own). Same levels as the Practice bot. It rolls, does what the dice
 * say, aims where a player would, and misses into the numbers next door. The dares make it worse, as they would anyone.
 */
import { counts, dartsFor, isDouble, route, throwDart, type D, type DiceOptions, type Match, type Side, type Visit } from "./dice-darts.ts";

export type BotSkill = { avg: number; checkoutPct: number; hitAcc: number };
const BOARD = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
/** What's left of its aim when the dice make it throw like this. */
const HARDER: Partial<Record<Side, number>> = { off_hand: .5, kneel: .8, steps_back: .72, no_flights: .45, flights_first: .3, three_together: .55 };
const MISS: D = { segment: 0, multiplier: 1 };
const BEDS: D[] = [...Array.from({ length: 20 }, (_, i) => 20 - i).flatMap(segment => [3, 2, 1].map(multiplier => ({ segment, multiplier }))), { segment: 25, multiplier: 2 }, { segment: 25, multiplier: 1 }];

/** Where it aims: the way out if there is one, otherwise the most it can score and still be able to finish. */
export function aim(roll: Side[], v: Visit, placeWins: boolean, sure = false): D {
  if (!v.open) return { segment: 20, multiplier: 2 };
  const way = v.left <= 340 ? route(roll, v, placeWins) : null;
  if (way) return way[0];
  const last = v.thrown + 1 >= dartsFor(roll);
  let best = MISS, top = 0;
  for (const d of BEDS) {
    if (isDouble(d) && d.segment !== 25 && !sure) continue; // only a hand-placed dart goes for a double just to score
    const c = counts(roll, v, d); if (!c || ["bust", "refused"].includes(throwDart(roll, v, d, placeWins).kind)) continue;
    const left = v.left - c, worth = c * (sure || d.multiplier === 1 || d.segment === 25 ? 1 : .8) * (d.segment === 25 && !sure ? .5 : 1) + (last && [32, 40, 36, 24, 16].includes(left) ? 40 : 0);
    if (worth > top) { top = worth; best = d; }
  }
  return best;
}

/** One dart: aimed, then thrown. A placed dart goes exactly where it wants it. */
export function botDart(o: DiceOptions, m: Match, skill: BotSkill, rnd: () => number = Math.random): D {
  const v = m.visit!, placing = m.roll.includes("place") && v.thrown === 0, at = aim(m.roll, v, o.placeWins, placing);
  if (placing || !at.segment) return at;
  const k = m.roll.reduce((n, s) => n * (HARDER[s] ?? 1), 1), hit = skill.hitAcc * k, r = rnd();
  const near = (): D => { const i = BOARD.indexOf(at.segment), q = rnd(); return { segment: BOARD[(i + (rnd() < .5 ? 1 : 19)) % 20], multiplier: q < .04 ? 3 : 1 }; };
  if (at.segment === 25) {
    const bull = .34 * hit, outer = .12 + .4 * hit;
    if (at.multiplier === 2 ? r < bull : r < bull * .5) return { segment: 25, multiplier: 2 };
    return r < bull + outer ? { segment: 25, multiplier: 1 } : { segment: BOARD[Math.floor(rnd() * 20)], multiplier: 1 };
  }
  if (at.multiplier === 3) {
    // Its average is what these come to: 60 a treble, 20 a single, about 5 for the numbers either side.
    const per = (skill.avg * k) / 3, treble = Math.max(0, (per - 8) / 62), single = Math.max(.05, Math.min(1 - treble, (per - 60 * treble - 5 * (1 - treble)) / 15));
    return r < treble ? at : r < treble + single ? { ...at, multiplier: 1 } : near();
  }
  if (at.multiplier === 2) {
    const p = (1 - (1 - skill.checkoutPct) ** (1 / 3)) * k + .01;
    return r < p ? at : r < p + (1 - p) * .4 ? MISS : r < p + (1 - p) * .8 ? { ...at, multiplier: 1 } : near();
  }
  return r < .45 + .5 * hit ? at : near();
}
