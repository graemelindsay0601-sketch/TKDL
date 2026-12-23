/**
 * Training (Graeme, 23 Dec 2026): Daily Coach tasks, the Practice Ladder and Monthly Challenges, all worked out from
 * solo practice games that have a personal-best number (practice_sessions.session_data.pb: value, better, unit).
 *
 *  - Coach: three tasks a day for each player, picked from their own last 60 days. Beat your usual in the game you
 *    play most, a focus game (doubles, finishing or scoring, in turn) and a number of games to finish. XP for each,
 *    a bonus for all three, a level every 250 XP.
 *  - Ladder: 18 steps in three tiers. Beat a step's target to unlock the next; a step only counts from the moment
 *    it was unlocked.
 *  - Monthly Challenges: three games each month, best score per player, points at the end of the month
 *    (100, 60, 40, 30, 20, then 10 for taking part), added up over the year.
 * Pure, so it can be tested on its own.
 */
export type Sess = { playerId: number; name?: string; gameKey: string; value: number; better: "high" | "low"; unit: string; at: Date };

const LONDON = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });
export const londonDay = (d: Date) => LONDON.format(d);
export const londonMonth = (d: Date) => londonDay(d).slice(0, 7);

export const GAME_NAMES: Record<string, string> = {
  bobs_27: "Bob's 27", two_thirds: "Two Thirds", doubles_lock: "Doubles Lock", catch_40: "Catch 40", nine_dart_121: "121",
  matchplay_checkouts: "Matchplay Checkouts", big_fish: "Big Fish", "501_double_out": "501", "301_double_out": "301", halve_it: "Halve-It",
  round_the_clock: "Round the Clock", around_the_world: "Around the World", high_score_9: "Best of 9 Darts", high_score: "High Score",
};
const nameOf = (k: string) => GAME_NAMES[k] ?? k.replace(/_/g, " ");
const meets = (v: number, target: number, better: "high" | "low") => better === "low" ? v <= target : v >= target;

