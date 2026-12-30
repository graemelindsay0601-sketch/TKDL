/**
 * Dice Darts: 501 with challenge dice (Graeme, 30 Dec 2026). The players roll real dice and tap the side they
 * landed on; these are the rules that side puts on the visit. Pure, so every combination can be tested; the screens
 * are in components/dice-darts.
 *
 * His choices: effects stack when more than one dice is rolled; a roll lasts for the visit, leg, set or match; from
 * 170 down a long roll gives way to a fresh one every visit; Counter Attack hits everyone else and can go above the
 * start; Double Points and +50 can win a leg, on a double as usual; Extra Turn is one visit of twice the darts.
 */
export type DieKey = "noob" | "casual" | "corrupt";
export type Side =
  | "single_use" | "extra_turn" | "even" | "odd" | "counter" | "place"
  | "double_points" | "off_hand" | "bonus50" | "lose_dart" | "extra_dart" | "double_in"
  | "no_flights" | "flights_first" | "three_together" | "kneel" | "steps_back" | "bull_only";

export type SideInfo = { key: Side; die: DieKey; name: string; face: [string, string?]; rule: string; dare?: string; clear?: boolean };
/** `rule` finishes "…this visit" sentences on its own; `dare` is what the thrower does; `clear` = keep people back. */
export const SIDES: SideInfo[] = [
  { key: "single_use", die: "noob", name: "Single Use", face: ["Single", "use"], rule: "Each number only scores once a visit" },
  { key: "extra_turn", die: "noob", name: "Extra Turn", face: ["Extra", "turn"], rule: "Twice the darts, all in one visit" },
  { key: "even", die: "noob", name: "Even Only", face: ["Even", "only"], rule: "Only even numbers and the bull score" },
  { key: "odd", die: "noob", name: "Odd Only", face: ["Odd", "only"], rule: "Only odd numbers and 25 score" },
  { key: "counter", die: "noob", name: "Counter Attack", face: ["Counter", "attack"], rule: "Your score goes on everyone else too" },
  { key: "place", die: "noob", name: "Place a Dart", face: ["Place", "a dart"], rule: "Put your first dart anywhere on the board", dare: "Place your first dart by hand" },
  { key: "double_points", die: "casual", name: "Double Points", face: ["Double", "points"], rule: "Every dart counts double" },
  { key: "off_hand", die: "casual", name: "Off Hand", face: ["Off", "hand"], rule: "Throw with your weaker hand", dare: "Throw with your weaker hand" },
  { key: "bonus50", die: "casual", name: "Bullseye +50", face: ["Bullseye", "+50"], rule: "50 comes off before you throw" },
  { key: "lose_dart", die: "casual", name: "Lose a Dart", face: ["Lose a", "dart"], rule: "Two darts instead of three" },
  { key: "extra_dart", die: "casual", name: "Extra Dart", face: ["Extra", "dart"], rule: "Four darts instead of three" },
  { key: "double_in", die: "casual", name: "Double In", face: ["Double", "in"], rule: "Nothing scores until you hit a double" },
  { key: "no_flights", die: "corrupt", name: "No Flights", face: ["No", "flights"], rule: "Take your flights off", dare: "Take your flights off", clear: true },
  { key: "flights_first", die: "corrupt", name: "Flights First", face: ["Flights", "first"], rule: "Throw with the flights pointing at the board", dare: "Throw flights first", clear: true },
  { key: "three_together", die: "corrupt", name: "Three Together", face: ["Three", "together"], rule: "Throw your darts together from one hand", dare: "Throw your darts together, three at a time", clear: true },
  { key: "kneel", die: "corrupt", name: "Kneeling", face: ["Kneel"], rule: "Throw kneeling or sitting", dare: "Throw kneeling or sitting" },
  { key: "steps_back", die: "corrupt", name: "Two Steps Back", face: ["2 steps", "back"], rule: "Throw from two steps behind the line", dare: "Throw from two steps back" },
  { key: "bull_only", die: "corrupt", name: "Bullseye Only", face: ["Bullseye", "only"], rule: "Only 25 and the bull score" },
];
export const side = (k: Side): SideInfo => SIDES.find(s => s.key === k)!;
export const DICE: { key: DieKey; name: string }[] = [{ key: "noob", name: "Noob" }, { key: "casual", name: "Casual" }, { key: "corrupt", name: "Corrupt" }];
export const sidesOf = (d: DieKey) => SIDES.filter(s => s.die === d);

