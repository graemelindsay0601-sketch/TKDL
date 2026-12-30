import assert from "node:assert/strict";
import test from "node:test";
import { SIDES, DICE, DEFAULT_OPTIONS, LEAFLET, LONG_BLOCKED, blocked, brief, canRepick, coloursOf, diceNow, isLeaflet, legChoices, pickDice, repick, carryOn, cleanOptions, counts, dartName, dartsFor, heldByOthers, isDouble, newMatch, play, rollAgain, rollReady, rollFor, rolledBy, readRecord, record, route, setRoll, side, startVisit, throwDart, worth, type D, type DiceOptions, type Match, type Side, type Visit } from "../dice-darts.ts";
import { starterFor } from "../darts-rules.ts";

const S = (n: number): D => ({ segment: n, multiplier: 1 }), Db = (n: number): D => ({ segment: n, multiplier: 2 }), T = (n: number): D => ({ segment: n, multiplier: 3 }), M = S(0);
const ALL: D[] = [M, ...Array.from({ length: 20 }, (_, i) => [S(i + 1), Db(i + 1), T(i + 1)]).flat(), S(25), Db(25)];
/** Every roll there can be: none or one side from each dice. */
const by = DICE.map(d => [null, ...SIDES.filter(s => s.die === d.key).map(s => s.key)]);
const ROLLS: Side[][] = by[0].flatMap(a => by[1].flatMap(b => by[2].map(c => [a, b, c].filter((x): x is Side => !!x))));
const run = (roll: Side[], left: number, ...ds: D[]) => { let v = startVisit(roll, left), t = null as ReturnType<typeof throwDart> | null; for (const d of ds) { t = throwDart(roll, v, d); if (t.kind !== "refused") v = t.visit; } return t!; };
const opt = (o: Partial<DiceOptions> = {}): DiceOptions => cleanOptions({ ...DEFAULT_OPTIONS, dice: ["noob", "casual", "corrupt"], use: "choose", ...o }); // the leaflet's way has its own tests below

test("18 sides, six to a dice, 343 different rolls", () => { assert.equal(SIDES.length, 18); assert.equal(ROLLS.length, 343); for (const d of DICE) assert.equal(SIDES.filter(s => s.die === d.key).length, 6); });

