import { test } from "node:test";
import assert from "node:assert/strict";
import { coachTasks, taskDone, dayXp, level, coachStreak, stretch, ladderProgress, LADDER, challengesFor, board, boardPoints, yearTable, CHALLENGE_POOL, type Sess } from "../training-plan.ts";

const s = (playerId: number, gameKey: string, value: number, at: string, better: "high" | "low" = "high", unit = "pts", name = `P${playerId}`): Sess =>
  ({ playerId, name, gameKey, value, better, unit, at: new Date(at) });

test("stretch: a little past your usual, rounded sensibly", () => {
  assert.equal(stretch(400, "high", "pts"), 420);
  assert.equal(stretch(41.3, "high", "avg"), 43.4);
  assert.equal(stretch(3, "high", "doubles"), 4);
  assert.equal(stretch(0, "high", "doubles"), 1);
  assert.equal(stretch(50, "low", "darts"), 47);
  assert.equal(stretch(2, "low", "darts"), 1);
});

test("coach: a new player gets play tasks and two games to finish", () => {
  const t = coachTasks(1, "2026-12-23", []);
  assert.equal(t.length, 3);
  assert.equal(t[0].kind, "play"); assert.equal(t[0].gameKey, "big_fish");
  assert.equal(t[2].kind, "count"); assert.equal(t[2].count, 2);
  assert.notEqual(t[1].gameKey, t[0].gameKey);
});

test("coach: beat your usual in the game you play most, and only games before today count", () => {
  const h = [s(1, "halve_it", 200, "2026-12-20T19:00:00Z"), s(1, "halve_it", 300, "2026-12-21T19:00:00Z"), s(1, "halve_it", 250, "2026-12-22T19:00:00Z"),
    s(1, "halve_it", 999, "2026-12-23T09:00:00Z"), s(2, "big_fish", 900, "2026-12-22T19:00:00Z")];
  const t = coachTasks(1, "2026-12-23", h);
  assert.equal(t[0].kind, "beat"); assert.equal(t[0].gameKey, "halve_it"); assert.equal(t[0].target, 270);
  assert.match(t[0].text, /usual is 250/);
  assert.equal(t[2].count, 2); // one game a day usually, so 2
  // Same day, same history: same tasks.
  assert.deepEqual(coachTasks(1, "2026-12-23", h), t);
});

test("coach: tasks are done by that day's games; XP, bonus, level, streak", () => {
  const t = coachTasks(1, "2026-12-23", []);
  const today = [s(1, "big_fish", 300, "2026-12-23T10:00:00Z"), s(1, t[1].gameKey!, 1, "2026-12-23T11:00:00Z")];
  const done = t.map(x => taskDone(x, today));
  assert.deepEqual(done, [true, true, true]);
  assert.equal(dayXp(t, done), 20 + 20 + 15 + 25);
  assert.equal(dayXp(t, [true, false, false]), 20);
  assert.deepEqual(level(260), { level: 2, into: 10, of: 250 });
  assert.equal(coachStreak(new Set(["2026-12-21", "2026-12-22"]), "2026-12-23"), 2);
  assert.equal(coachStreak(new Set(["2026-12-21", "2026-12-22", "2026-12-23"]), "2026-12-23"), 3);
  assert.equal(coachStreak(new Set(["2026-12-20"]), "2026-12-23"), 0);
  const beat = { id: "a" as const, kind: "beat" as const, text: "", xp: 30, gameKey: "round_the_clock", target: 50, better: "low" as const, unit: "darts" };
  assert.equal(taskDone(beat, [s(1, "round_the_clock", 52, "2026-12-23T10:00:00Z", "low", "darts")]), false);
  assert.equal(taskDone(beat, [s(1, "round_the_clock", 50, "2026-12-23T10:00:00Z", "low", "darts")]), true);
});

test("ladder: in order, and a step only counts after it unlocks", () => {
  assert.equal(LADDER.length, 18);
  const p = ladderProgress([
    s(1, "big_fish", 900, "2026-12-01T10:00:00Z"),                       // before step 2 unlocks: doesn't count
    s(1, "round_the_clock", 70, "2026-12-02T10:00:00Z", "low", "darts"),
    s(1, "round_the_clock", 58, "2026-12-03T10:00:00Z", "low", "darts"), // step 1 done
    s(1, "big_fish", 450, "2026-12-04T10:00:00Z"),
  ]);
  assert.equal(p.steps, 1); assert.equal(p.bestOnCurrent, 450);
  const q = ladderProgress([s(1, "round_the_clock", 58, "2026-12-03T10:00:00Z", "low", "darts"), s(1, "big_fish", 520, "2026-12-05T10:00:00Z")]);
  assert.equal(q.steps, 2); assert.equal(q.bestOnCurrent, null);
});

test("monthly: three different challenges, rotating, boards and points", () => {
  const dec = challengesFor("2026-12"), jan = challengesFor("2027-01");
  assert.equal(new Set(dec.map(c => c.gameKey)).size, 3);
  assert.notDeepEqual(dec.map(c => c.gameKey), jan.map(c => c.gameKey));
  const all = new Set<string>(); for (let m = 1; m <= 10; m++) challengesFor(`2027-${String(m).padStart(2, "0")}`).forEach(c => all.add(c.gameKey));
  assert.equal(all.size, CHALLENGE_POOL.length);
  const c = CHALLENGE_POOL[0]; // Big Fish, high
  const b = board(c, [s(1, "big_fish", 500, "2026-12-01"), s(1, "big_fish", 700, "2026-12-02"), s(2, "big_fish", 700, "2026-12-02"), s(3, "big_fish", 100, "2026-12-03"), s(4, "halve_it", 999, "2026-12-03")]);
  assert.deepEqual(b.map(e => e.playerId), [2, 1, 3]); // tie on 700: fewer goes first
  const pts = boardPoints(b);
  assert.equal(pts.get(1), 100); assert.equal(pts.get(2), 100); assert.equal(pts.get(3), 40);
  const lowC = CHALLENGE_POOL.find(x => x.better === "low")!;
  assert.deepEqual(board(lowC, [s(1, lowC.gameKey, 40, "2026-12-01", "low", "darts"), s(2, lowC.gameKey, 30, "2026-12-01", "low", "darts")]).map(e => e.playerId), [2, 1]);
});

test("year table adds up months", () => {
  const [a] = challengesFor("2027-01"), [b] = challengesFor("2027-02");
  const v = (c: typeof a) => c.better === "low" ? 30 : 500;
  const byMonth = new Map([["2027-01", [s(1, a.gameKey, v(a), "2027-01-05", a.better, a.unit), s(2, a.gameKey, a.better === "low" ? 60 : 100, "2027-01-06", a.better, a.unit)]],
    ["2027-02", [s(2, b.gameKey, v(b), "2027-02-05", b.better, b.unit)]]]);
  const t = yearTable(byMonth);
  assert.equal(t[0].points, 160); assert.equal(t[0].playerId, 2);
  assert.equal(t[1].points, 100); assert.equal(t[1].wins, 1);
});