export type Every = "visit" | "leg" | "set" | "match";
export type DiceOptions = {
  /** The daily challenge: one player, these sides one visit each, as many points as they can get. */
  daily?: { day: string; rolls: Side[] };
  start: 301 | 501 | 701;
  dice: DieKey[];
  /**
   * "leg" is the official way: one dice is picked for each leg, and everyone rolls that one. Or roll all of them and add
   * the effects together ("stack"), or roll whichever one you like each time ("choose").
   */
  use: "leg" | "stack" | "choose";
  /** No dice to hand: the app rolls them (Graeme, 30 Dec 2026). What it rolls stands. */
  virtual: boolean;
  /** One dice a leg: plain legs with no dice can be picked too. */
  normal: boolean;
  /** Wins on every colour (Graeme, 30 Dec 2026): first to win this many legs on each dice in play, normal legs too if they are. 0 = ordinary legs and sets. */
  colours: number;
  every: Every;
  /** From 170 down, roll again every visit whatever `every` says. */
  finishRoll: boolean;
  /** Can the dart put in by hand (Place a Dart) win the leg? */
  placeWins: boolean;
  /** Sides nobody wants: land on one and roll again. */
  out: Side[];
  /** First to this many legs (in a set, when sets are played). */
  legs: number;
  /** First to this many sets; 0 = just legs. */
  sets: number;
};
export const DEFAULT_OPTIONS: DiceOptions = { start: 501, dice: ["noob", "casual", "corrupt"], use: "leg", virtual: false, normal: false, colours: 0, every: "visit", finishRoll: true, placeWins: true, out: [], legs: 1, sets: 0 };
/** The official rules, as the leaflet has them: one for each leg, rolled before every visit. Length, start and players are up to whoever's playing. */
export const LEAFLET: Partial<DiceOptions> = { dice: ["noob", "casual", "corrupt"], use: "leg", normal: false, colours: 0, every: "visit", placeWins: true, out: [] };
export const isLeaflet = (o: DiceOptions) => (Object.keys(LEAFLET) as (keyof DiceOptions)[]).every(k => JSON.stringify(o[k]) === JSON.stringify(LEAFLET[k]));

/** What a leg is played with, and the colour its win goes down in: white for a normal leg. */
export type Colour = DieKey | "normal";
export const colourName = (c: Colour) => (c === "normal" ? "Normal" : DICE.find(d => d.key === c)!.name);
/** The colours that can be picked for a leg, when it's one dice a leg. */
export const coloursOf = (o: DiceOptions): Colour[] => [...(o.normal ? ["normal" as const] : []), ...o.dice];
export const FINISH_FROM = 170;

/** Options from a saved game or an old phone, made safe. */
export function cleanOptions(x: unknown): DiceOptions {
  const o = (x && typeof x === "object" ? x : {}) as Partial<DiceOptions>;
  const dice = DICE.map(d => d.key).filter(k => Array.isArray(o.dice) && o.dice.includes(k));
  const int = (n: unknown, lo: number, hi: number, d: number) => (Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi ? n as number : d);
  const out: DiceOptions = {
    start: o.start === 301 || o.start === 701 ? o.start : 501, dice: dice.length ? dice : [...DEFAULT_OPTIONS.dice], use: o.use === "choose" || o.use === "stack" ? o.use : "leg", virtual: o.virtual === true, normal: o.normal === true, colours: int(o.colours, 0, 5, 0),
    every: o.every === "leg" || o.every === "set" || o.every === "match" ? o.every : "visit", finishRoll: o.finishRoll !== false, placeWins: o.placeWins !== false,
    out: SIDES.map(s => s.key).filter(k => Array.isArray(o.out) && o.out.includes(k)), legs: int(o.legs, 1, int(o.sets, 0, 5, 0) ? 5 : 15, 1), sets: int(o.sets, 0, 5, 0),
  };
  const d = o.daily;
  if (d && typeof d.day === "string" && Array.isArray(d.rolls) && d.rolls.length > 0 && d.rolls.length <= 12 && d.rolls.every(k => SIDES.some(x => x.key === k)))
    return { ...DEFAULT_OPTIONS, dice: DICE.map(x => x.key), use: "choose", virtual: true, daily: { day: d.day, rolls: [...d.rolls] } };
  if (out.use !== "leg") { out.normal = false; out.colours = 0; }
  if (out.colours) { out.legs = 1; out.sets = 0; }
  // The dice changes with the leg, so a roll can't outlast one.
  if (out.use === "leg" && (out.every === "set" || out.every === "match")) out.every = "leg";
  if (out.every === "set" && !out.sets) out.every = "match";
  // Every dice in play needs somewhere to land.
  out.out = out.out.filter(k => !out.dice.includes(side(k).die) || sidesOf(side(k).die).some(s => !out.out.includes(s.key)));
  return out;
}

