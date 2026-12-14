import { useEffect, useState } from "react";
// Lite mode for older devices: stops looping and entrance animations (the biggest cost on slow tablets) and hides
// the falling seasonal effects. Everything else on screen stays the same. Per device, stored in localStorage.
//   "auto" (default): Lite only if the device asks for reduced motion or measures slow (checked at most every 14 days)
//   "full": always the full effects    "lite": always Lite
export type MotionMode = "auto" | "full" | "lite";
const MODE_KEY = "tkdl:motion";
const CHECK_KEY = "tkdl:motion-check"; // { slow: boolean, fps: number, at: number }
const RECHECK_MS = 14 * 24 * 60 * 60 * 1000;
const SLOW_FPS = 40;

const read = <T,>(k: string, fallback: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off: falls back to full effects */ } };

export function getMotionMode(): MotionMode {
  const m = read<string>(MODE_KEY, "auto");
  return m === "full" || m === "lite" ? m : "auto";
}
export function getMotionCheck(): { slow: boolean; fps: number; at: number } | null { return read(CHECK_KEY, null); }

function reducedMotion() { try { return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false; } catch { return false; } }

/** Whether Lite is on for this device right now. */
export function isLite(): boolean {
  const mode = getMotionMode();
  if (mode !== "auto") return mode === "lite";
  return reducedMotion() || !!getMotionCheck()?.slow;
}

export function applyMotionMode() {
  document.documentElement.classList.toggle("lite-motion", isLite());
  window.dispatchEvent(new Event("tkdl-motion"));
}

export function setMotionMode(mode: MotionMode) {
  write(MODE_KEY, mode);
  applyMotionMode();
}

/** Measure how smoothly this device draws once the app has settled, and switch Lite on if it struggles.
 *  Uses the median frame time over 3 seconds, so a one-off busy moment (data arriving, a page opening) can't trip it. */
export function scheduleMotionCheck() {
  if (getMotionMode() !== "auto") return;
  const last = getMotionCheck();
  if (last && Date.now() - last.at < RECHECK_MS) return;
  window.setTimeout(() => {
    if (document.visibilityState !== "visible") return;
    const gaps: number[] = []; let prev = performance.now(); const t0 = prev;
    const tick = (now: number) => {
      gaps.push(now - prev); prev = now;
      if (now - t0 < 3000) { requestAnimationFrame(tick); return; }
      if (document.visibilityState !== "visible" || gaps.length < 10) return; // went to background: try next launch
      const sorted = gaps.slice(1).sort((x, y) => x - y);
      const median = sorted[Math.floor(sorted.length / 2)];
      const fps = Math.round(1000 / median);
      write(CHECK_KEY, { slow: fps < SLOW_FPS, fps, at: Date.now() });
      applyMotionMode();
    };
    requestAnimationFrame(tick);
  }, 8000);
}

/** Live on/off state for switches (sidebar, Settings), kept in step across them. */
export function useLiteMotion(): [boolean, () => void] {
  const [lite, setLite] = useState(isLite());
  useEffect(() => { const on = () => setLite(isLite()); window.addEventListener("tkdl-motion", on); return () => window.removeEventListener("tkdl-motion", on); }, []);
  return [lite, () => setMotionMode(isLite() ? "full" : "lite")];
}