test("darts in a visit", () => {
  assert.deepEqual([[], ["extra_turn"], ["extra_dart"], ["lose_dart"], ["extra_turn", "extra_dart"], ["extra_turn", "lose_dart"]].map(r => dartsFor(r as Side[])), [3, 6, 4, 2, 8, 4]);
});
test("what counts under each side", () => {
  const c = (roll: Side[], d: D, v: Partial<Visit> = {}) => counts(roll, { ...startVisit(roll, 501), ...v }, d);
  assert.deepEqual([S(20), S(19), T(16), Db(5), S(25), Db(25)].map(d => c(["even"], d)), [20, 0, 48, 0, 0, 50]);
  assert.deepEqual([S(20), S(19), T(16), Db(5), S(25), Db(25)].map(d => c(["odd"], d)), [0, 19, 0, 10, 25, 0]);
  assert.deepEqual([T(20), S(25), Db(25)].map(d => c(["bull_only"], d)), [0, 25, 50]);
  assert.deepEqual([c(["single_use"], T(20), { used: [20] }), c(["single_use"], T(19), { used: [20] }), c(["double_points"], T(20))], [0, 57, 120]);
  assert.deepEqual([c(["double_in"], T(20)), c(["double_in"], Db(20)), c(["double_in"], T(20), { open: true })], [0, 40, 60]);
});
test("Double Points: the lowest win is 4, on double 1; 2 left is not a dead end", () => {
  assert.equal(run(["double_points"], 4, Db(1)).kind, "win");
  for (const d of ALL) assert.notEqual(run(["double_points"], 2, d).kind, "win");
  assert.equal(run([], 2, Db(1)).kind, "win"); assert.equal(run(["double_points"], 40, Db(10)).kind, "win"); assert.equal(run(["double_points"], 40, S(20)).kind, "bust");
});
test("+50: comes off first, lowest win 52, skipped with 51 or less, and handed back on a bust", () => {
  assert.equal(startVisit(["bonus50"], 501).left, 451); assert.equal(run(["bonus50"], 52, Db(1)).kind, "win");
  for (const n of [51, 50, 2]) assert.deepEqual([startVisit(["bonus50"], n).left, startVisit(["bonus50"], n).bonus], [n, 0]);
  const b = run(["bonus50"], 60, T(20)); assert.equal(b.kind, "bust"); assert.equal(b.kind === "bust" && b.visit.left, 60);
  const e = run(["bonus50"], 501, M, M, M); assert.equal(e.kind === "end" && e.scored, 50);
});
test("a placed dart can win, unless that's switched off, when it has to go somewhere else", () => {
  const v = startVisit(["place"], 40);
  assert.equal(throwDart(["place"], v, Db(20), true).kind, "win"); assert.equal(throwDart(["place"], v, Db(20), false).kind, "refused");
  assert.equal(throwDart(["place"], { ...v, thrown: 1 }, Db(20), false).kind, "win", "only the placed dart is held back");
  assert.deepEqual(route(["place"], v, false)!.length, 2);
});
test("every roll, every score, every dart: the score never goes wrong", () => {
  for (const roll of ROLLS) for (const left of [2, 3, 4, 25, 40, 50, 51, 52, 61, 170, 501, 760]) for (const d of ALL) for (const open of [true, false]) for (const used of [[], [20, 25]]) {
    const v = { ...startVisit(roll, left), open: open || !roll.includes("double_in"), used }, t = throwDart(roll, v, d);
    if (t.kind === "refused") assert.fail("only when switched off");
    else if (t.kind === "bust") assert.equal(t.visit.left, left);
    else if (t.kind === "win") { assert.ok(isDouble(d)); assert.equal(t.visit.left, 0); assert.equal(t.scored, left); }
    else { assert.ok(t.visit.left >= 2 && t.visit.left <= v.left); assert.equal(t.scored, left - t.visit.left); assert.ok(v.left - t.visit.left <= worth(d) * 2); }
  }
});
test("the finish it shows always wins, and it never misses a shorter one", () => {
  for (const roll of ROLLS) for (let left = 2; left <= 170; left += roll.length > 1 ? 7 : 1) {
    const v = startVisit(roll, left), r = route(roll, v);
    if (r) {
      let at = v; r.forEach((d, i) => { const t = throwDart(roll, at, d); assert.equal(t.kind, i === r.length - 1 ? "win" : "on", `${roll} ${left} ${r.map(dartName)}`); if (t.kind !== "refused") at = t.visit; });
      assert.ok(r.length <= dartsFor(roll));
    }
    if (!r || r.length > 1) assert.ok(!ALL.some(d => throwDart(roll, v, d).kind === "win"), `${roll} ${left} has a one-dart finish`);
  }
  assert.deepEqual(route([], startVisit([], 170))!.map(dartName), ["T20", "T20", "Bull"]); assert.equal(route([], startVisit([], 169)), null);
  const w = (n: number, roll: Side[] = []) => route(roll, startVisit(roll, n))!.map(dartName).join(" ");
  assert.deepEqual([w(40), w(53), w(56), w(100), w(121).split(" ").length, w(40, ["double_points"]), w(4, ["double_points"])], ["D20", "13 D20", "16 D20", "T20 D20", 3, "D10", "D1"], "the finishes a player would pick");
});

