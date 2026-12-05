import test from "node:test";
import assert from "node:assert/strict";
import { fromScorerLog, rebuildLegs, score, validFormat, wonLegDarts, x01Start, type MatchLog } from "../leg-rebuild.ts";
import { simulateMatch } from "../shadow-cup.ts";

const player = (avg: number, dbl: number) => ({ primarySeg: 20, treblePct: avg / 600, singlePct: 0.6, doubleHitPct: dbl, computedAvg: avg, thin: true });

/** A simulated match turned into what's stored (each player's darts) and what the scorer would send (its leg log). */
function played(seed: string, a = player(60, 0.2), b = player(60, 0.2), legsToWin = 3) {
  const m = simulateMatch(a, b, seed, legsToWin);
  const logs: [any[], any[]] = [[], []];
  const legLog = m.legs.map(leg => {
    let left: [number, number] = [501, 501];
    const visits = leg.visits.map(v => { left = [...left] as [number, number]; left[v.p] = v.left; for (const d of v.darts) logs[v.p].push(d); return { p: v.p, score: v.score, left: v.left, darts: v.darts.map(d => d.val) }; });
    const last = leg.visits.at(-1)!.darts.at(-1)!;
    return { winner: leg.winner, start: [501, 501], visits, starter: leg.starter, finish: last.seg === 25 ? "Bull" : `D${last.seg}` };
  });
  const w = m.winner, l = (1 - w) as 0 | 1;
  const truth = (side: 0 | 1) => m.legs.filter(x => x.winner === side).map(x => x.visits.filter(v => v.p === side).reduce((n, v) => n + v.darts.length, 0));
  return { m, w, legLog, winnerLog: logs[w], loserLog: logs[l], truthW: truth(w), truthL: truth(l) };
}

test("rebuilt legs match the real ones whenever an answer is given, and most matches get one", () => {
  let answered = 0;
  const levels = [player(45, 0.12), player(60, 0.2), player(75, 0.3)];
  for (let i = 0; i < 1000; i++) {
    const g = played(`t${i}`, levels[i % 3], levels[(i * 7 + 1) % 3], i % 2 ? 3 : 4);
    const r = rebuildLegs(g.winnerLog, g.loserLog, 501);
    if (!r) continue;
    answered++;
    assert.deepEqual([wonLegDarts(r, "W"), wonLegDarts(r, "L")], [g.truthW, g.truthL], `match t${i}`);
  }
  assert.ok(answered > 800, `answered ${answered} of 1000`);
  console.log(`# rebuilt ${answered} of 1000 simulated matches`);
});

test("the scorer's own log is taken as it is: legs, starters, finishes, visits", () => {
  const g = played("s1");
  const log = fromScorerLog(g.legLog, g.w as 0 | 1, { unit: "legs", bestOf: 5 }, 501)!;
  assert.ok(log);
  assert.deepEqual(log.format, { unit: "legs", bestOf: 5 });
  assert.deepEqual([wonLegDarts(log, "W"), wonLegDarts(log, "L")], [g.truthW, g.truthL]);
  assert.equal(log.legs[0].starter, g.m.legs[0].starter === g.w ? "W" : "L");
  assert.match(log.legs[0].finish ?? "", /^(D\d+|Bull)$/);
});

test("a scorer log that doesn't add up, or doesn't fit the format, isn't stored", () => {
  const g = played("s2");
  const broken = structuredClone(g.legLog); broken[0].visits[0].score += 20; // running scores no longer add up
  assert.equal(fromScorerLog(broken, g.w as 0 | 1, { unit: "legs", bestOf: 5 }, 501), null);
  assert.equal(fromScorerLog(g.legLog, g.w as 0 | 1, { unit: "legs", bestOf: 7 }, 501), null); // best of 7 needs 4 legs
  assert.equal(fromScorerLog(g.legLog, (1 - g.w) as 0 | 1, null, 501), null);                    // wrong winner
  // A leg the winner won is missing: they no longer have the legs to have won the match.
  const wonIdx = g.legLog.findIndex(l => l.winner === g.w);
  assert.equal(fromScorerLog(g.legLog.filter((_, i) => i !== wonIdx), g.w as 0 | 1, { unit: "legs", bestOf: 5 }, 501), null);
  assert.equal(fromScorerLog([], 0, null, 501), null);
});

test("sets are counted from the legs in each set", () => {
  const leg = (set: number, winner: "W" | "L") => ({ set, leg: 1, starter: null, winner, visits: [], finish: null });
  const log: MatchLog = { format: { unit: "sets", bestOfSets: 3, bestOfLegsPerSet: 5 }, source: "scorer",
    legs: [leg(1, "W"), leg(1, "L"), leg(1, "W"), leg(1, "W"), leg(2, "L"), leg(2, "L"), leg(2, "L"), leg(3, "W"), leg(3, "W"), leg(3, "W")] };
  assert.deepEqual(score(log), { legs: { W: 6, L: 4 }, sets: { W: 2, L: 1 } });
});

test("formats and game types", () => {
  assert.deepEqual(validFormat({ unit: "legs", bestOf: 5 }), { unit: "legs", bestOf: 5 });
  assert.deepEqual(validFormat({ unit: "sets", bestOfSets: 3, bestOfLegsPerSet: 5 }), { unit: "sets", bestOfSets: 3, bestOfLegsPerSet: 5 });
  assert.equal(validFormat({ unit: "legs", bestOf: 4 }), null);
  assert.equal(x01Start("501_double_out"), 501); assert.equal(x01Start("cricket"), null);
});
