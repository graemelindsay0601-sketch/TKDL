/**
 * Match resume for every game.
 *
 * Scorer components keep their game state in plain useState. Inside a
 * <SnapStateProvider>, useSnapState works exactly like useState but also
 * copies each value into a shared store, which the page saves to
 * localStorage. If the phone kills the app (another app opened, signal lost
 * and the page reloads, battery saver), the page can mount the same scorer
 * again with that store and every converted value picks up where it was.
 *
 * Only plain JSON values (numbers, strings, arrays, plain objects) are kept.
 * Sets, Maps, functions and the like are skipped and start fresh, which is
 * why each scorer's bigger engines (X01, Cricket) also keep their own,
 * stricter recovery in scorer-recovery.ts.
 *
 * Keys are "<Component>.<variable>", written by hand-free conversion, so two
 * scorers never share a key. Outside a provider useSnapState is just useState.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type MutableRefObject, type ReactNode, type SetStateAction } from "react";

export type SnapValues = Record<string, unknown>;

type SnapStore = {
  values: SnapValues; changed: () => void;
  /** Undo (see useGameUndo): how to put each value back, what to clear, timers still to go off, and the game before each dart. */
  put: Map<string, (v: unknown) => void>; cleared: Set<() => void>; timers: Set<ReturnType<typeof setTimeout>>; before: SnapValues[];
};

const SnapCtx = createContext<SnapStore | null>(null);

function isPlain(value: unknown, depth = 0): boolean {
  if (depth > 12) return false;
  if (value === null) return true;
  const t = typeof value;
  if (t === "string" || t === "boolean") return true;
  if (t === "number") return Number.isFinite(value as number);
  if (t !== "object") return false;
  if (Array.isArray(value)) return value.every(v => isPlain(v, depth + 1));
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.values(value as Record<string, unknown>).every(v => v === undefined || isPlain(v, depth + 1));
}

export function SnapStateProvider({ initial, onChange, children }: {
  /** Values from a saved snapshot to restore, or null for a fresh game. */
  initial: SnapValues | null;
  /** Called (debounced) with the full set of values whenever any changes. */
  onChange: (values: SnapValues) => void;
  children: ReactNode;
}) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [store] = useState<SnapStore>(() => {
    const values: SnapValues = { ...(initial ?? {}) };
    let timer: number | null = null;
    const flush = () => { timer = null; onChangeRef.current({ ...values }); };
    return {
      values, put: new Map(), cleared: new Set(), timers: new Set(), before: [],
      changed: () => {
        if (timer !== null) return;
        timer = window.setTimeout(flush, 120);
      },
    };
  });
  // The phone can freeze the page right after it is hidden, so save at once.
  useEffect(() => {
    const now = () => onChangeRef.current({ ...store.values });
    const onHide = () => { if (document.visibilityState === "hidden") now(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", now);
    return () => { document.removeEventListener("visibilitychange", onHide); window.removeEventListener("pagehide", now); };
  }, [store]);
  return <SnapCtx.Provider value={store}>{children}</SnapCtx.Provider>;
}

export function useSnapState<T>(key: string, init?: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const store = useContext(SnapCtx);
  const [value, setValue] = useState<T>(() => {
    if (store && Object.prototype.hasOwnProperty.call(store.values, key)) return store.values[key] as T;
    return typeof init === "function" ? (init as () => T)() : (init as T);
  });
  // Before other effects, so "Next player" (which throws the rest of the visit from an effect) sees where things stand.
  useLayoutEffect(() => {
    if (!store) return;
    if (isPlain(value)) store.values[key] = value;
    else delete store.values[key];
    store.changed();
  }, [store, key, value]);
  usePut(store, key, setValue as (v: unknown) => void);
  return [value, setValue];
}

/**
 * A ref (each player's darts and running stats) that is kept with the match, so a game resumed after the
 * phone closed the app still has the darts thrown before it. It is copied to the store after each render;
 * the state change that comes with every dart is what saves it.
 */
export function useSnapRef<T>(key: string, init: () => T): MutableRefObject<T> {
  const store = useContext(SnapCtx);
  const [ref] = useState<MutableRefObject<T>>(() => ({ current: store && Object.prototype.hasOwnProperty.call(store.values, key) ? structuredClone(store.values[key]) as T : init() }));
  useLayoutEffect(() => { if (store) store.values[key] = ref.current; });
  usePut(store, key, v => { ref.current = v as T; });
  return ref;
}

function usePut(store: SnapStore | null, key: string, put: (v: unknown) => void) {
  const latest = useRef(put); latest.current = put;
  useLayoutEffect(() => {
    if (!store) return;
    const f = (v: unknown) => latest.current(v);
    store.put.set(key, f);
    return () => { if (store.put.get(key) === f) store.put.delete(key); };
  }, [store, key]);
}

/** Is this inside a provider already? (GameScorer brings its own when the page has none.) */
export const useHasSnapState = () => useContext(SnapCtx) !== null;
/** The game's pending timers, so Undo can call off what the undone dart had set going. */
export const useSnapTimers = () => useContext(SnapCtx)?.timers ?? null;
/** For a message on screen that isn't part of the game: clear it when a dart is undone. */
export function useOnUndo(clear: () => void) {
  const store = useContext(SnapCtx);
  const latest = useRef(clear); latest.current = clear;
  useEffect(() => { if (!store) return; const f = () => latest.current(); store.cleared.add(f); return () => { store.cleared.delete(f); }; }, [store]);
}

/**
 * One Undo for every party and group game (Graeme, 30 Dec 2026: "if a dart is undone it should just correct"). Many of
 * them only took the dart off the screen and kept what it had done. The whole game is remembered before each dart and
 * put back as it was, into the previous player's turn if need be. `undo` is false when there is nothing to go back to
 * (straight after reopening the app), and the game's own Undo is used instead.
 */
export function useGameUndo(): { remember: () => void; undo: () => boolean } | null {
  const store = useContext(SnapCtx);
  if (!store) return null;
  return {
    remember: () => {
      try { store.before.push(structuredClone(store.values)); if (store.before.length > 60) store.before.shift(); } catch { store.before.length = 0; }
      store.changed(); // a dart that changes nothing on screen is still a dart thrown
    },
    undo: () => {
      const was = store.before.pop();
      if (!was) return false;
      store.timers.forEach(clearTimeout); store.timers.clear();
      for (const [key, put] of store.put) {
        if (!Object.prototype.hasOwnProperty.call(was, key)) continue;
        if (JSON.stringify(was[key]) !== JSON.stringify(store.values[key])) { store.values[key] = was[key]; put(was[key]); }
      }
      store.cleared.forEach(f => f());
      store.changed();
      return true;
    },
  };
}
