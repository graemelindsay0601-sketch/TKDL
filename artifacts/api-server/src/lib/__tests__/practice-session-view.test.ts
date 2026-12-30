import test from "node:test";
import assert from "node:assert/strict";
import { cleanLegs, sessionLegs, sessionView, type SessionRow } from "../practice-session-view.ts";
import type { SavedLeg } from "../tournament-stats.ts";
import { rebuildSets } from "../leg-rebuild.ts";

let seed = 11;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

/** Play a 501 double-out match (legs, alternate starts) and keep what the scorer keeps. */
function play(bestOf: number, first: 0 | 1, typed = false, setsTo = 0) {
  const need = Math.ceil(bestOf / 2), legs: SavedLeg[] = [], logs: any[][] = [[], []], stream: any[] = [], sets = [0, 0];
  let won = [0, 0], set = 1;
  for (let n = 1; setsTo ? Math.max(...sets) < setsTo : Math.max(...won) < need; n++) {
    if (setsTo && Math.max(...won) >= need) { set++; won = [0, 0]; n = 1; }
    const s = ((first + (setsTo ? set - 1 : 0) + n - 1) % 2) as 0 | 1, left = [501, 501];
    const leg: SavedLeg = { ...(setsTo ? { set } : {}), leg: n, w: 0, s, v: [] };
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
    if (setsTo && Math.max(...won) >= need) sets[won[0] > won[1] ? 0 : 1]++;
  }
  const w = setsTo ? (sets[0] > sets[1] ? 0 : 1) : won[0] > won[1] ? 0 : 1;
  const candidate = { schemaVersion: 1, capture: "ORDERED_SCORER_LOG", verification: "UNVERIFIED", firstThrower: first, darts: stream,
    format: { startingScore: 501, inRule: "STRAIGHT", outRule: "DOUBLE", ...(setsTo ? { unit: "SETS", bestOfSets: setsTo * 2 - 1, bestOfLegsPerSet: bestOf } : { unit: "LEGS", bestOfLegs: bestOf }) } };
  return { legs, logs, w, candidate, detail: setsTo ? `${Math.max(...sets)}–${Math.min(...sets)} sets` : null, sets };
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
  assert.deepEqual(sessionView(row(0, { mode: "cricket" })), { throws: null, legs: null, stats: null, report: null });
  assert.equal(sessionLegs(row(0, { dartLog: g.logs[0] })), null);
});

test("a match in sets (like Sean v Graeme, 8 Dec) rebuilds every set and leg from the ordered darts", () => {
  for (let i = 0; i < 25; i++) {
    const g = play([3, 5][i % 2], (i % 2) as 0 | 1, false, 3);
    // The players' own logs still hold undone darts from that time; they must not be able to break it.
    const own = g.logs.map(l => [...l]); own[0].splice(40, 0, { seg: 5, mult: 1, val: 5 });
    const r = { ...row(g.w, { x01EvidenceCandidate: g.candidate, dartLog: own[0], p2DartLog: own[1] }), detail: g.detail };
    assert.deepEqual(sessionLegs(r), g.legs);
    const v = sessionView(r);
    assert.equal(v.stats!.players.reduce((n, p) => n + p.legsWon, 0), g.legs.length);
    assert.ok(v.legs!.every(l => l.d?.length === l.v.length), "each visit has its darts");
    assert.ok(v.legs![0].d![0].split(" ").length === v.legs![0].v[0][3]);
    assert.match(JSON.stringify(v.report), /sets/);
  }
});

test("sets are also worked out from each player's own darts, and never wrongly", () => {
  let shown = 0;
  for (let i = 0; i < 60; i++) {
    const g = play([1, 3, 5][i % 3], (i % 2) as 0 | 1, i % 2 === 0, [2, 3][i % 2]);
    const got = sessionLegs({ ...row(g.w, { dartLog: g.logs[0], p2DartLog: g.logs[1] }), detail: g.detail });
    if (!got) continue;
    shown++; assert.deepEqual(got.map(({ f, ...l }) => l), g.legs.map(({ f, ...l }) => l));
  }
  assert.ok(shown >= 30, `shown ${shown}/60`);
  const g = play(3, 0, false, 2);
  assert.equal(rebuildSets(g.logs[g.w], g.logs[g.w ? 0 : 1], 501, [3, 2]), null, "a score that doesn't fit gives nothing");
});
