/**
 * Dice Darts records, the daily challenge and what its achievements count (Graeme, 30 Dec 2026). Pure: the rows come from
 * dice-records-db.ts. Everything is worked out from what each finished game saved in session_data.dice
 * (tkdl/src/lib/dice-darts.ts `record`), so nothing has to be kept in step.
 */
import type { AreaFacts } from "./achievements-v2/evaluate.ts";

type Colour = "noob" | "casual" | "corrupt" | "normal";
export const DICE_SIDES: Record<string, Colour> = {
  single_use: "noob", extra_turn: "noob", even: "noob", odd: "noob", counter: "noob", place: "noob",
  double_points: "casual", off_hand: "casual", bonus50: "casual", lose_dart: "casual", extra_dart: "casual", double_in: "casual",
  no_flights: "corrupt", flights_first: "corrupt", three_together: "corrupt", kneel: "corrupt", steps_back: "corrupt", bull_only: "corrupt",
};
const DICE_COLOURS = ["noob", "casual", "corrupt"] as const;

type Seat = { legs?: number; sets?: number; total?: number; avg?: number; best?: number; darts?: number; wins?: Partial<Record<Colour, number>> };
export type DiceSaved = {
  start?: number; seats?: Seat[]; rolls?: [number, string[]][]; counts?: Record<string, number>[]; last?: string[];
  by?: Record<string, [number, number, number, number]>[]; cols?: Partial<Record<Colour, [number, number]>>[]; max?: string[][];
  legs?: { w: number; c: Colour | null; r: string[]; from: number; darts: number }[];
  daily?: { day: string; score: number; rolls: string[] }; bot?: { seat: number; level: number };
};
/** `ids`: everyone in throwing order; null for the bot. `winner`: their place in it. */
export type DiceGame = { id: number; at: Date; ids: (number | null)[]; winner: number | null; dice: DiceSaved };

const num = (x: unknown) => (Number.isFinite(Number(x)) ? Number(x) : 0);
const people = (g: DiceGame) => !g.dice.daily && !g.dice.bot && g.ids.length > 1 && g.ids.every(i => i !== null);
const oldestFirst = (games: DiceGame[]) => [...games].sort((a, b) => a.at.getTime() - b.at.getTime() || a.id - b.id);

// ── The Dice King ────────────────────────────────────────────────────────────

export type Reign = { playerId: number; since: string; beat: number | null; defences: number };
/** The first winner takes the title. After that it only changes hands when the king plays and somebody else wins. */
export function reigns(games: DiceGame[]): Reign[] {
  const out: Reign[] = [];
  for (const g of oldestFirst(games)) {
    if (!people(g) || g.winner === null) continue;
    const king = out.at(-1), who = g.ids[g.winner]!;
    if (!king) out.push({ playerId: who, since: g.at.toISOString(), beat: null, defences: 0 });
    else if (g.ids.includes(king.playerId)) { if (who === king.playerId) king.defences++; else out.push({ playerId: who, since: g.at.toISOString(), beat: king.playerId, defences: 0 }); }
  }
  return out;
}

// ── The records page ─────────────────────────────────────────────────────────

