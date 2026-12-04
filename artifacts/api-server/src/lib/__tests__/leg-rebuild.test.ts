import test from "node:test";
import assert from "node:assert/strict";
import { rebuildLegs, validLegsDetail, x01Start } from "../leg-rebuild.ts";
import { simulateMatch } from "../shadow-cup.ts";

const player = (avg: number, dbl: number) => ({ primarySeg: 20, treblePct: avg / 600, singlePct: 0.6, doubleHitPct: dbl, computedAvg: avg, thin: true });

/** A simulated match turned into what the league stores: each player's darts in order, and the true legs. */
function played(seed: string, a: ReturnType<typeof player>, b: ReturnType<typeof player>, legsToWin: number) {
  const m = simulateMatch(a, b, seed, legsToWin);
  const logs: [any[], any[]] = [[], []];
  const legDarts: [number[], number[]] = [[], []];
  for (const leg of m.legs) {
    for (const v of leg.visits) logs[v.p].push(...v.darts);
    legDarts[leg.winner].push(leg.visits.filter(v => v.p === leg.winner).reduce((n, v) => n + v.darts.length, 0));
  }
  const w = m.winner, l = (1 - w) as 0 | 1;
  return { winnerLog: logs[w], loserLog: logs[l], truth: { winner: { legs: m.score[w], legDarts: legDarts[w] }, loser: { legs: m.score[l], legDarts: legDarts[l] } } };
}

test("rebuilt legs match the real ones whenever an answer is given, and most matches get one", () => {
  let answered = 0, total = 0;
  const levels = [player(45, 0.12), player(60, 0.2), player(75, 0.3)];
  for (let i = 0; i < 1000; i++) {
    const a = levels[i % 3], b = levels[(i * 7 + 1) % 3];
    const g = played(`t${i}`, a, b, i % 2 ? 3 : 4);
    const r = rebuildLegs(g.winnerLog, g.loserLog, 501);
    total++;
    if (!r) continue;
    answered++;
    assert.deepEqual({ winner: r.winner, loser: r.loser }, g.truth, `match t${i}`);
  }
  assert.ok(answered / total > 0.8, `answered ${answered} of ${total}`);
  console.log(`# rebuilt ${answered} of ${total} simulated matches`);
});

test("a 3-0 in 67 darts comes back as three legs, not one", () => {
  for (let i = 0; i < 300; i++) {
    const g = played(`z${i}`, player(70, 0.3), player(45, 0.1), 3);
    if (g.truth.loser.legs !== 0) continue;
    const r = rebuildLegs(g.winnerLog, g.loserLog, 501);
    if (!r) continue;
    assert.equal(r.winner.legs, 3); assert.equal(r.winner.legDarts.length, 3);
    assert.equal(r.winner.legDarts.reduce((a, b) => a + b, 0), g.winnerLog.length);
    return;
  }
  assert.fail("no 3-0 found");
});

test("logs that can't be a real match, or typed totals, give no answer", () => {
  const g = played("x1", player(60, 0.2), player(60, 0.2), 3);
  assert.equal(rebuildLegs(g.winnerLog.slice(0, -1), g.loserLog, 501), null); // missing the winning dart
  assert.equal(rebuildLegs(g.winnerLog, g.loserLog, 301), null);              // wrong game
  assert.equal(rebuildLegs(g.winnerLog.map((d, i) => (i ? d : { ...d, typed: true })), g.loserLog, 501), null);
  assert.equal(rebuildLegs([], [], 501), null);
});

test("game types we can rebuild", () => {
  assert.equal(x01Start("501_double_out"), 501); assert.equal(x01Start("301"), 301);
  assert.equal(x01Start("cricket"), null); assert.equal(x01Start("501_double_in_double_out"), null);
});

test("legs sent by the scorer are checked before they're stored", () => {
  assert.deepEqual(validLegsDetail({ winner: { legs: 3, legDarts: [21, 24, 22] }, loser: { legs: 0, legDarts: [] } }, 67),
    { winner: { legs: 3, legDarts: [21, 24, 22] }, loser: { legs: 0, legDarts: [] }, source: "scorer" });
  assert.equal(validLegsDetail({ winner: { legs: 3, legDarts: [21, 24] }, loser: { legs: 0, legDarts: [] } }, 67), null); // count mismatch
  assert.equal(validLegsDetail({ winner: { legs: 1, legDarts: [21] }, loser: { legs: 2, legDarts: [15, 15] } }, 40), null); // winner fewer legs
  assert.equal(validLegsDetail({ winner: { legs: 3, legDarts: [30, 30, 30] }, loser: { legs: 0, legDarts: [] } }, 67), null); // more than thrown
  assert.equal(validLegsDetail("3-0", 67), null);
});

test("the match length picked before the match is checked before it's stored", async () => {
  const { validFormat } = await import("../leg-rebuild.ts");
  assert.deepEqual(validFormat({ unit: "legs", bestOf: 5 }), { unit: "legs", bestOf: 5 });
  assert.deepEqual(validFormat({ unit: "sets", bestOfSets: 3, bestOfLegsPerSet: 5 }), { unit: "sets", bestOfSets: 3, bestOfLegsPerSet: 5 });
  assert.equal(validFormat({ unit: "legs", bestOf: 4 }), null);   // best of is always odd
  assert.equal(validFormat({ unit: "legs", bestOf: 99 }), null);
  assert.equal(validFormat("best of 5"), null);
});
