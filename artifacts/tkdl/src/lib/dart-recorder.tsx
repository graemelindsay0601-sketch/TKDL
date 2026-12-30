/**
 * Records every dart people throw in the games that don't keep their own log. GameScorer provides the log; the two
 * inputs all those games share (ModernParty and the classic DartInputBoard) report to it, so no game needs its own code.
 */
import { createContext, useContext, useLayoutEffect, useRef, type MutableRefObject } from "react";
import type { Dart } from "./dartboard";
import { useGameUndo } from "./snap-state";
import { addDart, undoTo, type Thrown } from "./dart-log";

export const DartRecorderContext = createContext<MutableRefObject<Thrown[]> | null>(null);

type Input = { onDart: (d: Dart) => void; onMiss: () => void; onUndo: () => void };
const MISS = { segment: 0, multiplier: 1 };

/**
 * The same three buttons, with each dart written down for whoever's turn it is. `at` is how many darts they have
 * thrown this visit. `seat` undefined: this game keeps its own darts, so nothing is recorded here.
 *
 * Undo puts the whole game back to before the last dart (useGameUndo), the written-down darts included. Only straight
 * after reopening the app is there nothing to go back to; then it is the game's own Undo, followed here.
 */
export function useRecordedInput(seat: number | undefined, at: number, input: Input, maxPerVisit = 3): Input {
  const log = useContext(DartRecorderContext);
  const game = useGameUndo();
  const undoing = useRef<string | null>(null);
  const key = `${seat}:${at}`;
  // The game's own Undo: only if it really goes back there and then (some have nothing to undo at that point, and a
  // change that comes later, like Tennis swapping the server, isn't the undo).
  useLayoutEffect(() => {
    if (!log || seat === undefined || undoing.current === null || undoing.current === key) return;
    undoing.current = null;
    undoTo(log.current, seat, at);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!log || seat === undefined) return input;
  const note = (d: { segment: number; multiplier: number }) => {
    undoing.current = null;
    if (at >= maxPerVisit) return; // a fourth dart is ignored by every game
    game?.remember();
    addDart(log.current, seat, at, d);
  };
  return {
    onDart: d => { note(d); input.onDart(d); },
    onMiss: () => { note(MISS); input.onMiss(); },
    onUndo: () => {
      undoing.current = null;
      if (game?.undo()) return;
      undoing.current = key; input.onUndo(); setTimeout(() => { undoing.current = null; }, 50);
    },
  };
}
