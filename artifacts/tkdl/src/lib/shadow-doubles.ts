/**
 * Shadow Doubles (pure, unit-tested): you and a teammate's Shadow against a pair of Shadows.
 *
 * Whose visit is next comes from replaying the real dart log with the shared rules (the same way Career
 * pairs seats a bot partner), so it always agrees with the scorer: each side's visits alternate between
 * its two players across the match (A1, B1, A2, B2 ...). On your side, seat 0 is you; seat 1 is your partner's
 * Shadow. On theirs, seat 0 and seat 1 are the two opposing Shadows.
 */
import { pairsSeat, replay, type X01Format } from "./darts-rules.ts";
import { botLevelForAverage, botX01Visit, getBotConfig, type BotConfig, type ShadowProfile } from "./bot-engine.ts";
import type { Dart } from "./dartboard.ts";

export type DoublesSides = { partner: ShadowProfile; opponents: [ShadowProfile, ShadowProfile] };

export const doublesFormat = (bestOfLegs: number): X01Format =>
  ({ startingScore: 501, inRule: "STRAIGHT", outRule: "DOUBLE", unit: "LEGS", bestOfLegs }) as X01Format;

export const shadowBot = (p: ShadowProfile): BotConfig => ({ ...getBotConfig(botLevelForAverage(Number(p.computedAvg) || 0)), shadowProfile: p });

/** Which seat throws next for `side`, from the darts so far. */
export function doublesSeat(format: X01Format, firstThrower: 0 | 1, darts: readonly Dart[], side: 0 | 1): 0 | 1 {
  try { return pairsSeat(replay(format, firstThrower, darts).visits, side, 2).member; }
  catch { return 0; }
}

/** Who that seat is: null for you. */
export function seatPlayer(sides: DoublesSides, side: 0 | 1, seat: 0 | 1): ShadowProfile | null {
  if (side === 0) return seat === 0 ? null : sides.partner;
  return sides.opponents[seat];
}

/** The next Shadow visit for `side`, or null when it's your turn to throw. */
export function doublesVisit(format: X01Format, firstThrower: 0 | 1, darts: readonly Dart[], side: 0 | 1, sides: DoublesSides,
  ctx: { remaining: number; opened: boolean; otherRemaining: number }): Dart[] | null {
  const who = seatPlayer(sides, side, doublesSeat(format, firstThrower, darts, side));
  if (!who) return null;
  return botX01Visit(ctx.remaining, true, shadowBot(who), { opened: ctx.opened, pressure: ctx.otherRemaining <= 170 }) as Dart[];
}