/**
 * Held for a whole leg, these can never finish it: an odd score only comes down by even amounts (Even Only, Double
 * Points), or by 25s (Bullseye Only). Fine for one visit, or with fresh rolls on a finish. Otherwise: roll again.
 */
export const LONG_BLOCKED: Side[] = ["even", "double_points", "bull_only"];
/**
 * Why this side can't be used for this roll, or null when it can. `long`: it would be held past one visit; `held`: what
 * the others are holding. Two people holding Counter Attack put on as much as they take off, so the leg never ends:
 * only one can have it at a time.
 */
export function blocked(o: DiceOptions, k: Side, long: boolean, held: (Side[] | null)[] = []): "left_out" | "never_finishes" | "taken" | null {
  if (o.out.includes(k)) return "left_out";
  if (long && k === "counter" && held.some(h => h?.includes("counter"))) return "taken";
  if (long && !o.finishRoll && LONG_BLOCKED.includes(k)) return "never_finishes";
  return null;
}

// ── One visit ────────────────────────────────────────────────────────────────

export type D = { segment: number; multiplier: number };
export const isDouble = (d: D) => d.multiplier === 2;
export const worth = (d: D) => (d.segment === 0 ? 0 : d.segment * d.multiplier);

export function dartsFor(roll: Side[]): number {
  const each = 3 + (roll.includes("extra_dart") ? 1 : 0) - (roll.includes("lose_dart") ? 1 : 0);
  return roll.includes("extra_turn") ? each * 2 : each;
}

export type Visit = {
  /** Score before the visit, before any +50. */
  from: number; left: number; thrown: number;
  /** Double In: hit one yet? */
  open: boolean;
  /** Single Use: numbers already hit. */
  used: number[];
  /** The 50 that came off at the start (0 when it wasn't rolled or wouldn't fit). */
  bonus: number;
};
/** The +50 comes off first, so the numbers on screen are ordinary finishes. With 51 or less left it would bust you, so it's skipped. */
export function startVisit(roll: Side[], left: number): Visit {
  const bonus = roll.includes("bonus50") && left - 50 >= 2 ? 50 : 0;
  return { from: left, left: left - bonus, thrown: 0, open: !roll.includes("double_in"), used: [], bonus };
}

/** What one dart takes off under these sides. */
export function counts(roll: Side[], v: Visit, d: D): number {
  if (d.segment === 0) return 0;
  if (!v.open && !isDouble(d)) return 0;
  // 25 is an odd number and the bull (50) an even one; any other bed goes by its number, so D5 is odd.
  const even = d.segment === 25 ? isDouble(d) : d.segment % 2 === 0;
  if (roll.includes("even") && !even) return 0;
  if (roll.includes("odd") && even) return 0;
  if (roll.includes("bull_only") && d.segment !== 25) return 0;
  if (roll.includes("single_use") && v.used.includes(d.segment)) return 0;
  return worth(d) * (roll.includes("double_points") ? 2 : 1);
}

export type Throw =
  | { kind: "on" | "end"; visit: Visit; scored: number }
  | { kind: "bust"; visit: Visit }
  | { kind: "win"; visit: Visit; scored: number }
  /** A placed dart that would win when that's switched off: put it somewhere else. */
  | { kind: "refused" };

/** One dart. "end" is the last of the visit; a bust ends it and puts the score back to before the visit. */
export function throwDart(roll: Side[], v: Visit, d: D, placeWins = true): Throw {
  const c = counts(roll, v, d), left = v.left - c, thrown = v.thrown + 1;
  if (c > 0 && left === 0 && isDouble(d) && roll.includes("place") && v.thrown === 0 && !placeWins) return { kind: "refused" };
  const next: Visit = { ...v, left, thrown, open: v.open || isDouble(d), used: d.segment && !v.used.includes(d.segment) ? [...v.used, d.segment] : v.used };
  if (c > 0 && left === 0 && isDouble(d)) return { kind: "win", visit: next, scored: v.from };
  if (c > 0 && left < 2) return { kind: "bust", visit: { ...next, left: v.from } };
  return { kind: thrown >= dartsFor(roll) ? "end" : "on", visit: next, scored: v.from - left };
}