function hash(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function median(a: number[]): number { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

/** A target a little past your usual, rounded the way the number is usually read. */
export function stretch(usual: number, better: "high" | "low", unit: string): number {
  const v = better === "high" ? usual * 1.05 : usual * 0.95;
  if (unit === "avg" || unit === "MPR") return Math.round(v * 10) / 10;
  if (v >= 200) return better === "high" ? Math.ceil(v / 10) * 10 : Math.floor(v / 10) * 10;
  return better === "high" ? Math.max(Math.ceil(v), Math.floor(usual) + 1) : Math.max(1, Math.min(Math.floor(v), Math.ceil(usual) - 1));
}

// ── Coach ────────────────────────────────────────────────────────────────────
export type Task = { id: "a" | "b" | "c"; kind: "beat" | "play" | "count"; text: string; xp: number;
  gameKey?: string; target?: number; better?: "high" | "low"; unit?: string; count?: number };
export const XP_PER_LEVEL = 250, ALL_DONE_BONUS = 25;

const FOCUS: { name: string; games: string[] }[] = [
  { name: "doubles", games: ["bobs_27", "two_thirds", "doubles_lock"] },
  { name: "finishing", games: ["catch_40", "nine_dart_121", "matchplay_checkouts"] },
  { name: "scoring", games: ["big_fish", "high_score_9", "501_double_out"] },
];

/** Today's three tasks for a player, from their games before today. */
export function coachTasks(playerId: number, day: string, history: Sess[]): Task[] {
  const dayStart = Date.parse(day + "T00:00:00Z");
  const past = history.filter(s => s.playerId === playerId && londonDay(s.at) < day);
  const recent = past.filter(s => s.at.getTime() >= dayStart - 30 * 86400000);
  const byGame = new Map<string, Sess[]>();
  for (const s of past) { const a = byGame.get(s.gameKey) ?? []; a.push(s); byGame.set(s.gameKey, a); }
  const beatTask = (id: "a" | "b", key: string, xp: number): Task | null => {
    const goes = (byGame.get(key) ?? []).sort((x, y) => y.at.getTime() - x.at.getTime()).slice(0, 10);
    if (goes.length < 2) return null;
    const { better, unit } = goes[0];
    const usual = median(goes.map(g => g.value)), target = stretch(usual, better, unit);
    const usualTxt = unit === "avg" ? usual.toFixed(1) : String(Math.round(usual));
    const what = unit === "avg" ? `a ${target} average` : better === "low" ? `${target} ${unit} or fewer` : `${target}+ ${unit}`;
    return { id, kind: "beat", gameKey: key, target, better, unit, xp, text: `${nameOf(key)}: ${what} (your usual is ${usualTxt})` };
  };
  const playTask = (id: "a" | "b", key: string): Task => ({ id, kind: "play", gameKey: key, xp: 20, text: `Play a game of ${nameOf(key)} on your own` });

  // A: beat your usual in the game you've played most this month.
  const counts = new Map<string, number>();
  for (const s of recent) counts.set(s.gameKey, (counts.get(s.gameKey) ?? 0) + 1);
  const top = [...counts.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]?.[0];
  const a = (top ? beatTask("a", top, 30) : null) ?? playTask("a", "big_fish");

  // B: today's focus (doubles, finishing, scoring in turn), the game in it you've played least lately.
  const n = Math.floor(dayStart / 86400000);
  const focus = FOCUS[(n + playerId) % FOCUS.length];
  const lastPlayed = (k: string) => Math.max(0, ...(byGame.get(k) ?? []).map(s => s.at.getTime()));
  const pool = focus.games.filter(k => k !== a.gameKey);
  const pick = [...pool].sort((x, y) => lastPlayed(x) - lastPlayed(y) || (hash(`${day}:${playerId}:${x}`) - hash(`${day}:${playerId}:${y}`)))[0];
  const bt = beatTask("b", pick, 30);
  const b: Task = bt ? { ...bt, text: `${focus.name[0].toUpperCase()}${focus.name.slice(1)}: ${bt.text}` } : { ...playTask("b", pick), text: `${focus.name[0].toUpperCase()}${focus.name.slice(1)}: play a game of ${nameOf(pick)} on your own` };

  // C: finish a few games; a bit more than you usually do on a day you practise.
  const perDay = new Map<string, number>();
  for (const s of recent) { const d = londonDay(s.at); perDay.set(d, (perDay.get(d) ?? 0) + 1); }
  const count = Math.max(2, Math.min(5, perDay.size ? Math.round(median([...perDay.values()])) + 1 : 2));
  const c: Task = { id: "c", kind: "count", count, xp: 15, text: `Finish ${count} practice games on your own` };
  return [a, b, c];
}

/** Is a task done by the games played that day? */
export function taskDone(t: Task, today: Sess[]): boolean {
  if (t.kind === "count") return today.length >= (t.count ?? 1);
  const games = today.filter(s => s.gameKey === t.gameKey);
  if (t.kind === "play") return games.length > 0;
  return games.some(s => meets(s.value, t.target!, t.better!));
}

export function dayXp(tasks: Task[], done: boolean[]): number {
  const xp = tasks.reduce((n, t, k) => n + (done[k] ? t.xp : 0), 0);
  return xp + (done.length === tasks.length && done.every(Boolean) ? ALL_DONE_BONUS : 0);
}
export function level(xp: number) { return { level: 1 + Math.floor(xp / XP_PER_LEVEL), into: xp % XP_PER_LEVEL, of: XP_PER_LEVEL }; }

/** Days in a row (ending today, or yesterday if nothing's done yet today) with at least one task done. */
export function coachStreak(doneDays: Set<string>, today: string): number {
  const prev = (d: string) => londonDay(new Date(Date.parse(d + "T12:00:00Z") - 86400000));
  let d = doneDays.has(today) ? today : prev(today), n = 0;
  while (doneDays.has(d)) { n++; d = prev(d); }
  return n;
}

// ── Ladder ───────────────────────────────────────────────────────────────────
export type Step = { tier: "Bronze" | "Silver" | "Gold"; gameKey: string; target: number; better: "high" | "low"; unit: string; text: string };
const step = (tier: Step["tier"], gameKey: string, target: number, better: "high" | "low", unit: string, text: string): Step => ({ tier, gameKey, target, better, unit, text });
export const LADDER: Step[] = [
  step("Bronze", "round_the_clock", 60, "low", "darts", "Round the Clock in 60 darts or fewer"),
  step("Bronze", "big_fish", 500, "high", "pts", "Big Fish: 500 points"),
  step("Bronze", "bobs_27", 50, "high", "pts", "Bob's 27: finish on 50 or more"),
  step("Bronze", "doubles_lock", 3, "high", "locked", "Doubles Lock: lock 3 doubles"),
  step("Bronze", "nine_dart_121", 1, "high", "finishes", "121: finish one"),
  step("Bronze", "501_double_out", 35, "high", "avg", "501 on your own: a 35 average"),
  step("Silver", "round_the_clock", 45, "low", "darts", "Round the Clock in 45 darts or fewer"),
  step("Silver", "big_fish", 800, "high", "pts", "Big Fish: 800 points"),
  step("Silver", "bobs_27", 150, "high", "pts", "Bob's 27: finish on 150 or more"),
  step("Silver", "two_thirds", 2, "high", "doubles", "Two Thirds: pass 2 doubles"),
  step("Silver", "catch_40", 30, "high", "pts", "Catch 40: 30 points"),
  step("Silver", "501_double_out", 45, "high", "avg", "501 on your own: a 45 average"),
  step("Gold", "halve_it", 300, "high", "pts", "Halve-It: 300 points"),
  step("Gold", "big_fish", 1100, "high", "pts", "Big Fish: 1,100 points"),
  step("Gold", "bobs_27", 300, "high", "pts", "Bob's 27: finish on 300 or more"),
  step("Gold", "two_thirds", 5, "high", "doubles", "Two Thirds: pass 5 doubles"),
  step("Gold", "nine_dart_121", 5, "high", "finishes", "121: finish 5"),
  step("Gold", "501_double_out", 60, "high", "avg", "501 on your own: a 60 average"),
];

/** How far up the ladder a player is. Sessions in any order. */
export function ladderProgress(sessions: Sess[]) {
  const sorted = [...sessions].sort((x, y) => x.at.getTime() - y.at.getTime());
  const done: { at: string; value: number }[] = [];
  let since = 0, best: number | null = null;
  for (const s of sorted) {
    const st = LADDER[done.length];
    if (!st) break;
    if (s.gameKey !== st.gameKey || s.at.getTime() < since) continue;
    if (best === null || (st.better === "low" ? s.value < best : s.value > best)) best = s.value;
    if (meets(s.value, st.target, st.better)) { done.push({ at: s.at.toISOString(), value: s.value }); since = s.at.getTime(); best = null; }
  }
  return { steps: done.length, done, bestOnCurrent: best, finished: done.length >= LADDER.length };
}

// ── Monthly Challenges ───────────────────────────────────────────────────────
export type Challenge = { gameKey: string; name: string; better: "high" | "low"; unit: string; text: string };
const ch = (gameKey: string, better: "high" | "low", unit: string, text: string): Challenge => ({ gameKey, name: nameOf(gameKey), better, unit, text });
/** In the order they come round, three a month. */
export const CHALLENGE_POOL: Challenge[] = [
  ch("big_fish", "high", "pts", "Highest Big Fish score"),
  ch("bobs_27", "high", "pts", "Highest Bob's 27"),
  ch("catch_40", "high", "pts", "Most Catch 40 points"),
  ch("501_double_out", "high", "avg", "Best 501 average (solo)"),
  ch("two_thirds", "high", "doubles", "Most Two Thirds doubles"),
  ch("halve_it", "high", "pts", "Highest Halve-It"),
  ch("nine_dart_121", "high", "finishes", "Most 121 finishes"),
  ch("round_the_clock", "low", "darts", "Fewest darts Round the Clock"),
  ch("matchplay_checkouts", "high", "pts", "Most Matchplay Checkouts points"),
  ch("doubles_lock", "high", "locked", "Most Doubles Lock doubles"),
];
export const MONTH_POINTS = [100, 60, 40, 30, 20], TOOK_PART = 10;

export function challengesFor(month: string): Challenge[] {
  const [y, m] = month.split("-").map(Number), n = y * 12 + (m - 1);
  const start = (n * 3) % CHALLENGE_POOL.length;
  return [0, 1, 2].map(k => CHALLENGE_POOL[(start + k) % CHALLENGE_POOL.length]);
}

export type Entry = { playerId: number; name: string; value: number; goes: number };
export function board(c: Challenge, sessions: Sess[]): Entry[] {
  const best = new Map<number, Entry>();
  for (const s of sessions) {
    if (s.gameKey !== c.gameKey || s.better !== c.better) continue;
    const cur = best.get(s.playerId);
    if (!cur) best.set(s.playerId, { playerId: s.playerId, name: s.name ?? "", value: s.value, goes: 1 });
    else { cur.goes++; if (c.better === "low" ? s.value < cur.value : s.value > cur.value) cur.value = s.value; }
  }
  return [...best.values()].sort((a, b) => (c.better === "low" ? a.value - b.value : b.value - a.value) || a.goes - b.goes || a.name.localeCompare(b.name));
}
/** Points for a finished board: ties share the higher place. */
export function boardPoints(entries: Entry[]): Map<number, number> {
  const out = new Map<number, number>();
  entries.forEach((e, k) => {
    let place = k; while (place > 0 && entries[place - 1].value === e.value) place--;
    out.set(e.playerId, MONTH_POINTS[place] ?? TOOK_PART);
  });
  return out;
}

/** The year's table from each month's sessions (months as YYYY-MM). */
export function yearTable(byMonth: Map<string, Sess[]>) {
  const tot = new Map<number, { playerId: number; name: string; points: number; wins: number }>();
  for (const [month, sessions] of byMonth) {
    for (const c of challengesFor(month)) {
      const b = board(c, sessions);
      for (const [pid, pts] of boardPoints(b)) {
        const name = b.find(e => e.playerId === pid)!.name;
        const t = tot.get(pid) ?? { playerId: pid, name, points: 0, wins: 0 };
        t.points += pts; if (pts === MONTH_POINTS[0]) t.wins++;
        tot.set(pid, t);
      }
    }
  }
  return [...tot.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || a.name.localeCompare(b.name));
}