const MIN_VISITS = 3, MIN_DARTS = 15;
const one = (x: number) => Math.round(x * 10) / 10;
export function diceRecords(games: DiceGame[], known: Set<number>) {
  // Somebody who has left the league can't hold a record nobody can put a name to.
  const list = oldestFirst(games).filter(g => g.ids.every(i => i === null || known.has(i))), real = list.filter(people);
  type P = { id: number; played: number; won: number; legs: number; darts: number; scored: number; best: number; wins: Record<Colour, number>; cols: Record<Colour, [number, number]>; sides: Map<string, [number, number]>; rolls: Map<string, number> };
  const by = new Map<number, P>();
  const of = (id: number) => by.get(id) ?? by.set(id, { id, played: 0, won: 0, legs: 0, darts: 0, scored: 0, best: 0, wins: { noob: 0, casual: 0, corrupt: 0, normal: 0 }, cols: { noob: [0, 0], casual: [0, 0], corrupt: [0, 0], normal: [0, 0] }, sides: new Map(), rolls: new Map() }).get(id)!;
  const pairs = new Map<string, { a: number; b: number; aWins: number; bWins: number; last: string }>();
  type Best = { playerId: number; value: number; at: string; sides: string[] } | null;
  let visit: Best = null, average: Best = null, finish: Best = null, quick: Best = null;
  for (const g of list) {
    const at = g.at.toISOString(), human = people(g);
    g.ids.forEach((id, i) => {
      if (id === null) return;
      const p = of(id), s = g.dice.seats?.[i] ?? {};
      for (const [k, [v, , pts]] of Object.entries(g.dice.by?.[i] ?? {})) if (DICE_SIDES[k]) { const x = p.sides.get(k) ?? [0, 0]; p.sides.set(k, [x[0] + num(v), x[1] + num(pts)]); }
      for (const [k, n] of Object.entries(g.dice.counts?.[i] ?? countOf(g.dice, i))) if (DICE_SIDES[k]) p.rolls.set(k, (p.rolls.get(k) ?? 0) + num(n));
      if (!human) return;
      p.played++; if (g.winner === i) p.won++;
      p.legs += num(s.total ?? s.legs); p.darts += num(s.darts); p.scored += (num(s.avg) * num(s.darts)) / 3; p.best = Math.max(p.best, num(s.best));
      for (const c of Object.keys(p.wins) as Colour[]) { p.wins[c] += num(s.wins?.[c]); const [d, pts] = g.dice.cols?.[i]?.[c] ?? [0, 0]; p.cols[c] = [p.cols[c][0] + num(d), p.cols[c][1] + num(pts)]; }
      if (num(s.best) > (visit?.value ?? 0)) { const from = Object.entries(g.dice.by?.[i] ?? {}).filter(([, x]) => num(x[3]) === num(s.best)).map(([k]) => k); visit = { playerId: id, value: num(s.best), at, sides: from }; }
      if (num(s.darts) >= MIN_DARTS && num(s.avg) > (average?.value ?? 0)) average = { playerId: id, value: num(s.avg), at, sides: [] };
    });
    if (!human) continue;
    for (const l of g.dice.legs ?? []) {
      const id = g.ids[l.w]; if (id === null || id === undefined) continue;
      if (num(l.from) > (finish?.value ?? 0)) finish = { playerId: id, value: num(l.from), at, sides: l.r ?? [] };
      if (g.dice.start === 501 && num(l.darts) >= 6 && num(l.darts) < (quick?.value ?? Infinity)) quick = { playerId: id, value: num(l.darts), at, sides: l.r ?? [] };
    }
    if (g.ids.length === 2 && g.winner !== null) {
      const [a, b] = [...g.ids as number[]].sort((x, y) => x - y), k = `${a}-${b}`, p = pairs.get(k) ?? { a, b, aWins: 0, bWins: 0, last: at };
      if (g.ids[g.winner] === a) p.aWins++; else p.bWins++; p.last = at; pairs.set(k, p);
    }
  }
  const players = [...by.values()].map(p => {
    const sides = [...p.sides].filter(([, [v]]) => v >= MIN_VISITS).map(([side, [v, pts]]) => ({ side, visits: v, avg: one(pts / v) })).sort((x, y) => y.avg - x.avg || y.visits - x.visits);
    const most = [...p.rolls].sort((x, y) => y[1] - x[1])[0];
    return { id: p.id, played: p.played, won: p.won, legs: p.legs, average: p.darts ? one((p.scored / p.darts) * 3) : null, best: p.best, wins: p.wins,
      lucky: sides.length > 1 ? sides[0] : null, unlucky: sides.length > 1 ? sides.at(-1)! : null, most: most ? { side: most[0], times: most[1] } : null, sidesSeen: p.rolls.size };
  }).sort((a, b) => b.won - a.won || (b.played ? b.won / b.played : 0) - (a.played ? a.won / a.played : 0) || (b.average ?? 0) - (a.average ?? 0));
  const colours = DICE_COLOURS.map(c => ({ colour: c, top: [...by.values()].filter(p => p.cols[c][0] >= MIN_DARTS).map(p => ({ id: p.id, avg: one((p.cols[c][1] / p.cols[c][0]) * 3), wins: p.wins[c] })).sort((a, b) => b.avg - a.avg).slice(0, 3) }));
  const all = reigns(list);
  return { games: real.length, king: all.at(-1) ?? null, past: all.slice(0, -1).reverse().slice(0, 5), players, colours,
    pairs: [...pairs.values()].sort((x, y) => y.aWins + y.bWins - x.aWins - x.bWins || y.last.localeCompare(x.last)).slice(0, 12), best: { visit, average, finish, quick } as Record<"visit" | "average" | "finish" | "quick", Best> };
}
const countOf = (d: DiceSaved, i: number) => { const n: Record<string, number> = {}; for (const [who, roll] of d.rolls ?? []) if (who === i) for (const k of roll) n[k] = (n[k] ?? 0) + 1; return n; };

// ── The daily challenge ──────────────────────────────────────────────────────

