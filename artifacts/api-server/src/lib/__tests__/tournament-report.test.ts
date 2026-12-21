import { test } from "node:test";
import assert from "node:assert/strict";
import { nightReport, tournamentReport, toStories } from "../tournament-report.ts";
import { tournamentStats } from "../tournament-stats.ts";

const leg1 = { set: 1, leg: 1, w: 0 as const, s: 0 as const, f: "D18", v: [[0, 180, 321, 3], [1, 0, 501, 3], [0, 180, 141, 3], [1, 60, 441, 3], [0, 141, 0, 3]] as [0 | 1, number, number, number][] };
const leg2 = { set: 2, leg: 1, w: 0 as const, s: 1 as const, f: "D18", v: [[1, 45, 456, 3], [0, 180, 321, 3], [1, 0, 456, 3], [0, 180, 141, 3], [1, 26, 430, 3], [0, 141, 0, 3]] as [0 | 1, number, number, number][] };

test("toStories: the night's winner is W, seats map to sides", () => {
  const s = toStories([leg1], 1);
  assert.equal(s[0].winner, "L"); assert.equal(s[0].visits[0].by, "L"); assert.equal(s[0].starter, "L");
});

test("a night with legs gets a report told from its legs; no legs, no report", () => {
  const r = nightReport({ key: "f:night:3", gameType: "501_double_out", names: ["Sean", "Jamie"], winnerSeat: 0, legs: [leg1, leg2], setsBestOf: 3, legsPerSet: 1, bestOf: null, checkouts: ["2/2 · 100%", undefined] })!;
  assert.match(r.headline, /Sean/);
  assert.ok(r.paragraphs.join(" ").includes("Sean"));
  assert.ok(r.paragraphs.join(" ").includes("180"), r.paragraphs.join(" | "));
  assert.equal(nightReport({ key: "x", gameType: "501", names: ["A", "B"], winnerSeat: 0, legs: [], setsBestOf: null, legsPerSet: null, bestOf: 1 }), null);
});

test("tournament report: champion, final, the road there, and the missing nights said plainly", () => {
  const stats = tournamentStats([
    { sideA: "s", sideB: "j", winner: "s", stats: { legs: [leg1, leg2] } },
    { sideA: "g", sideB: "r", winner: "g", stats: null },
    { sideA: "s", sideB: "g", winner: "s", stats: null },
  ]);
  const names: Record<string, string> = { s: "Sean", j: "Jamie", g: "Graeme", r: "Richard" };
  const rep = tournamentReport({ name: "Nightshift Cup", trophy: null, champion: "s", nameOf: id => names[id], stats, ties: [
    { round: 1, roundName: "Semi-final", a: "s", b: "j", winner: "s", score: "3–1 on nights" },
    { round: 1, roundName: "Semi-final", a: "g", b: "r", winner: "g", score: "3–0 on nights" },
    { round: 2, roundName: "Final", a: "s", b: "g", winner: "s", score: "2–1" },
  ] })!;
  assert.equal(rep.headline, "Sean wins Nightshift Cup");
  assert.match(rep.paragraphs[0], /Sean beat Graeme 2–1 in the final/);
  assert.match(rep.paragraphs[1], /Jamie \(3–1 on nights\) in the semi-final/);
  assert.ok(rep.paragraphs.some(p => /Darts weren't kept for 2 of the 3 nights/.test(p)));
  assert.equal(tournamentReport({ name: "x", champion: null, ties: [], stats, nameOf: id => id }), null);
});
