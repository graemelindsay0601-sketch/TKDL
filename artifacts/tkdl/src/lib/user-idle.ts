/**
 * Stop refreshing from the server when nobody is looking (Graeme, 23 Dec 2026). A screen left open,
 * like the tablet at work, used to keep asking the server for updates all day, which kept the
 * database awake (Neon bills for every hour it runs). After 10 minutes with no tap, key or scroll, or
 * while the tab is hidden, polling pauses; the next touch brings everything up to date straight away.
 * TKDL Live on a TV is the exception: it's meant to run unattended and doesn't use this.
 */
import { focusManager } from "@tanstack/react-query";

export const IDLE_MS = 10 * 60_000;
let lastInput = Date.now();
let idle = false;
const backListeners = new Set<() => void>();

export function isUserIdle(): boolean {
  return document.visibilityState !== "visible" || Date.now() - lastInput > IDLE_MS;
}

/** Run when the person comes back after being idle (refresh straight away instead of waiting a poll). */
export function onUserBack(fn: () => void): () => void {
  backListeners.add(fn);
  return () => { backListeners.delete(fn); };
}

/** Wrap a polling callback so it skips while nobody's looking. */
export function whenLooking<T extends unknown[]>(fn: (...a: T) => unknown): (...a: T) => void {
  return (...a: T) => { if (!isUserIdle()) void fn(...a); };
}

function setIdle(next: boolean) {
  if (next === idle) return;
  idle = next;
  // react-query pauses every refetchInterval while "unfocused" (refetchIntervalInBackground is off).
  focusManager.setFocused(next ? false : undefined);
  if (!next) for (const fn of backListeners) { try { fn(); } catch { /* one bad listener can't stop the rest */ } }
}

export function installIdleWatch(): void {
  const mark = () => { lastInput = Date.now(); if (idle && document.visibilityState === "visible") setIdle(false); };
  for (const ev of ["pointerdown", "keydown", "touchstart", "wheel", "scroll"]) window.addEventListener(ev, mark, { passive: true, capture: true });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") mark(); });
  window.setInterval(() => setIdle(isUserIdle()), 30_000);
}