/** Everybody's score after a visit that wasn't a bust: Counter Attack puts it on all the others. */
export function settle(roll: Side[], lefts: number[], p: number, left: number, scored: number): number[] {
  return lefts.map((x, i) => (i === p ? left : roll.includes("counter") ? x + scored : x));
}

// ── The best way out ─────────────────────────────────────────────────────────

/** How little a player minds each double to finish on, and each dart on the way: the usual choices cost least. */
const OUT_COST: Record<number, number> = { 20: 0, 16: 0, 18: .8, 12: .8, 10: .8, 8: .8, 14: 1.2, 4: 1.2, 6: 1.2, 2: 1.6, 25: 5 };
const DOUBLES = [20, 16, 18, 12, 10, 8, 14, 4, 6, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1, 25].map(segment => ({ d: { segment, multiplier: 2 }, cost: OUT_COST[segment] ?? 2.8 }));
const SETUP: { d: D; cost: number }[] = [
  ...Array.from({ length: 20 }, (_, i) => 20 - i).flatMap(segment => [{ d: { segment, multiplier: 1 }, cost: .5 }, { d: { segment, multiplier: 3 }, cost: segment === 20 ? 3 : segment === 19 ? 3.2 : segment >= 17 ? 3.6 : 4.5 }, { d: { segment, multiplier: 2 }, cost: 6 }]),
  { d: { segment: 25, multiplier: 1 }, cost: 2 }, { d: { segment: 25, multiplier: 2 }, cost: 6.5 },
];
export const dartName = (d: D) => (d.segment === 0 ? "Miss" : d.segment === 25 ? (d.multiplier === 2 ? "Bull" : "25") : `${d.multiplier === 3 ? "T" : d.multiplier === 2 ? "D" : ""}${d.segment}`);

/** The darts that win from here with these sides: fewest first, then the ones a player would pick. null when there's no way in the darts left (looks up to three ahead). */
export function route(roll: Side[], v: Visit, placeWins = true): D[] | null {
  const have = Math.min(3, dartsFor(roll) - v.thrown), top = 60 * (roll.includes("double_points") ? 2 : 1);
  type Way = { cost: number; ds: D[] } | null;
  const memo = new Map<string, Way>();
  const go = (at: Visit, k: number): Way => {
    if (at.left > k * top) return null;
    const key = `${k}|${at.left}|${at.open}|${at.thrown}|${roll.includes("single_use") ? at.used.join() : ""}`;
    const known = memo.get(key);
    if (known !== undefined) return known;
    let best: Way = null;
    if (k === 1) { for (const x of DOUBLES) if ((!best || x.cost < best.cost) && throwDart(roll, at, x.d, placeWins).kind === "win") best = { cost: x.cost, ds: [x.d] }; }
    else for (const x of SETUP) {
      if (best && x.cost >= best.cost) continue;
      const t = throwDart(roll, at, x.d, placeWins);
      if (t.kind !== "on" || (t.visit.left === at.left && t.visit.open === at.open)) continue;
      const rest = go(t.visit, k - 1);
      if (rest && (!best || x.cost + rest.cost < best.cost)) best = { cost: x.cost + rest.cost, ds: [x.d, ...rest.ds] };
    }
    memo.set(key, best);
    return best;
  };
  for (let n = 1; n <= have; n++) { const w = go(v, n); if (w) return w.ds; }
  return null;
}

// ── The match ────────────────────────────────────────────────────────────────

export type Seat = {
  left: number; legs: number; sets: number;
  /** Every leg won in the match; `legs` starts again with each set. */
  total?: number;
  /** The roll they're keeping (leg, set or match). */
  held: Side[] | null;
  darts: number; scored: number; best: number; busts: number;
  /** Legs won on each colour (one dice a leg). */
  wins: Partial<Record<Colour, number>>;
};
/** Shown between visits when something big happened. `lefts` before and after are per seat. */
export type Splash =
  | { kind: "counter"; by: number; scored: number; before: number[]; after: number[] }
  | { kind: "leg"; by: number; set: boolean; colour: Colour | null };
