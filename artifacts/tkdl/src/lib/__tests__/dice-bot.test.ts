import { test } from "node:test";
import assert from "node:assert/strict";
import { numLevelConfig } from "../bot-engine.ts";
import { aim, botDart } from "../dice-bot.ts";
import { average, carryOn, cleanOptions, counts, DEFAULT_OPTIONS, diceNow, legChoices, newMatch, pickDice, play, rollFor, setRoll, SIDES, startVisit, throwDart, type Match } from "../dice-darts.ts";

let seed = 7; const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
/** The bot against itself, all the way to the end. */
function game(level: number, extra = {}): Match {
  const o = cleanOptions({ ...DEFAULT_OPTIONS, start: 301, ...extra }), skill = numLevelConfig(level); let m = newMatch(o, 2);
  for (let i = 0; i < 60000 && m.phase !== "done"; i++) {
    const was = m;
    if (m.phase === "pick") m = pickDice(o, m, legChoices(o, m)[Math.floor(rnd() * legChoices(o, m).length)]);
    else if (m.phase === "roll") { const d = diceNow(o, m); m = setRoll(o, m, rollFor(o, m, o.use === "choose" ? [d[Math.floor(rnd() * d.length)]] : d, n => Math.floor(rnd() * n))); }
    else if (m.phase === "splash") m = carryOn(o, m);
    else m = play(o, m, botDart(o, m, skill, rnd));
    assert.notEqual(m, was, `stuck in ${was.phase} on ${was.roll}`); assert.ok(!m.note || m.note === "bust", `refused: ${was.roll} ${was.visit?.left}`);
  }
  assert.equal(m.phase, "done"); return m;
}
test("every level finishes a match, whatever the rules", () => {
  for (const level of [1, 5, 10, 15, 20]) for (const x of [{}, { use: "stack" }, { use: "choose", placeWins: false }, { every: "leg", finishRoll: false }, { sets: 2, legs: 2 }, { colours: 1, normal: true }]) game(level, x);
});
test("a higher level scores more", () => {
  const avg = (level: number) => { let t = 0; for (let i = 0; i < 30; i++) { const m = game(level, { start: 501 }); t += (average(m.seats[0]) + average(m.seats[1])) / 2; } return t / 30; };
  const a = [2, 8, 14, 20].map(avg); console.log("bot averages", a.map(x => x.toFixed(0)).join(" ")); for (let i = 1; i < 4; i++) assert.ok(a[i] > a[i - 1] + 4, a.join());
});
test("it always aims at something that counts and never aims to bust", () => {
  for (const s of SIDES) for (let left = 2; left <= 501; left++) { const v = startVisit([s.key], left), d = aim([s.key], v, true); if (!d.segment) continue; if (v.open) assert.ok(counts([s.key], v, d) > 0, `${s.key} ${left}`); if (v.open) assert.notEqual(throwDart([s.key], v, d).kind, "bust", `${s.key} ${left}`); }
});