/** Can a leg be won from `start` if this roll is on every visit? Best case, any darts you like. */
function finishable(roll: Side[], start: number): boolean {
  const seen = new Set<number>([start]), queue = [start];
  while (queue.length) {
    const from = queue.pop()!;
    let at: Visit[] = [startVisit(roll, from)];
    for (let n = 0; n < Math.min(3, dartsFor(roll)); n++) {
      const next = new Map<string, Visit>();
      for (const v of at) for (const d of ALL) { const t = throwDart(roll, v, d); if (t.kind === "win") return true; if (t.kind === "on" || t.kind === "end") next.set(`${t.visit.left}|${t.visit.open}|${roll.includes("single_use") ? t.visit.used.join() : ""}`, t.visit); }
      at = [...next.values()].slice(0, 400);
    }
    for (const v of at) if (!seen.has(v.left) && v.left < from) { seen.add(v.left); queue.push(v.left); }
  }
  return false;
}
test("no long roll that's allowed can kill a leg; the three that would are the ones held back", () => {
  for (const k of LONG_BLOCKED) for (const start of [301, 501, 701]) assert.equal(finishable([k], start), false, `${k} from ${start}`);
  const o = opt({ every: "leg", finishRoll: false });
  const ok = ROLLS.filter(r => r.length && r.every(k => !blocked(o, k, true)));
  assert.equal(ok.length, 6 * 6 * 6 - 1, "none or five from each dice, less no roll at all");
  for (const r of ok) assert.ok(finishable(r, 301), `${r} can't finish`);
});
test("on a finish, every score from 2 to 170 can be won with some fresh roll, whatever dice are in play", () => {
  for (const d of DICE) for (let left = 2; left <= 170; left++) assert.ok(SIDES.filter(s => s.die === d.key).some(s => finishable([s.key], left)), `${d.key} ${left}`);
});