export type Match = {
  seats: Seat[]; turn: number; starter: number; leg: number; set: number; legInSet: number;
  /** What this leg is played with, when it's one dice a leg; null until it's picked. */
  legWith: Colour | null;
  phase: "pick" | "roll" | "throw" | "splash" | "done";
  /** The sides on the visit being thrown. */
  roll: Side[]; visit: Visit | null; darts: { d: D; c: number }[];
  splash: Splash | null; note: string | null;
  /** This visit's roll was made just now, not kept from an earlier visit. */
  fresh: boolean;
  /** Who threw first in the match. Missing from games saved before 30 Dec 2026. */
  first?: number;
  /** What each side did for each player, for the records. Missing from games saved before 31 Dec 2026. */
  log?: Log;
  /** Nobody has thrown in this leg yet. */
  untouched: boolean;
  /** A roll has gone in this leg, so its dice can't be swapped for an easier one (Graeme, 30 Dec 2026). */
  locked?: boolean;
  /** Every roll of the match, in order: who, and what. */
  rolls: [number, Side[]][]; winner: number | null;
};

const longRoll = (o: DiceOptions, left: number) => o.every !== "visit" && !(o.finishRoll && left <= FINISH_FROM);
/** Does this player's next roll last longer than the visit? */
export const rollIsLong = (o: DiceOptions, m: Match) => longRoll(o, m.seats[m.turn].left);

/** The daily challenge never gets near a finish, so nothing can bust or win. */
export const DAILY_FROM = 9999;
const startOf = (o: DiceOptions) => (o.daily ? DAILY_FROM : o.start);
const dailySide = (o: DiceOptions, m: Match) => o.daily!.rolls[Math.min(m.rolls.length, o.daily!.rolls.length - 1)];

/** The dice being rolled right now. */
export const diceNow = (o: DiceOptions, m: Match): DieKey[] => (o.daily ? [side(dailySide(o, m)).die] : o.use !== "leg" ? o.dice : m.legWith && m.legWith !== "normal" ? [m.legWith] : []);

/** Wins on every colour: this one still matters to somebody. */
const stillNeeded = (o: DiceOptions, m: Match, c: Colour) => m.seats.some(s => (s.wins[c] ?? 0) < o.colours);
/** What the next leg can be played with. A colour everyone has finished is done with. */
export const legChoices = (o: DiceOptions, m: Match): Colour[] => coloursOf(o).filter(c => !o.colours || stillNeeded(o, m, c));

/** A new leg: whoever throws first picks the dice, unless there's only one it can be. */
function beginLeg(o: DiceOptions, m: Match): Match {
  m = { ...m, locked: false };
  if (o.use !== "leg") return beginTurn(o, m);
  const can = legChoices(o, m);
  return can.length === 1 ? beginTurn(o, { ...m, legWith: can[0] }) : { ...m, legWith: null, phase: "pick", roll: [], visit: null, darts: [], fresh: false };
}
export const pickDice = (o: DiceOptions, m: Match, c: Colour): Match => (m.phase === "pick" && legChoices(o, m).includes(c) ? beginTurn(o, { ...m, legWith: c }) : m);
/** Picked the wrong one: only before the leg's first roll goes in. After that everyone is stuck with it. */
export const canRepick = (o: DiceOptions, m: Match) => o.use === "leg" && !m.locked && legChoices(o, m).length > 1 && m.turn === m.starter && !m.darts.length
  && (m.phase === "roll" || (m.phase === "throw" && m.legWith === "normal")) && m.seats.every(s => s.left === o.start) && m.untouched;
export const repick = (o: DiceOptions, m: Match): Match => (canRepick(o, m) ? { ...m, legWith: null, phase: "pick", visit: null, roll: [] } : m);

/** Whoever is up: carry on with the roll they're keeping, or roll. */
function beginTurn(o: DiceOptions, m: Match): Match {
  const s = m.seats[m.turn];
  const base = { ...m, darts: [], visit: null, roll: [] as Side[], fresh: false };
  if (!diceNow(o, m).length) return { ...base, phase: "throw", visit: startVisit([], s.left) }; // a normal leg
  if (longRoll(o, s.left) && s.held) return { ...base, phase: "throw", roll: s.held, visit: startVisit(s.held, s.left) };
  return { ...base, phase: "roll" };
}