export const DAILY_VISITS = 8;
/** The same eight sides for everybody on a London day: three green, three blue, two red, none twice. Counter Attack needs somebody to hit and Bullseye +50 is fifty for nothing, so they stay out. */
export function dailyRolls(day: string): string[] {
  let h = 2166136261; for (const c of `dice:${day}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rnd = () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const mix = <T,>(l: T[]) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const from = (c: Colour, n: number) => mix(Object.keys(DICE_SIDES).filter(k => DICE_SIDES[k] === c && k !== "counter" && k !== "bonus50")).slice(0, n);
  return mix([...from("noob", 3), ...from("casual", 3), ...from("corrupt", 2)]);
}
const LONDON = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });
export const londonDay = (d: Date) => LONDON.format(d);
const dayBefore = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);

/** A go that counts: played on its own day (or finished within three hours of midnight), with that day's rolls. */
export function dailyScore(g: DiceGame): { day: string; playerId: number; score: number; at: Date } | null {
  const d = g.dice.daily, id = g.ids[0];
  if (!d || id === null || id === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(String(d.day))) return null;
  if (d.day !== londonDay(g.at) && d.day !== londonDay(new Date(g.at.getTime() - 3 * 3600000))) return null;
  if (!Array.isArray(d.rolls) || d.rolls.join() !== dailyRolls(d.day).join()) return null;
  return Number.isInteger(d.score) && d.score >= 0 && d.score <= 3000 ? { day: d.day, playerId: id, score: d.score, at: g.at } : null;
}
/** Everyone's best go of the day; level scores go to whoever got there first. */
export function dailyBoard(games: DiceGame[], day: string) {
  const best = new Map<number, { playerId: number; score: number; goes: number; at: Date }>();
  for (const g of oldestFirst(games)) { const s = dailyScore(g); if (!s || s.day !== day) continue; const b = best.get(s.playerId);
    best.set(s.playerId, { playerId: s.playerId, goes: (b?.goes ?? 0) + 1, score: Math.max(b?.score ?? 0, s.score), at: b && b.score >= s.score ? b.at : s.at }); }
  return [...best.values()].sort((a, b) => b.score - a.score || a.at.getTime() - b.at.getTime()).map(({ playerId, score, goes }) => ({ playerId, score, goes }));
}
/** Days in a row up to today, or up to yesterday if today's hasn't been played yet. */
export function dailyStreak(games: DiceGame[], playerId: number, today: string): number {
  const days = new Set(games.map(dailyScore).filter(s => s?.playerId === playerId).map(s => s!.day));
  let n = 0; for (let d = days.has(today) ? today : dayBefore(today); days.has(d); d = dayBefore(d)) n++;
  return n;
}
export { dayBefore };

// ── Achievements ─────────────────────────────────────────────────────────────

/** Every player's Dice Darts facts. Wins and leg feats need another person in the game: the bot doesn't count. */
export function evaluateDice(games: DiceGame[], today: string): Map<number, AreaFacts> {
  const out = new Map<number, AreaFacts>(), sides = new Map<number, Set<string>>(), cols = new Map<number, Set<string>>(), days = new Map<number, Set<string>>();
  const of = (id: number) => out.get(id) ?? out.set(id, { metrics: { diceGames: 0, diceWins: 0, diceSides: 0, diceDays: 0 }, feats: {}, seasons: new Map() }).get(id)!;
  const set = (m: Map<number, Set<string>>, id: number) => m.get(id) ?? m.set(id, new Set()).get(id)!;
  const earn = (id: number, k: string, at: Date) => { const f = of(id).feats; if (!f[k]) f[k] = at; };
  const list = oldestFirst(games);
  for (const g of list) {
    g.ids.forEach((id, i) => {
      if (id === null) return;
      const f = of(id); f.metrics.diceGames++;
      // The daily's rolls are the same for everyone, so they don't help anyone see all 18.
      if (!g.dice.daily) for (const k of Object.keys(g.dice.counts?.[i] ?? countOf(g.dice, i))) if (DICE_SIDES[k]) set(sides, id).add(k);
      f.metrics.diceSides = set(sides, id).size;
      if (g.dice.max?.[i]?.includes("off_hand")) earn(id, "diceWrongHand", g.at);
      const d = dailyScore(g); if (d) { set(days, id).add(d.day); f.metrics.diceDays = set(days, id).size; if (d.score >= 500) earn(id, "diceFiveHundred", g.at); }
    });
    if (!people(g)) continue;
    if (g.winner !== null) of(g.ids[g.winner]!).metrics.diceWins++;
    for (const l of g.dice.legs ?? []) {
      const id = g.ids[l.w]; if (id === null || id === undefined) continue;
      const r = Array.isArray(l.r) ? l.r : [];
      if (l.c && l.c !== "normal") { set(cols, id).add(l.c); if (set(cols, id).size === 3) earn(id, "diceRainbow", g.at); }
      if (r.includes("no_flights")) earn(id, "diceNoFlights", g.at);
      if (r.includes("kneel")) earn(id, "diceKneel", g.at);
      if (r.includes("bull_only")) earn(id, "diceBull", g.at);
      if (new Set(r.map(k => DICE_SIDES[k])).size === 3) earn(id, "diceAllThree", g.at);
    }
  }
  const all = reigns(list);
  for (const r of all) { earn(r.playerId, "diceKing", new Date(r.since)); if (r.defences >= 5) earn(r.playerId, "diceLongReign", new Date(r.since)); }
  // Topping a day's board counts once the day is over and there was somebody to beat.
  const played = new Set(list.map(dailyScore).filter(s => s && s.day < today).map(s => s!.day));
  for (const day of played) { const b = dailyBoard(list, day); if (b.length > 1) earn(b[0].playerId, "diceTopDay", new Date(`${day}T22:59:00Z`)); }
  return out;
}