const say = (o: DiceOptions, m: Match, ...ds: D[]) => ds.reduce((x, d) => play(o, x, d), m);
test("Counter Attack: on to everyone else, past the start, nothing on a bust, and nobody's average moves", () => {
  const o = opt(); let m = setRoll(o, newMatch(o, 3), ["counter"]);
  m = say(o, m, T(20), T(20), S(20));
  assert.equal(m.phase, "splash"); assert.deepEqual(m.seats.map(s => s.left), [361, 641, 641]); assert.deepEqual(m.seats.map(s => s.darts), [3, 0, 0]);
  m = carryOn(o, m); assert.deepEqual([m.phase, m.turn], ["roll", 1]);
  let b: Match = { ...newMatch(o, 3), seats: newMatch(o, 3).seats.map((s, i) => ({ ...s, left: i ? 200 : 30 })) };
  b = say(o, setRoll(o, b, ["counter"]), S(20), S(20)); assert.deepEqual([b.seats.map(s => s.left), b.phase, b.turn, b.seats[0].busts], [[30, 200, 200], "roll", 1, 1]);
});
test("a roll for the leg stays on, gives way on a finish, comes back if you're knocked above it, and goes with the leg", () => {
  const o = opt({ every: "leg", legs: 2 }); let m = setRoll(o, newMatch(o, 2), ["extra_turn"]);
  m = say(o, m, T(20), T(20), T(20), M, M, M); assert.deepEqual([m.phase, m.turn, m.seats[0].darts], ["roll", 1, 6]);
  m = say(o, setRoll(o, m, ["kneel"]), M, M, M); assert.deepEqual([m.phase, m.turn, m.roll], ["throw", 0, ["extra_turn"]], "no second roll");
  assert.equal(rollAgain(o, m), m, "a kept roll can't be changed");
  m = say(o, m, T(20), T(20), T(20), M, M, M); assert.equal(m.seats[0].left, 141);
  m = say(o, m, M, M, M); assert.deepEqual([m.phase, m.turn], ["roll", 0], "on a finish: fresh roll");
  m = setRoll(o, m, ["even"]); assert.deepEqual(m.seats[0].held, ["extra_turn"], "the long one is kept in the background");
  m = say(o, m, M, M, M); assert.equal(m.turn, 1);
  m = { ...m, seats: m.seats.map((s, i) => (i ? s : { ...s, left: 300 })) }; m = say(o, m, M, M, M); assert.deepEqual([m.phase, m.roll], ["throw", ["extra_turn"]]);
  m = { ...m, seats: m.seats.map((s, i) => (i ? s : { ...s, left: 40 })), visit: startVisit(["extra_turn"], 40) }; m = play(o, m, Db(20));
  assert.deepEqual([m.phase, m.splash, m.turn, m.leg], ["splash", { kind: "leg", by: 0, set: false, colour: null }, 1, 2]);
  m = carryOn(o, m); assert.deepEqual([m.phase, m.seats[0].held, m.seats.map(s => s.left)], ["roll", null, [501, 501]]);
});
test("sets, rolls for the set and the match, and the match being won", () => {
  for (const every of ["set", "match"] as const) {
    const o = opt({ every, legs: 2, sets: 2 }); let m = newMatch(o, 2); const log: string[] = [];
    for (let guard = 0; m.phase !== "done" && guard < 400; guard++) {
      if (m.phase === "splash") { m = carryOn(o, m); continue; }
      if (m.phase === "roll") { log.push(`${m.set}.${m.legInSet}`); m = setRoll(o, m, ["kneel"]); continue; }
      const left = m.visit!.left; m = play(o, m, m.turn === 1 ? M : left > 170 ? T(20) : route(m.roll, m.visit!)?.[0] ?? S(1));
    }
    assert.equal(m.winner, 0); assert.deepEqual([m.seats[0].sets, m.seats[1].sets, m.leg], [2, 0, 4]);
    const second = log.filter(x => x.startsWith("2.")).length, firstLong = log.filter(x => x === "1.1").length;
    assert.ok(firstLong > 0); assert.ok(second > 0);
  }
});
test("rolling: right number of sides, one per dice, none that are left out; a wrong tap can be changed before a dart", () => {
  const st = opt({ use: "stack", out: ["no_flights"] }), m = newMatch(st, 2);
  assert.equal(rollReady(st, m, ["counter", "double_points"]), false); assert.equal(rollReady(st, m, ["counter", "even", "kneel"]), false); assert.equal(rollReady(st, m, ["counter", "double_points", "no_flights"]), false);
  let r = setRoll(st, m, ["kneel", "counter", "double_points"]); assert.deepEqual(r.roll, ["counter", "double_points", "kneel"]);
  assert.deepEqual(rollAgain(st, r).rolls, []); r = play(st, r, S(5)); assert.equal(rollAgain(st, r), r);
  const long = opt({ every: "match", finishRoll: false }); assert.equal(rollReady(long, newMatch(long, 2), ["even"]), false);
  const c = opt({ every: "leg" }); let h = setRoll(c, newMatch(c, 3), ["counter"]); h = carryOn(c, say(c, h, S(20), M, M)); assert.equal(rollReady(c, h, ["counter"]), false, "one Counter Attack at a time on a long roll");
  assert.equal(rollReady(long, newMatch(long, 2), ["odd"]), true);
});
test("options from an old phone are made safe", () => {
  assert.deepEqual(cleanOptions(null), DEFAULT_OPTIONS); assert.equal(cleanOptions({ use: "stack", every: "set", sets: 0 }).every, "match");
  const all = cleanOptions({ dice: ["noob"], out: SIDES.map(s => s.key) }); assert.ok(SIDES.some(s => s.die === "noob" && !all.out.includes(s.key)), "a dice can't have nowhere to land");
});
test("a thousand random matches always end, with every sum right", () => {
  let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, pick = <A,>(a: A[]) => a[Math.floor(rnd() * a.length)];
  for (let g = 0; g < 1000; g++) {
    const o = cleanOptions({ start: pick([301, 501, 701]), dice: DICE.map(d => d.key).filter(() => rnd() < .6), use: pick(["leg", "leg", "stack", "choose"]), normal: rnd() < .5, colours: rnd() < .4 ? pick([1, 2]) : 0, every: pick(["visit", "leg", "set", "match"]), finishRoll: rnd() < .5, placeWins: rnd() < .5, legs: pick([1, 2]), sets: pick([0, 0, 2]), out: rnd() < .3 ? [pick(SIDES).key] : [] });
    const n = 2 + Math.floor(rnd() * 4); let m = newMatch(o, n), steps = 0;
    while (m.phase !== "done" && steps++ < 40000) {
      if (m.phase === "splash") m = carryOn(o, m);
      else if (m.phase === "pick") { const c = pick(legChoices(o, m)); m = pickDice(o, m, c); assert.equal(m.legWith, c); }
      else if (m.phase === "roll") {
        const long = o.every !== "visit" && !(o.finishRoll && m.seats[m.turn].left <= 170), from = (d: string) => SIDES.filter(s => s.die === d && !blocked(o, s.key, long, heldByOthers(m))).map(s => s.key);
        const now = diceNow(o, m), roll = o.use === "stack" ? now.map(d => pick(from(d))) : [pick(from(pick(now)))]; const next = setRoll(o, m, roll); assert.notEqual(next, m); m = next;
      } else {
        const best = m.visit!.left <= 170 ? route(m.roll, m.visit!, o.placeWins)?.[0] : null;
        const was = m, d = rnd() < .55 ? best ?? T(20) : pick(ALL); m = play(o, m, d);
        if (m === was || m.note?.startsWith("A placed")) m = play(o, was, S(20));
      }
      assert.ok(m.seats.every(s => s.left >= 0 && s.left !== 1 && Number.isInteger(s.left)));
    }
    assert.equal(m.phase, "done", `never ended: ${JSON.stringify(o)}`);
    if (o.colours) assert.ok(coloursOf(o).every(c => m.seats[m.winner!].wins[c]! >= o.colours));
  }
});
test("the line under the scores says it plainly", () => {
  assert.equal(brief(["extra_turn", "kneel"], startVisit([], 501)), "6 darts this visit. Throw kneeling or sitting.");
  assert.equal(brief(["bonus50"], startVisit(["bonus50"], 40)), "Too low for the 50, so no bonus.");
  for (const s of SIDES) assert.ok(brief([s.key], startVisit([s.key], 501)).length > 5, side(s.key).name);
});

