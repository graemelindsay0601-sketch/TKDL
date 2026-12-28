/**
 * Auto-scorers (Graeme, 28 Dec 2026): one way in for darts from any board that scores itself, so the scorer
 * doesn't care where they came from. Each source turns what its board says into these events:
 *
 * - dart: where one dart landed (segment 1-20, 25 for the bull, 0 for a miss or bounce-out; multiplier 0-3);
 * - takeout: the player is pulling the darts out ("start"), and the board is clear again ("end");
 * - status: whether the board is ready, in words for the screen.
 *
 * Sources so far: a test board (pretends to be a board, for trying the whole flow without one). Scolia goes in
 * once Scolia give API access and their documentation: nothing here guesses how their API works.
 */
import { useSyncExternalStore } from "react";
import type { Dart } from "@/lib/dartboard";

export type BoardEvent =
  | { kind: "dart"; segment: number; multiplier: 0 | 1 | 2 | 3; x?: number; y?: number; at: number }
  | { kind: "takeout"; phase: "start" | "end"; at: number }
  | { kind: "status"; ready: boolean; text: string; at: number };

/** The scorer's own dart for a board's reading, labelled the way the keypad labels it. */
export function toDart(segment: number, multiplier: number): Dart {
  if (!segment || !multiplier) return { segment: 0, multiplier: 1, value: 0, label: "Miss" };
  if (segment === 25) return multiplier >= 2 ? { segment: 25, multiplier: 2, value: 50, label: "DB" } : { segment: 25, multiplier: 1, value: 25, label: "Bull" };
  const m = Math.min(3, Math.max(1, Math.round(multiplier))) as 1 | 2 | 3;
  if (segment < 1 || segment > 20) return { segment: 0, multiplier: 1, value: 0, label: "Miss" };
  return { segment, multiplier: m, value: segment * m, label: m === 1 ? String(segment) : m === 2 ? `D${segment}` : `T${segment}` };
}

export type SourceId = "off" | "test" | "scolia";
export type SourceInfo = { id: SourceId; name: string; note: string; ready: boolean };
export const SOURCES: SourceInfo[] = [
  { id: "test", name: "Test board", note: "Pretends to be a board: throw darts from buttons to try the whole flow.", ready: true },
  { id: "scolia", name: "Scolia", note: "Waiting on API access from Scolia. Once they send their documentation and a key, this connects to your board.", ready: false },
];

type State = { source: SourceId; connected: boolean; status: string; boardReady: boolean; log: BoardEvent[] };
let state: State = { source: "off", connected: false, status: "Off", boardReady: false, log: [] };
const listeners = new Set<() => void>();
const eventListeners = new Set<(e: BoardEvent) => void>();
const set = (s: Partial<State>) => { state = { ...state, ...s }; listeners.forEach(l => l()); };

/** Pass a board's event on to the scorer (and the little log on the auto-scorer panel). */
export function emit(e: BoardEvent) {
  if (!state.connected) return;
  if (e.kind === "status") set({ boardReady: e.ready, status: e.text });
  set({ log: [e, ...state.log].slice(0, 12) });
  eventListeners.forEach(l => l(e));
}

/** The scorer listens here. Returns the stop function. */
export function onBoardEvent(fn: (e: BoardEvent) => void): () => void {
  eventListeners.add(fn);
  return () => { eventListeners.delete(fn); };
}

export function connect(source: SourceId) {
  const info = SOURCES.find(s => s.id === source);
  if (!info || !info.ready) { set({ source: "off", connected: false, status: info ? info.note : "Off", boardReady: false }); return; }
  set({ source, connected: true, status: "Connected", log: [] });
  emit({ kind: "status", ready: true, text: "Ready", at: Date.now() });
}
export function disconnect() { set({ source: "off", connected: false, status: "Off", boardReady: false, log: [] }); }

export function useAutoScorer(): State {
  return useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => state, () => state);
}

// ── Test board ────────────────────────────────────────────────────────────────
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
/** A dart aimed at a bed, landing where a decent pub player's might: usually the bed, sometimes the single or a neighbour. */
export function testThrow(aim: { segment: number; multiplier: 1 | 2 | 3 } | "random") {
  let seg: number, mult: 0 | 1 | 2 | 3;
  if (aim === "random") {
    const r = Math.random();
    seg = r < 0.04 ? 25 : ORDER[Math.floor(Math.random() * 20)];
    mult = seg === 25 ? (Math.random() < 0.3 ? 2 : 1) : r < 0.12 ? 3 : r < 0.2 ? 2 : 1;
  } else {
    seg = aim.segment; mult = aim.multiplier;
    const r = Math.random();
    if (aim.segment !== 25 && aim.multiplier > 1 && r < 0.55) mult = 1; // missed the bed, kept the number
    else if (aim.segment !== 25 && r > 0.85) { const i = ORDER.indexOf(seg); seg = ORDER[(i + (Math.random() < 0.5 ? 19 : 1)) % 20]; mult = 1; }
  }
  emit({ kind: "dart", segment: seg, multiplier: mult, at: Date.now() });
}
export const testBounce = () => emit({ kind: "dart", segment: 0, multiplier: 0, at: Date.now() });
export function testTakeout() {
  emit({ kind: "takeout", phase: "start", at: Date.now() });
  setTimeout(() => emit({ kind: "takeout", phase: "end", at: Date.now() }), 900);
}
