import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreMatch, pickMatchOfTheWeek, type MotwMatch, type MotwLeg } from "../match-of-the-week.ts";

// A leg won by `w` with a finishing visit of `out` (other visits are filler).
const leg = (w: "W" | "L", out = 40): MotwLeg => ({ winner: w, visits: [
  { by: w, score: 60, left: 441, n: 3 }, { by: w === "W" ? "L" : "W", score: 60, left: 441, n: 3 }, { by: w, score: out, left: 0, n: 3 } ] });
const base = (o: Partial<MotwMatch>): MotwMatch => ({ matchId: 1, at: "2026-11-25T19:00:00.000Z", winnerId: 1, winnerName: "Ann", loserId: 2, loserName: "Bob",
  eloChange: 16, upset: false, w180: 0, l180: 0, legs: null, ...o });

test("a comeback to a deciding leg scores both, with plain reasons", () => {
  const p = scoreMatch(base({ legs: [leg("L"), leg("L"), leg("W"), leg("W"), leg("W", 121)] }));
  assert.equal(p.legsW, 3); assert.equal(p.legsL, 2);
  assert.deepEqual(p.reasons.slice(0, 3), ["Went to a deciding leg (3–2)", "Ann came back from 2 legs down", "121 checkout"]);
  assert.ok(p.score >= 10);
});

test("a dull whitewash with no scorer data scores nothing and is not picked", () => {
  assert.equal(scoreMatch(base({})).score, 0);
  assert.equal(pickMatchOfTheWeek([base({}), base({ matchId: 2 })]), null);
});

test("upsets and 180s count without legs; the best match wins and ties go to the later one", () => {
  const a = base({ matchId: 1, upset: true, eloChange: 24 });
  const b = base({ matchId: 2, w180: 1, at: "2026-11-26T19:00:00.000Z" });
  const c = base({ matchId: 3, w180: 1, at: "2026-11-27T19:00:00.000Z" });
  const r = pickMatchOfTheWeek([b, a, c])!;
  assert.equal(r.pick.matchId, 1);
  assert.deepEqual(r.runnersUp.map(p => p.matchId), [3, 2]);
  assert.equal(r.pick.reasons[0], "Upset: Ann took +24 Elo");
});

test("averages come from every visit, busts included", () => {
  const p = scoreMatch(base({ legs: [{ winner: "W", visits: [
    { by: "W", score: 180, left: 321, n: 3 }, { by: "L", score: 0, left: 501, n: 3 }, { by: "W", score: 81, left: 240, n: 3 }] }] }));
  assert.equal(p.avgW, 130.5); assert.equal(p.avgL, 0);
});

test("a near-perfect leg is a reason on its own", () => {
  const nine: MotwLeg = { winner: "W", visits: [{ by: "W", score: 180, left: 321, n: 3 }, { by: "L", score: 45, left: 456, n: 3 },
    { by: "W", score: 180, left: 141, n: 3 }, { by: "L", score: 60, left: 396, n: 3 }, { by: "W", score: 141, left: 0, n: 3 }] };
  const p = scoreMatch(base({ legs: [nine] }));
  assert.ok(p.reasons.includes("A 9-dart leg"));
  assert.ok(p.score >= 6);
});