export function newMatch(o: DiceOptions, players: number, first = 0): Match {
  return beginLeg(o, {
    seats: Array.from({ length: players }, () => ({ left: startOf(o), legs: 0, sets: 0, held: null, darts: 0, scored: 0, best: 0, busts: 0, wins: {} })),
    turn: first, starter: first, first, leg: 1, set: 1, legInSet: 1, legWith: null, untouched: true, phase: "roll", roll: [], visit: null, darts: [], splash: null, note: null, fresh: false, rolls: [], winner: null,
  });
}

/** What everyone else is holding. */
export const heldByOthers = (m: Match) => m.seats.filter((_, i) => i !== m.turn).map(s => s.held);
/** How many sides this roll needs, and whether what's been tapped is allowed. */
export function rollReady(o: DiceOptions, m: Match, picked: Side[]): boolean {
  const long = rollIsLong(o, m), dice = new Set(picked.map(k => side(k).die));
  if (o.daily) return m.phase === "roll" && picked.length === 1 && picked[0] === dailySide(o, m);
  return m.phase === "roll" && dice.size === picked.length && picked.every(k => diceNow(o, m).includes(side(k).die) && !blocked(o, k, long, heldByOthers(m)))
    && picked.length === (o.use === "stack" ? o.dice.length : 1) && picked.length > 0;
}
export function setRoll(o: DiceOptions, m: Match, picked: Side[]): Match {
  if (!rollReady(o, m, picked)) return m;
  const roll = SIDES.map(s => s.key).filter(k => picked.includes(k)), s = m.seats[m.turn], long = rollIsLong(o, m);
  return { ...m, phase: "throw", roll, visit: startVisit(roll, s.left), note: null, fresh: !o.virtual, locked: true, rolls: [...m.rolls, [m.turn, roll]],
    seats: long ? m.seats.map((x, i) => (i === m.turn ? { ...x, held: roll } : x)) : m.seats };
}
/** The app's own roll: one fair side for each of these dice, leaving out any that can't be used right now (you'd roll again). */
export function rollFor(o: DiceOptions, m: Match, dice: DieKey[], rnd: (n: number) => number = n => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; }): Side[] {
  if (o.daily) return [dailySide(o, m)];
  const long = rollIsLong(o, m), held = heldByOthers(m);
  return dice.map(d => { const can = sidesOf(d).map(s => s.key).filter(k => !blocked(o, k, long, held)); return can[rnd(can.length)]; });
}
/** Tapped the wrong side: only before the first dart. */
export function rollAgain(o: DiceOptions, m: Match): Match {
  if (m.phase !== "throw" || m.darts.length || !m.fresh) return m;
  return { ...m, phase: "roll", roll: [], visit: null, rolls: m.rolls.slice(0, -1), seats: m.seats.map((x, i) => (i === m.turn && longRoll(o, x.left) ? { ...x, held: null } : x)) };
}

const nextSeat = (m: Match, from: number) => (from + 1) % m.seats.length;

/**
 * What the records page and the achievements are worked out from. `by`: each side's visits, darts, points and best visit.
 * `cols`: darts and points thrown on one colour at a time. `legs`: how each leg was won. `max`: sides a real 180 came on.
 */
export type Log = { by: Partial<Record<Side, [number, number, number, number]>>[]; cols: Partial<Record<Colour, [number, number]>>[]; now: number[]; max: Side[][];
  legs: { w: number; c: Colour | null; r: Side[]; from: number; darts: number }[] };
