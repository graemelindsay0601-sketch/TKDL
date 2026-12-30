import test from "node:test";
import assert from "node:assert/strict";
import { cleanLegs, sessionLegs, sessionView, type SessionRow } from "../practice-session-view.ts";
import type { SavedLeg } from "../tournament-stats.ts";

let seed = 11;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

/** Play a 501 double-out match (legs, alternate starts) and keep what the scorer keeps. */
function play(bestOf: number, first: 0 | 1, typed = false) {
  const need = Math.ceil(bestOf / 2), legs: SavedLeg[] = [], logs: any[][] = [[], []], stream: any[] = [], won = [0, 0];
  for (let n = 1; Math.max(...won) < need; n++) {
    const s = ((first + n - 1) % 2) as 0 | 1, left = [501, 501];
    const leg: SavedLeg = { leg: n, w: 0, s, v: [] };
    for (let t = s, over = false; !over; t = (t ? 0 : 1) as 0 | 1) {
      const from = left[t]; let k = 0, bust = false;
      while (k < 3 && !over && !bust) {
        const r = left[t]; let seg = 20, mult = rnd() < 0.3 ? 3 : 1;
        if (r <= 40 && r % 2 === 0) { seg = r / 2; mult = rnd() < 0.35 ? 2 : 1; }
        else if (r <= 60) { seg = r % 2 ? 1 : 2 + Math.floor(rnd() * 18); mult = 1; }
        const val = seg * mult, after = r - val; k++;
        logs[t].push({ seg, mult, val, phase: "scoring", ...(typed ? { typed: true } : {}) }); stream.push({ segment: seg, multiplier: mult, value: val });
        if (after < 0 || after === 1 || (after === 0 && mult !== 2)) { bust = true; left[t] = from; }
        else { left[t] = after; if (after === 0) { over = true; leg.w = t; leg.f = `D${seg}`; won[t]++; } }
      }
      leg.v.push([t, from - left[t], left[t], k]);
    }
    legs.push(leg);
  }
  const w = won[0] > won[1] ? 0 : 1;
  const candidate = { schemaVersion: 1, capture: "ORDERED_SCORER_LOG", verification: "UNVERIFIED", firstThrower: first, darts: stream,
    format: { startingScore: 501, inRule: "STRAIGHT", outRule: "DOUBLE", unit: "LEGS", bestOfLegs: bestOf } };
  return { legs, logs, w, candidate };
}
const row = (w: number, session_data: any): SessionRow => ({ id: 1, game_type_key: "501_double_out", winner_idx: w, p1_name: "Graeme", p2_name: "Sean", session_data });

test("legs saved with the game come back as they are; malformed ones are dropped", () => {
  const g = play(5, 1);
  assert.deepEqual(sessionLegs(row(g.w, { legs: g.legs })), g.legs);
  for (const bad of [null, [], [{ leg: 1, w: 2, v: [] }], [{ leg: 1, w: 0, v: [[0, 999, 0, 3]] }], "x"]) assert.equal(cleanLegs(bad), null);
});

test("a game from before legs were saved is rebuilt exactly from its ordered darts", () => {
  for (let i = 0; i < 40; i++) { const g = play([1, 3, 5, 7][i % 4], (i % 2) as 0 | 1); assert.deepEqual(sessionLegs(row(g.w, { x01EvidenceCandidate: g.candidate })), g.legs); }
});

test("with only each player's own darts (typed totals too), the legs are right whenever they're shown", () => {
  let shown = 0;
  for (let i = 0; i < 80; i++) {
    const typed = i % 2 === 0, g = play([1, 3, 5][i % 3], (i % 2) as 0 | 1, typed);
    const got = sessionLegs(row(g.w, { dartLog: g.logs[0], p2DartLog: g.logs[1] }));
    if (!got) continue;
    shown++;
    assert.deepEqual(got, g.legs.map(({ f, ...l }) => (typed ? l : { ...l, f })));
  }
  assert.ok(shown >= 40, `shown ${shown}/80`);
});

test("the report names both players; no legs means no report, and nothing is made up", () => {
  const g = play(5, 0), v = sessionView(row(g.w, { legs: g.legs }));
  assert.match(JSON.stringify(v.report), /Graeme/); assert.match(JSON.stringify(v.report), /Sean/);
  assert.deepEqual(sessionView(row(0, { mode: "cricket" })), { legs: null, report: null });
  assert.equal(sessionLegs(row(0, { dartLog: g.logs[0] })), null);
});