test("the leaflet's way: one dice picked for each leg, by whoever throws first, and rolled before every visit", () => {
  const o = cleanOptions({ ...DEFAULT_OPTIONS, legs: 2 }); assert.ok(isLeaflet(o)); assert.ok(isLeaflet(cleanOptions(LEAFLET)));
  let m = newMatch(o, 2); assert.deepEqual([m.phase, legChoices(o, m)], ["pick", ["noob", "casual", "corrupt"]]);
  m = pickDice(o, m, "casual"); assert.deepEqual([m.phase, diceNow(o, m), rollReady(o, m, ["even"]), rollReady(o, m, ["extra_dart"])], ["roll", ["casual"], false, true]);
  assert.ok(canRepick(o, m)); assert.equal(repick(o, m).phase, "pick");
  m = say(o, setRoll(o, m, ["lose_dart"]), M, M); assert.equal(canRepick(o, m), false, "not once someone has thrown");
  m = say(o, setRoll(o, m, ["off_hand"]), M, M, M); assert.deepEqual([m.phase, m.turn], ["roll", 0], "a new roll every visit");
  m = { ...m, seats: m.seats.map((s, i) => (i ? s : { ...s, left: 40 })) }; m = play(o, setRoll(o, m, ["off_hand"]), Db(20));
  assert.deepEqual([m.phase, m.seats[0].wins, m.turn], ["splash", { casual: 1 }, 1]);
  m = carryOn(o, m); assert.deepEqual([m.phase, m.legWith, m.turn], ["pick", null, 1]);
});
test("a normal leg has no dice in it at all", () => {
  const o = cleanOptions({ ...DEFAULT_OPTIONS, normal: true }); let m = pickDice(o, newMatch(o, 2), "normal");
  assert.deepEqual([m.phase, m.roll, m.rolls], ["throw", [], []]); assert.ok(canRepick(o, m));
  m = say(o, m, T(20), T(20), T(20)); assert.deepEqual([m.phase, m.turn, m.seats[0].left], ["throw", 1, 321]); assert.equal(canRepick(o, m), false);
});
test("wins on every colour: extra wins on one don't help, finished colours drop out, and you need them all", () => {
  const o = cleanOptions({ ...DEFAULT_OPTIONS, dice: ["noob"], normal: true, colours: 2, legs: 3, sets: 2 }); assert.deepEqual([o.legs, o.sets, coloursOf(o)], [1, 0, ["normal", "noob"]]);
  let m = newMatch(o, 2);
  const win = (who: number, c: "normal" | "noob") => {
    if (m.phase === "splash") m = carryOn(o, m);
    if (m.phase === "pick") m = pickDice(o, m, c);
    assert.equal(m.legWith, c);
    for (;;) { if (m.phase === "roll") m = setRoll(o, m, ["place"]); if (m.turn === who) break; m = say(o, m, M, M, M); }
    m = { ...m, seats: m.seats.map((s, i) => (i === who ? { ...s, left: 40 } : s)), visit: startVisit(m.roll, 40) }; m = play(o, m, Db(20));
  };
  win(0, "normal"); win(0, "normal"); win(0, "normal"); assert.notEqual(m.phase, "done");
  win(1, "normal"); win(1, "normal"); assert.deepEqual(legChoices(o, m), ["noob"], "everyone has their normal wins"); assert.equal(carryOn(o, m).phase, "roll", "so there's nothing to pick");
  win(1, "noob"); win(0, "noob"); assert.notEqual(m.phase, "done"); win(0, "noob");
  assert.deepEqual([m.phase, m.winner, m.seats.map(s => s.wins)], ["done", 0, [{ normal: 3, noob: 2 }, { normal: 2, noob: 1 }]]);
});
test("a roll can't outlast a dice that changes every leg", () => {
  assert.deepEqual(["visit", "leg", "set", "match"].map(e => cleanOptions({ ...DEFAULT_OPTIONS, every: e, sets: 2 }).every), ["visit", "leg", "leg", "leg"]);
  assert.deepEqual([cleanOptions({ ...DEFAULT_OPTIONS, use: "stack", normal: true, colours: 3 })].map(o => [o.normal, o.colours]), [[false, 0]]);
});