function noted(m: Match, thrown: D[], scored: number, won: boolean): Log {
  const n = m.seats.length, p = m.turn, was = m.log ?? { by: Array.from({ length: n }, () => ({})), cols: Array.from({ length: n }, () => ({})), now: Array(n).fill(0), max: Array.from({ length: n }, () => []), legs: [] };
  const put = <T,>(l: T[], x: T) => l.map((y, i) => (i === p ? x : y)), dice = [...new Set(m.roll.map(k => side(k).die))];
  const by = { ...was.by[p] };
  for (const k of m.roll) { const [v, d, s, b] = by[k] ?? [0, 0, 0, 0]; by[k] = [v + 1, d + thrown.length, s + scored, Math.max(b, scored)]; }
  const c: Colour | null = dice.length > 1 ? null : dice[0] ?? "normal", mine: Partial<Record<Colour, [number, number]>> = was.cols[p], [cd, cs] = (c && mine[c]) || [0, 0];
  const now = put(was.now, was.now[p] + thrown.length), t20s = thrown.filter(d => d.segment === 20 && d.multiplier === 3).length;
  return { by: put(was.by, by), cols: c ? put(was.cols, { ...was.cols[p], [c]: [cd + thrown.length, cs + scored] }) : was.cols, now: won ? now.map(() => 0) : now,
    max: t20s >= 3 ? put(was.max, [...new Set([...was.max[p], ...m.roll])]) : was.max,
    legs: won && was.legs.length < 125 ? [...was.legs, { w: p, c, r: m.roll, from: m.visit!.from, darts: now[p] }] : was.legs };
}

export function play(o: DiceOptions, m: Match, d: D): Match {
  if (m.phase !== "throw" || !m.visit) return m;
  const p = m.turn, visit = m.visit, t = throwDart(m.roll, visit, d, o.placeWins);
  if (t.kind === "refused") return { ...m, note: "A placed dart can't win it. Put it somewhere else." };
  m = { ...m, untouched: false };
  const darts = [...m.darts, { d, c: counts(m.roll, visit, d) }];
  const mine = (f: (s: Seat) => Partial<Seat>) => m.seats.map((s, i) => (i === p ? { ...s, ...f(s) } : s));
  if (t.kind === "on") return { ...m, visit: t.visit, darts, note: null };
  const threw = t.visit.thrown;
  m = { ...m, log: noted(m, darts.map(x => x.d), t.kind === "bust" ? 0 : t.scored, t.kind === "win") };
  if (t.kind === "bust") {
    const seats = mine(s => ({ darts: s.darts + threw, busts: s.busts + 1 }));
    return beginTurn(o, { ...m, seats, turn: nextSeat(m, p), note: "bust" });
  }
  if (t.kind === "end") {
    const before = m.seats.map(s => s.left), after = settle(m.roll, before, p, t.visit.left, t.scored);
    const seats = mine(s => ({ darts: s.darts + threw, scored: s.scored + t.scored, best: Math.max(s.best, t.scored) })).map((s, i) => ({ ...s, left: after[i] }));
    if (o.daily && m.rolls.length >= o.daily.rolls.length) return { ...m, seats, darts, visit: t.visit, phase: "done", winner: 0, note: null };
    const next = { ...m, seats, turn: nextSeat(m, p), note: null };
    if (m.roll.includes("counter") && t.scored > 0) return { ...next, phase: "splash", splash: { kind: "counter", by: p, scored: t.scored, before, after }, darts: [], visit: null };
    return beginTurn(o, next);
  }
  // Leg won.
  const colour = o.use === "leg" ? m.legWith : null;
  let seats = mine(s => ({ left: 0, legs: s.legs + 1, total: (s.total ?? s.legs) + 1, wins: colour ? { ...s.wins, [colour]: (s.wins[colour] ?? 0) + 1 } : s.wins, darts: s.darts + threw, scored: s.scored + t.scored, best: Math.max(s.best, t.scored) }));
  const wonSet = !o.colours && o.sets > 0 && seats[p].legs >= o.legs;
  if (wonSet) seats = seats.map((s, i) => ({ ...s, legs: 0, sets: s.sets + (i === p ? 1 : 0) }));
  const won = o.colours ? coloursOf(o).every(c => (seats[p].wins[c] ?? 0) >= o.colours) : o.sets > 0 ? seats[p].sets >= o.sets : seats[p].legs >= o.legs;
  if (won) return { ...m, seats, darts, visit: t.visit, phase: "done", winner: p, note: null };
  // As in the main scorer: the first throw passes on each leg, and each set is started by the next player after whoever started the last one.
  const starter = o.sets > 0 && m.first !== undefined ? (m.first + (m.set - 1) + (wonSet ? 1 : m.legInSet)) % m.seats.length : nextSeat(m, m.starter);
  // A new leg: a roll for the leg goes, one for the set goes when the set does, one for the match stays.
  const drop = o.every === "leg" || (o.every === "set" && wonSet);
  return { ...m, seats: seats.map(s => ({ ...s, left: o.start, held: drop ? null : s.held })), turn: starter, starter, leg: m.leg + 1,
    set: m.set + (wonSet ? 1 : 0), legInSet: wonSet ? 1 : m.legInSet + 1, phase: "splash", splash: { kind: "leg", by: p, set: wonSet, colour }, darts: [], visit: null, roll: [], note: null, untouched: true };
}

