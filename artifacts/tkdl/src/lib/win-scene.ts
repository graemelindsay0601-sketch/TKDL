/**
 * Leg won, set won and game shot, the way they're shown on TV (Graeme, 30 Dec 2026). A scorer says who won and how; the scene
 * plays over whatever is on screen (WinSceneHost, in App) and goes by itself, so nothing in a game waits for it except a bot's
 * throw (sceneLeft). A tap skips it. Kept per device, with an off switch in the menu.
 */
import { isLite } from "./motion-mode.ts";

export type WinKind = "leg" | "set" | "match";
export type WinScene = {
  kind: WinKind; /** Who won, as shown. A pair is "Graeme & Ryan". */ name: string; seat: 0 | 1;
  /** Both sides for the score, with the winning leg or set already counted. */
  score?: { names: [string, string]; sets?: [number, number]; legs?: [number, number] };
  /** The finish: what was taken out, each dart, and how many darts the leg took. */
  out?: number; darts?: string[]; used?: number; average?: number;
  /** When there's no checkout to show ("Reached 20 first!"). */
  note?: string;
  /** Party games end on points or lives, not on a double, so it's "The winner is" rather than "Game shot". */
  party?: boolean;
  /** Instead of "and the leg". */
  line?: string;
};
const KEY = "tkdl:win-scenes";
export const winScenesOn = (): boolean => { try { return localStorage.getItem(KEY) !== "off"; } catch { return true; } };
export const setWinScenes = (on: boolean): void => { try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* storage off: they stay on */ } window.dispatchEvent(new Event("tkdl:win-scenes")); };

const LENGTH: Record<WinKind, number> = { leg: 2500, set: 3500, match: 5000 };
export const sceneLength = (k: WinKind, lite = isLite()): number => (lite ? Math.round(LENGTH[k] * .6) : LENGTH[k]);

let show: ((s: WinScene) => void) | null = null, until = 0, lastAt = 0;
export const onWinScene = (f: ((s: WinScene) => void) | null): void => { show = f; };
/** Milliseconds until the scene on screen has gone: a bot waits this long, so its darts can be seen. */
export const sceneLeft = (): number => Math.max(0, until - Date.now());
export const sceneOver = (): void => { until = 0; window.dispatchEvent(new Event("tkdl:scene-over")); };
/** The Gauntlet's three games are each a whole game to their own scorer, but not the match: they say "and the game" while this is on. */
let inGauntlet = false;
export const setInGauntlet = (on: boolean): void => { inGauntlet = on; };
export function playWin(given: WinScene): void {
  if (!show || !winScenesOn()) return;
  const s: WinScene = inGauntlet && given.kind === "match" && !given.party ? { ...given, kind: "leg", line: "and the game" } : given;
  until = Date.now() + sceneLength(s.kind); lastAt = Date.now(); show(s);
}
/** For games that only say who won at the very end: nothing if the scorer has just shown its own. */
export const playWinUnlessShown = (s: WinScene): void => { if (Date.now() - lastAt > 4000) playWin(s); };

/** What a throw's label means for the board: "D16" is the double 16. Anything typed or unknown gives null. */
export function finishBed(label: string | undefined): { n: number; ring: "double" | "treble" | "single" | "bull" | "outer" } | null {
  const t = (label ?? "").trim(); if (/^(bull|bullseye|d-?bull|db|50)$/i.test(t)) return { n: 25, ring: "bull" }; if (/^(25|sbull|outer bull)$/i.test(t)) return { n: 25, ring: "outer" };
  const m = /^([SDT]?)(\d{1,2})$/i.exec(t), n = Number(m?.[2]); if (!m || n < 1 || n > 20) return null;
  return { n, ring: /d/i.test(m[1]) ? "double" : /t/i.test(m[1]) ? "treble" : "single" };
}
/** "Graeme & Ryan" on two lines; one name on one. */
export const nameLines = (n: string): string[] => { const p = n.split(/\s+&\s+/); return p.length < 2 ? [n] : [p.slice(0, Math.ceil(p.length / 2)).join(" & "), `& ${p.slice(Math.ceil(p.length / 2)).join(" & ")}`]; };
