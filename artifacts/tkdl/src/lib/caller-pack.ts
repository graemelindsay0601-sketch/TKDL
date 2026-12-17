/**
 * Recorded caller voice ("Daniel", lively). Short mp3 clips in /caller/, one per call:
 * every visit score (score_0 to score_180), every finish ("You require …", require_2 to require_170),
 * game on / game shot calls, and one clip per player first name (name_graeme …).
 *
 * Clips are only fetched the first time they are needed, then the browser keeps them
 * (the server sends them with a month-long cache), so a phone downloads each call once.
 * Calls play one after another and never overlap. A player with no name clip yet
 * (for example someone who joined after the pack was made) is simply called without a name.
 */

/** Player first names that have a recorded clip. Add a name here when its clip is added to /caller/. */
export const CALLER_NAMES = new Set([
  "graeme", "sean", "richard", "ryan", "robert", "cavan", "kyle", "ronnie", "jamie", "cameron", "scott",
  "aiden", "brodie", "joanna", "roddie",
]);

/** Scores that can't be finished in three darts. A caller never says "you require" for these. */
const BOGEY = new Set([169, 168, 166, 165, 163, 162, 159]);

export function isCallableFinish(n: number): boolean {
  return Number.isInteger(n) && n >= 2 && n <= 170 && !BOGEY.has(n);
}

/** "Graeme Lindsay" -> "graeme" if it has a clip, otherwise null. */
export function nameClip(name: string | null | undefined): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
  return first && CALLER_NAMES.has(first) ? `name_${first}` : null;
}

const ON_KEY = "tkdl:caller-on";

/** The player's own switch. Off until they turn it on, on each device. */
export function isCallerOn(): boolean {
  try { return localStorage.getItem(ON_KEY) === "1"; } catch { return false; }
}
export function setCallerOn(on: boolean): void {
  try { if (on) localStorage.setItem(ON_KEY, "1"); else localStorage.removeItem(ON_KEY); } catch { /* ignore */ }
  try { window.dispatchEvent(new Event("tkdl:caller-change")); } catch { /* ignore */ }
}

const cache = new Map<string, HTMLAudioElement>();
// Calls wait in groups ("Sixty" / "Graeme, you require forty"), so falling behind drops whole groups, never half of one.
const queue: string[][] = [];
let current: string[] = [];
let playing = false;

function clip(key: string): HTMLAudioElement {
  let a = cache.get(key);
  if (!a) {
    a = new Audio(`/caller/${key}.mp3`);
    a.preload = "auto";
    cache.set(key, a);
  }
  return a;
}

function next(): void {
  if (!current.length) current = queue.shift() ?? [];
  const key = current.shift();
  if (!key) { playing = false; return; }
  playing = true;
  const a = clip(key);
  const done = () => { a.onended = null; a.onerror = null; window.setTimeout(next, 120); };
  a.onended = done;
  a.onerror = done;
  try {
    a.currentTime = 0;
    const p = a.play();
    if (p && typeof p.catch === "function") p.catch(done);
  } catch { done(); }
}

/** Queue one or more calls, e.g. ["score_140"] or ["name_graeme", "require_40"]. Never throws. */
export function call(keys: (string | null | undefined)[]): void {
  if (typeof window === "undefined" || typeof Audio === "undefined") return;
  const group = keys.filter((k): k is string => !!k);
  if (!group.length) return;
  queue.push(group);
  // Never fall far behind a fast game: keep the newest two groups waiting, but always keep a game shot.
  while (queue.length > 2) {
    const i = queue.findIndex(g => !g.some(k => k.startsWith("game_shot")));
    if (i < 0 || i === queue.length - 1) break;
    queue.splice(i, 1);
  }
  if (!playing) next();
}

/** Stop anything playing or waiting. */
export function stopCalls(): void {
  queue.length = 0;
  current = [];
  for (const a of cache.values()) { try { a.pause(); } catch { /* ignore */ } }
  playing = false;
}

/** Fetch the clips a game is likely to need first, so the opening calls aren't late. */
export function warmUp(names: (string | null | undefined)[]): void {
  if (typeof window === "undefined" || typeof Audio === "undefined") return;
  for (const k of ["game_on", "to_throw_first", "score_0", "score_60", "score_100", "score_140", "score_180", "game_shot_leg", ...names.map(nameClip)]) if (k) clip(k);
}

/** What the caller says after a visit: the score (nothing on a checkout, the game shot covers it). */
export function visitKeys(score: number, left: number): string[] {
  if (left === 0) return [];
  return [`score_${Math.max(0, Math.min(180, Math.round(score)))}`];
}

/** "Graeme, you require 40" for the player stepping up, if they are on a finish. */
export function requireKeys(name: string | null | undefined, remaining: number): string[] {
  if (!isCallableFinish(remaining)) return [];
  const n = nameClip(name);
  return n ? [n, `require_${remaining}`] : [`require_${remaining}`];
}

/** Cricket: what the caller says after a visit. "White horse!" for three different trebles, else "N marks!",
 *  then "Twenties closed!" for the highest number this visit shut (the bull counts as 25). */
export function cricketVisitKeys(darts: { segment: number; multiplier: number }[], nums: number[], before: number[], after: number[]): string[] {
  const inPlay = new Set(nums);
  const marks = darts.reduce((n, d) => n + (inPlay.has(d.segment) ? d.multiplier : 0), 0);
  const trebles = darts.filter(d => d.multiplier === 3 && inPlay.has(d.segment) && d.segment !== 25);
  const whiteHorse = darts.length === 3 && trebles.length === 3 && new Set(trebles.map(d => d.segment)).size === 3;
  const out: string[] = [];
  if (whiteHorse) out.push("white_horse");
  else if (marks > 0) out.push(`marks_${Math.min(9, marks)}`);
  const shut = nums.map((n, i) => ({ n, i })).find(({ i }) => (before[i] ?? 0) < 3 && (after[i] ?? 0) >= 3);
  if (shut && (shut.n === 25 || (shut.n >= 15 && shut.n <= 20))) out.push(shut.n === 25 ? "closed_bull" : `closed_${shut.n}`);
  return out;
}