test("one dice for the whole leg: no swapping to an easier one, whoever is throwing and however low they are", () => {
  for (const colours of [0, 1]) {
    const o = cleanOptions({ ...DEFAULT_OPTIONS, colours, legs: 2 }); let m = pickDice(o, newMatch(o, 2), "corrupt");
    assert.ok(canRepick(o, m), "a slip of the finger can be put right before the first roll");
    m = setRoll(o, m, ["kneel"]); assert.equal(canRepick(o, m), false);
    m = rollAgain(o, m); assert.equal(m.phase, "roll"); assert.equal(canRepick(o, m), false, "not after seeing what you rolled"); assert.equal(repick(o, m).legWith, "corrupt");
    m = setRoll(o, m, ["kneel"]); m = say(o, m, M, M, M);
    m = { ...m, seats: m.seats.map(s => ({ ...s, left: 40 })) };
    for (let v = 0; v < 6; v++) {
      assert.deepEqual([m.phase, m.legWith, diceNow(o, m)], ["roll", "corrupt", ["corrupt"]]);
      assert.equal(pickDice(o, m, "noob"), m); assert.equal(repick(o, m), m); assert.equal(setRoll(o, m, ["place"]), m, "a side of another dice isn't taken"); assert.equal(rollReady(o, m, ["extra_dart"]), false);
      m = say(o, setRoll(o, m, ["steps_back"]), M, M, M);
    }
    m = play(o, setRoll(o, m, ["kneel"]), Db(20)); m = carryOn(o, m); assert.deepEqual([m.phase, m.legWith], ["pick", null], "a new leg is a new choice"); assert.ok(canRepick(o, pickDice(o, m, "noob")));
  }
});
test("the app rolls when there are no dice: fair, one side a dice, never one that can't be used, and it stands", () => {
  assert.equal(cleanOptions({}).virtual, false);
  const o = cleanOptions({ ...DEFAULT_OPTIONS, use: "stack", virtual: true, out: ["kneel"] }), m0 = newMatch(o, 2), n = new Map<string, number>();
  for (let i = 0; i < 12000; i++) { const r = rollFor(o, m0, diceNow(o, m0)); assert.ok(rollReady(o, m0, r)); for (const k of r) n.set(k, (n.get(k) ?? 0) + 1); }
  assert.equal(n.size, 17); assert.equal(n.has("kneel"), false);
  for (const s of SIDES) if (s.key !== "kneel") { const want = 12000 / (s.die === "corrupt" ? 5 : 6); assert.ok(Math.abs(n.get(s.key)! - want) < want * .13, `${s.key} ${n.get(s.key)}`); }
  const m = setRoll(o, m0, ["odd", "off_hand", "steps_back"]); assert.equal(rollAgain(o, m), m, "no second go");
  const long = cleanOptions({ ...DEFAULT_OPTIONS, use: "choose", dice: ["noob"], every: "leg", finishRoll: false, virtual: true }), x = newMatch(long, 2);
  const held = { ...x, seats: x.seats.map((s, i) => (i ? { ...s, held: ["counter"] as Side[] } : s)) };
  for (let i = 0; i < 500; i++) assert.ok(!["even", "counter"].includes(rollFor(long, held, ["noob"])[0]));
});