/** On from the splash screen to whoever is next. */
export const carryOn = (o: DiceOptions, m: Match): Match => (m.phase !== "splash" ? m : m.splash?.kind === "leg" ? beginLeg(o, { ...m, splash: null }) : beginTurn(o, { ...m, splash: null }));

export const average = (s: Seat) => (s.darts ? (s.scored / s.darts) * 3 : 0);

/** One line of what to do this visit, for the scorer. */
export function brief(roll: Side[], v: Visit): string {
  const n = dartsFor(roll), dares = roll.map(side).filter(s => s.dare).map(s => s.dare!);
  const rules = roll.map(side).filter(s => !s.dare && !["extra_turn", "extra_dart", "lose_dart", "bonus50"].includes(s.key)).map(s => s.rule);
  const bits = [n !== 3 ? `${n} darts this visit` : null, ...dares, ...rules, roll.includes("bonus50") ? (v.bonus ? "50 is already off your score" : "Too low for the 50, so no bonus") : null].filter(Boolean) as string[];
  return bits.map(b => `${b}.`).join(" ");
}

/** What a finished game keeps for the look-back (session_data.dice). */
export type DiceRecord = { start: number; every: Every; seats: { legs: number; sets: number; avg: number; best: number; busts: number; darts: number; wins?: Partial<Record<Colour, number>>; total?: number }[]; colours?: number; bySets?: boolean; rolls: [number, Side[]][];
  /** How often each player rolled each side, over the whole match however long, and the roll that won it. */
  counts?: Partial<Record<Side, number>>[]; last?: Side[];
  by?: Log["by"]; cols?: Log["cols"]; legs?: Log["legs"]; max?: Log["max"];
  /** The daily challenge: which day, and what it came to. */
  daily?: { day: string; score: number; rolls: Side[] };
  /** Which player was the bot, and its level. */
  bot?: { seat: number; level: number } };
const countRolls = (rolls: [number, Side[]][], players: number) => {
  const out: Partial<Record<Side, number>>[] = Array.from({ length: players }, () => ({}));
  for (const [who, roll] of rolls) for (const k of roll) if (out[who]) out[who][k] = (out[who][k] ?? 0) + 1;
  return out;
};
/** A player's rolls, most first. */
export const rolledBy = (r: DiceRecord, i: number): [Side, number][] => (Object.entries((r.counts ?? countRolls(r.rolls, r.seats.length))[i] ?? {}) as [Side, number][])
  .filter(([k, n]) => SIDES.some(s => s.key === k) && Number.isFinite(n)).sort((a, b) => b[1] - a[1]);
export const record = (o: DiceOptions, m: Match, bot?: DiceRecord["bot"]): DiceRecord => ({ ...(m.log ? { by: m.log.by, cols: m.log.cols, legs: m.log.legs, max: m.log.max } : {}), ...(bot ? { bot } : {}),
  ...(o.daily ? { daily: { day: o.daily.day, score: m.seats[0].scored, rolls: o.daily.rolls } } : {}), start: o.start, every: o.every, colours: o.colours, bySets: o.sets > 0 && !o.colours, rolls: m.rolls.slice(0, 600), counts: countRolls(m.rolls, m.seats.length), last: m.winner === null ? [] : m.roll,
  seats: m.seats.map(s => ({ legs: s.legs, sets: s.sets, avg: Math.round(average(s) * 10) / 10, best: s.best, busts: s.busts, darts: s.darts, wins: s.wins, total: s.total ?? s.legs })) });
/** The same, read back from the server; null when it isn't one. */
export function readRecord(x: unknown): DiceRecord | null {
  const r = x as DiceRecord | null;
  if (!r || !Array.isArray(r.seats) || !Array.isArray(r.rolls) || !r.seats.every(s => s && Number.isFinite(s.avg))) return null;
  return { ...r, rolls: r.rolls.filter(e => Array.isArray(e) && Number.isInteger(e[0]) && Array.isArray(e[1])).map(e => [e[0], e[1].filter(k => SIDES.some(s => s.key === k))]) };
}