test("legs and sets the same as the main scorer: up to first to 15 legs, or 5 sets of 5, and each set's first throw alternates by set", () => {
  const len = (o: Partial<DiceOptions>) => { const c = cleanOptions({ ...DEFAULT_OPTIONS, ...o }); return [c.sets, c.legs]; };
  assert.deepEqual([len({ legs: 15 }), len({ legs: 16 }), len({ sets: 5, legs: 5 }), len({ sets: 5, legs: 6 }), len({ sets: 6, legs: 3 }), len({ sets: 1, legs: 1 })], [[0, 15], [0, 1], [5, 5], [5, 1], [0, 3], [1, 1]]);
  for (const [first, other] of [[0, 1], [1, 0]] as const) for (const [sets, legs] of [[3, 2], [2, 3], [5, 5]]) {
    const o = cleanOptions({ ...DEFAULT_OPTIONS, dice: ["corrupt"], sets, legs }), fmt = { unit: "SETS" } as never; let m = newMatch(o, 2, first), n = 0, x = first + 7;
    while (m.phase !== "done") {
      assert.equal(m.starter, starterFor(fmt, first, m.set, m.legInSet).legStarter, `set ${m.set} leg ${m.legInSet}`); assert.equal(m.turn, m.starter);
      const w = (x = (x * 5 + 3) % 17) % 2; // some sets go the distance, some don't
      while (m.turn !== w) m = say(o, setRoll(o, m, ["kneel"]), M, M, M);
      m = { ...m, seats: m.seats.map(s => ({ ...s, left: 40 })) }; m = play(o, setRoll(o, m, ["kneel"]), Db(20)); n++;
      if (m.phase === "splash") m = carryOn(o, m);
    }
    assert.equal(m.seats[m.winner!].sets, sets); assert.equal(m.seats[0].total! + m.seats[1].total!, n); assert.ok(other !== first);
  }
  // Three players: it goes round, by set.
  const o = cleanOptions({ ...DEFAULT_OPTIONS, dice: ["corrupt"], sets: 3, legs: 2 }); let m = newMatch(o, 3); const starts: number[] = [];
  for (let i = 0; i < 6; i++) { starts.push(m.starter); const w = Math.floor(i / 2); while (m.turn !== w) m = say(o, setRoll(o, m, ["kneel"]), M, M, M); m = { ...m, seats: m.seats.map(s => ({ ...s, left: 40 })) }; m = carryOn(o, play(o, setRoll(o, m, ["kneel"]), Db(20))); }
  assert.deepEqual(starts, [0, 1, 1, 2, 2, 0]);
});
test("a very long match keeps its winning roll and every count", () => {
  const o = cleanOptions({ ...DEFAULT_OPTIONS, dice: ["corrupt"] }); let m = newMatch(o, 2);
  for (let i = 0; i < 900; i++) m = say(o, setRoll(o, m, [i % 2 ? "kneel" : "steps_back"]), M, M, M);
  m = { ...m, seats: m.seats.map(s => ({ ...s, left: 50 })) }; m = play(o, setRoll(o, m, ["bull_only"]), { segment: 25, multiplier: 2 }); assert.equal(m.phase, "done");
  const r = readRecord(JSON.parse(JSON.stringify(record(o, m))))!; assert.deepEqual(r.last, ["bull_only"]); assert.deepEqual(rolledBy(r, 0), [["steps_back", 450], ["bull_only", 1]]); assert.deepEqual(rolledBy(r, 1), [["kneel", 450]]); assert.ok(r.rolls.length <= 600);
  assert.deepEqual(rolledBy({ ...r, counts: undefined, rolls: [[0, ["kneel"]], [0, ["kneel"]]] }, 0), [["kneel", 2]], "games saved before");
});
test("the match log: points by side and colour, how legs were won, and 180s", () => {
  const o = cleanOptions({ ...DEFAULT_OPTIONS, dice: ["casual"], start: 301 }), T20 = { segment: 20, multiplier: 3 }; let m = newMatch(o, 2);
  m = say(o, setRoll(o, m, ["off_hand"]), T20, T20, T20); m = say(o, setRoll(o, m, ["lose_dart"]), M, M); m = say(o, setRoll(o, m, ["extra_dart"]), T20, { segment: 11, multiplier: 1 }, { segment: 10, multiplier: 1 }, Db(20));
  assert.equal(m.phase, "done"); const r = readRecord(JSON.parse(JSON.stringify(record(o, m))))!;
  assert.deepEqual(r.by![0], { off_hand: [1, 3, 180, 180], extra_dart: [1, 4, 121, 121] }); assert.deepEqual(r.by![1], { lose_dart: [1, 2, 0, 0] });
  assert.deepEqual(r.cols, [{ casual: [7, 301] }, { casual: [2, 0] }]); assert.deepEqual(r.max, [["off_hand"], []]); assert.deepEqual(r.legs, [{ w: 0, c: "casual", r: ["extra_dart"], from: 121, darts: 7 }]);
});
test("the daily challenge: the set rolls in order, points only, and it ends after the last one", () => {
  const rolls = ["odd", "double_points", "kneel"] as Side[], o = cleanOptions(JSON.parse(JSON.stringify({ daily: { day: "2026-12-31", rolls } }))); let m = newMatch(o, 1);
  assert.equal(o.virtual, true); assert.equal(setRoll(o, m, ["even"]), m, "no other roll goes in");
  for (const k of rolls) { assert.equal(m.phase, "roll"); assert.deepEqual(rollFor(o, m, diceNow(o, m)), [k]); m = say(o, setRoll(o, m, [k]), { segment: 20, multiplier: 1 }, { segment: 19, multiplier: 3 }, { segment: 25, multiplier: 2 }); }
  assert.equal(m.phase, "done"); assert.equal(record(o, m).daily!.score, 57 + (20 + 57 + 50) * 2 + 127);
  assert.equal(cleanOptions({ daily: { day: "x", rolls: ["nope"] } }).daily, undefined);
});
